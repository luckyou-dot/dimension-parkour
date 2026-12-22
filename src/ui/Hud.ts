import { CONFIG } from '../app/config';
import { clamp01 } from '../core/math';
import { TEXTS } from './texts';

export interface HudState {
  readonly distance: number;
  readonly speed: number;
  /** 当前车道序号：0 左 / 1 中 / 2 右（极简 HUD 不再常驻显示车道，保留字段供兼容） */
  readonly lane: number;
  /** Stumble 期间速度数值变红，明确受击反馈 */
  readonly stumbling: boolean;
  /** 被 world 实体挡住时速度归零并变为琥珀色 */
  readonly blocked: boolean;
  /** 维度混合系数：0 = 3D 追尾，1 = 2D 正交侧视；维度徽章按它在切点原子切换（只有 0 / 1） */
  readonly dimensionBlend: number;
  /** 换维闪光强度：0 = 无，1 = 切点闪光峰值 */
  readonly dimensionFlash: number;
  /** 换维目标：2D = 降维，3D = 升维 */
  readonly dimensionTarget: '3d' | '2d';
  /** 提前 1.5s 的维度切换预警：即将切换到的模式；null = 无预警 */
  readonly dimensionWarning: '3d' | '2d' | null;
  /** 换维预警的调整态：normal 普通 / deferred 已自动避让 */
  readonly dimensionWarningAdjustment: 'normal' | 'deferred';
  /** 总分（显示时向下取整） */
  readonly score: number;
  /** 当前倍率（2026-12-19 用户要求 HUD 不再显示倍率；字段保留给现有调用方） */
  readonly multiplier: number;
  /** 已收集的金币 / 星星 / 宝石数 */
  readonly coins: number;
  readonly stars: number;
  readonly gems: number;
  /** 主动道具状态：护盾常驻（Infinity = 生效中，0 = 无）；磁铁剩余时间（s）；0 = 未激活 */
  readonly shieldRemaining: number;
  readonly magnetRemaining: number;
  /** P7：距下一次维度切换还有多少秒（Infinity = 无排期） */
  readonly secondsToSwitch: number;
}

/** DOM 文本刷新节流：10Hz 足够，避免每帧写 DOM */
const REFRESH_INTERVAL = 0.1;

/**
 * 极简 HUD（纸雕白昼主题，2026-12-19 第十六批按截图反馈调整；第十七批移除倍率显示）：
 * - 左上单张纸片卡片：总分 + 状态行（金币 / 星星）+ 距离 / 速度（原右上卡片并入；倍率不再显示）；
 * - 底部中央：3D / 2D 分段维度徽章 + 下次切换倒计时；
 * - 画面下方中部（约 40% 高度）：换维前 1.5s 的高对比预警横幅（标签 + 秒数 + 进度条，2D 朱红 / 3D 藏青）；
 * - 全屏切点闪光 + 居中大号「降 维 / 升 维」+ 模式副标题，2D 暖金 / 3D 冷青。
 * 已移除重复速度、车道指示与常驻操作提示（操作说明在「操作说明」界面）。
 * 只读 App 传入的状态快照。
 */
export class Hud {
  public readonly element: HTMLDivElement;
  private readonly distanceValue: HTMLSpanElement;
  private readonly speedValue: HTMLSpanElement;
  private readonly scoreValue: HTMLSpanElement;
  private readonly coinValue: HTMLSpanElement;
  private readonly starValue: HTMLSpanElement;
  private readonly gemValue: HTMLSpanElement;
  private readonly buffsRow: HTMLDivElement;
  private readonly shieldBuff: HTMLSpanElement;
  private readonly shieldBuffValue: HTMLSpanElement;
  private readonly magnetBuff: HTMLSpanElement;
  private readonly magnetBuffValue: HTMLSpanElement;
  private readonly dimensionBadge: HTMLDivElement;
  private readonly dimensionText3d: HTMLSpanElement;
  private readonly dimensionText2d: HTMLSpanElement;
  private readonly dimensionWarning: HTMLDivElement;
  private readonly warningLabel: HTMLSpanElement;
  private readonly warningCount: HTMLSpanElement;
  private readonly warningBar: HTMLSpanElement;
  private readonly dimensionCountdown: HTMLSpanElement;
  private readonly dimensionFlash: HTMLDivElement;
  private readonly dimensionFlashText: HTMLDivElement;
  private readonly flashTitle: HTMLSpanElement;
  private readonly flashSub: HTMLSpanElement;
  private elapsed = REFRESH_INTERVAL;
  /** 上一次已写入 DOM 的值（只在变化时写，避免每帧无谓的样式 / 文本失效） */
  private lastIs2d: boolean | null = null;
  private lastFlashKey: string | null = null;
  private lastWarning: string | null = null;

  constructor(parent: HTMLElement) {
    this.element = document.createElement('div');
    this.element.className = 'hud';

    // 左上：总分 + 状态行（金币 / 星星；倍率不再显示）
    const topLeft = document.createElement('div');
    topLeft.className = 'hud-topleft';

    const scoreBlock = this.createBlock(TEXTS.hud.score, '');
    scoreBlock.root.classList.add('hud-score');
    this.scoreValue = scoreBlock.value;

    const statusRow = document.createElement('div');
    statusRow.className = 'hud-status';

    const pickupBlock = document.createElement('div');
    pickupBlock.className = 'hud-pickups';
    this.coinValue = this.createPickupItem(pickupBlock, 'is-coin', TEXTS.hud.coins);
    this.starValue = this.createPickupItem(pickupBlock, 'is-star', TEXTS.hud.stars);
    this.gemValue = this.createPickupItem(pickupBlock, 'is-gem', TEXTS.hud.gems);

    statusRow.append(pickupBlock);

    // 道具状态行（第二十四批）：仅在有护盾 / 磁铁时出现，保持极简
    this.buffsRow = document.createElement('div');
    this.buffsRow.className = 'hud-buffs';
    this.buffsRow.hidden = true;
    const shieldBuff = this.createBuff('is-shield', TEXTS.hud.shield);
    this.shieldBuff = shieldBuff.root;
    this.shieldBuffValue = shieldBuff.value;
    const magnetBuff = this.createBuff('is-magnet', TEXTS.hud.magnet);
    this.magnetBuff = magnetBuff.root;
    this.magnetBuffValue = magnetBuff.value;
    this.buffsRow.append(this.shieldBuff, this.magnetBuff);

    // 同一张卡片内：距离 + 速度（与左上角信息合并，不再单独占右上角）
    const statsRow = document.createElement('div');
    statsRow.className = 'hud-stats';
    const distanceBlock = this.createBlock(TEXTS.hud.distance, TEXTS.hud.units.meter);
    distanceBlock.root.classList.add('hud-dist');
    this.distanceValue = distanceBlock.value;
    const speedBlock = this.createBlock(TEXTS.hud.speed, TEXTS.hud.units.speed);
    speedBlock.root.classList.add('hud-speed');
    this.speedValue = speedBlock.value;
    statsRow.append(distanceBlock.root, speedBlock.root);

    topLeft.append(scoreBlock.root, statusRow, statsRow, this.buffsRow);

    // 底部中央：3D / 2D 分段维度徽章 + 下次切换倒计时
    const dimensionDock = document.createElement('div');
    dimensionDock.className = 'hud-dimension';
    this.dimensionBadge = document.createElement('div');
    this.dimensionBadge.className = 'hud-dimension-badge';
    this.dimensionText3d = document.createElement('span');
    this.dimensionText3d.className = 'hud-dimension-text is-active';
    this.dimensionText3d.dataset.mode = '3d';
    this.dimensionText3d.textContent = TEXTS.hud.dimension.mode3d;
    this.dimensionText2d = document.createElement('span');
    this.dimensionText2d.className = 'hud-dimension-text';
    this.dimensionText2d.dataset.mode = '2d';
    this.dimensionText2d.textContent = TEXTS.hud.dimension.mode2d;
    this.dimensionBadge.append(this.dimensionText3d, this.dimensionText2d);
    this.dimensionCountdown = document.createElement('span');
    this.dimensionCountdown.className = 'hud-countdown';
    dimensionDock.append(this.dimensionBadge, this.dimensionCountdown);

    // 画面下方中部：换维预警横幅（1.5s 高对比 + 秒数 + 进度条）
    this.dimensionWarning = document.createElement('div');
    this.dimensionWarning.className = 'hud-dimension-warn';
    this.dimensionWarning.hidden = true;
    this.warningLabel = document.createElement('span');
    this.warningLabel.className = 'hud-warn-label';
    this.warningCount = document.createElement('span');
    this.warningCount.className = 'hud-warn-count';
    const warningTrack = document.createElement('span');
    warningTrack.className = 'hud-warn-track';
    this.warningBar = document.createElement('span');
    this.warningBar.className = 'hud-warn-bar';
    warningTrack.append(this.warningBar);
    this.dimensionWarning.append(this.warningLabel, this.warningCount, warningTrack);

    // 切点闪光：全屏目标色光晕 + 居中大号「降 维 / 升 维」+ 模式副标题
    this.dimensionFlash = document.createElement('div');
    this.dimensionFlash.className = 'hud-dimension-flash';
    this.dimensionFlashText = document.createElement('div');
    this.dimensionFlashText.className = 'hud-dimension-flash-text';
    this.flashTitle = document.createElement('span');
    this.flashTitle.className = 'hud-dimension-flash-title';
    this.flashSub = document.createElement('span');
    this.flashSub.className = 'hud-dimension-flash-sub';
    this.dimensionFlashText.append(this.flashTitle, this.flashSub);
    this.dimensionFlash.append(this.dimensionFlashText);

    this.element.append(topLeft, this.dimensionWarning, dimensionDock);
    parent.append(this.element, this.dimensionFlash);
  }

  update(state: HudState, frameDelta: number): void {
    const is2d = state.dimensionBlend >= 0.5;
    if (is2d !== this.lastIs2d) {
      this.lastIs2d = is2d;
      this.dimensionText3d.classList.toggle('is-active', !is2d);
      this.dimensionText2d.classList.toggle('is-active', is2d);
      this.dimensionBadge.classList.toggle('is-2d', is2d);
    }

    // 换维闪光：闪光结束时（0）不再每帧写 DOM；动画期间按帧更新（toFixed(3) 自动收敛到 0.000）
    const flash = clamp01(state.dimensionFlash);
    const target2d = state.dimensionTarget === '2d';
    const flashKey = `${flash.toFixed(3)}:${target2d ? '2d' : '3d'}`;
    if (flashKey !== this.lastFlashKey) {
      this.lastFlashKey = flashKey;
      this.dimensionFlash.classList.toggle('is-2d', target2d);
      this.dimensionFlash.classList.toggle('is-3d', !target2d);
      this.dimensionFlash.style.opacity = (flash * 0.94).toFixed(3);
      this.dimensionFlash.style.setProperty('--flash', flash.toFixed(3));
      this.dimensionFlashText.style.opacity = clamp01(flash * 1.5).toFixed(3);
      this.dimensionFlashText.style.transform = `scale(${(0.82 + flash * 0.22).toFixed(3)})`;
      this.setText(
        this.flashTitle,
        target2d ? TEXTS.hud.dimension.downgrade : TEXTS.hud.dimension.upgrade,
      );
      this.setText(
        this.flashSub,
        target2d ? TEXTS.hud.dimension.mode2d : TEXTS.hud.dimension.mode3d,
      );
    }

    // 换维提示：提前 1.5s 预警横幅 + 转镜期间（目标模式已翻转、切点未到）的「正在降维 / 升维」延续态
    // 显隐 / 文案只在 key 变化时写；预警期间每帧推进秒数与进度条
    // 切点闪光提前 0.1s 起势：闪光一旦亮起就让位给全屏大号提示，避免横幅与大字重叠
    const switching =
      state.dimensionWarning === null &&
      (state.dimensionTarget === '2d') !== is2d &&
      state.dimensionFlash <= 0.06;
    const warningMode: '2d' | '3d' | null =
      state.dimensionWarning ?? (switching ? state.dimensionTarget : null);
    const warningKey =
      warningMode === null
        ? null
        : `${warningMode}:${state.dimensionWarningAdjustment}:${switching ? 'switching' : 'warn'}`;
    if (warningKey !== this.lastWarning) {
      this.lastWarning = warningKey;
      if (warningMode === null) {
        this.dimensionWarning.hidden = true;
        this.dimensionBadge.classList.remove('is-warn-2d', 'is-warn-3d');
        this.dimensionCountdown.classList.remove('is-warn-2d', 'is-warn-3d');
      } else {
        const warn2d = warningMode === '2d';
        const deferred = !switching && state.dimensionWarningAdjustment === 'deferred';
        this.dimensionWarning.hidden = false;
        this.dimensionWarning.classList.toggle('is-2d', warn2d);
        this.dimensionWarning.classList.toggle('is-3d', !warn2d);
        this.dimensionWarning.classList.toggle('is-deferred', deferred);
        this.dimensionWarning.classList.toggle('is-switching', switching);
        this.setText(
          this.warningLabel,
          switching
            ? warn2d
              ? TEXTS.hud.dimension.switching2d
              : TEXTS.hud.dimension.switching3d
            : warn2d
              ? deferred
                ? TEXTS.hud.dimension.warnDeferred2d
                : TEXTS.hud.dimension.warn2d
              : deferred
                ? TEXTS.hud.dimension.warnDeferred3d
                : TEXTS.hud.dimension.warn3d,
        );
        this.setText(this.warningCount, switching ? '…' : '');
        this.dimensionBadge.classList.toggle('is-warn-2d', warn2d);
        this.dimensionBadge.classList.toggle('is-warn-3d', !warn2d);
        this.dimensionCountdown.classList.toggle('is-warn-2d', warn2d);
        this.dimensionCountdown.classList.toggle('is-warn-3d', !warn2d);
      }
    }
    if (warningMode !== null && !switching) {
      const remain = Number.isFinite(state.secondsToSwitch)
        ? Math.max(0, state.secondsToSwitch)
        : 0;
      this.setText(this.warningCount, `${remain.toFixed(1)}${TEXTS.hud.seconds}`);
      this.warningBar.style.transform = `scaleX(${clamp01(remain / CONFIG.dimension.warnLeadTime).toFixed(3)})`;
    }

    this.elapsed += frameDelta;
    if (this.elapsed < REFRESH_INTERVAL) return;
    this.elapsed = 0;

    this.setText(this.distanceValue, Math.floor(state.distance).toString());
    this.setText(this.speedValue, state.speed.toFixed(1));
    this.speedValue.classList.toggle('is-blocked', state.blocked);
    this.speedValue.classList.toggle('is-stumbling', state.stumbling && !state.blocked);

    this.setText(this.scoreValue, Math.floor(state.score).toString());
    this.setText(this.coinValue, state.coins.toString());
    this.setText(this.starValue, state.stars.toString());
    this.setText(this.gemValue, state.gems.toString());

    // 道具状态：护盾显示「持续」/ 磁铁显示剩余秒数（只在激活时显示对应条目）
    const shieldOn = state.shieldRemaining > 0;
    const magnetOn = state.magnetRemaining > 0;
    this.buffsRow.hidden = !shieldOn && !magnetOn;
    this.shieldBuff.hidden = !shieldOn;
    this.magnetBuff.hidden = !magnetOn;
    if (shieldOn) {
      this.setText(
        this.shieldBuffValue,
        Number.isFinite(state.shieldRemaining)
          ? `${state.shieldRemaining.toFixed(1)}${TEXTS.hud.seconds}`
          : TEXTS.hud.shieldPermanent,
      );
    }
    if (magnetOn) {
      this.setText(this.magnetBuffValue, `${state.magnetRemaining.toFixed(1)}${TEXTS.hud.seconds}`);
    }

    // 下次切换倒计时：无排期显示「--」
    if (Number.isFinite(state.secondsToSwitch)) {
      const seconds = Math.max(0, state.secondsToSwitch).toFixed(1);
      this.setText(
        this.dimensionCountdown,
        `${TEXTS.hud.nextSwitch} ${seconds}${TEXTS.hud.seconds}`,
      );
    } else {
      this.setText(this.dimensionCountdown, `${TEXTS.hud.nextSwitch} --`);
    }
  }

  /** 只在文本变化时写 DOM */
  private setText(element: HTMLElement, text: string): void {
    if (element.textContent !== text) element.textContent = text;
  }

  private createBlock(
    labelText: string,
    unitText: string,
  ): { root: HTMLDivElement; value: HTMLSpanElement } {
    const root = document.createElement('div');

    const label = document.createElement('div');
    label.className = 'hud-label';
    label.textContent = labelText;

    const valueLine = document.createElement('div');
    valueLine.className = 'hud-value';
    const value = document.createElement('span');
    value.className = 'hud-number';
    value.textContent = '0';
    const unit = document.createElement('span');
    unit.className = 'hud-unit';
    unit.textContent = unitText;
    valueLine.append(value, unit);

    root.append(label, valueLine);
    return { root, value };
  }

  private createPickupItem(
    parent: HTMLElement,
    iconClass: string,
    labelText: string,
  ): HTMLSpanElement {
    const item = document.createElement('span');
    item.className = 'hud-pickup';
    item.title = labelText;

    const icon = document.createElement('i');
    icon.className = `hud-pickup-icon ${iconClass}`;

    const value = document.createElement('span');
    value.className = 'hud-pickup-value';
    value.textContent = '0';

    item.append(icon, value);
    parent.append(item);
    return value;
  }

  private createBuff(
    iconClass: string,
    labelText: string,
  ): { root: HTMLSpanElement; value: HTMLSpanElement } {
    const root = document.createElement('span');
    root.className = 'hud-buff';
    root.hidden = true;
    const icon = document.createElement('i');
    icon.className = `hud-buff-icon ${iconClass}`;
    const label = document.createElement('span');
    label.className = 'hud-buff-label';
    label.textContent = labelText;
    const value = document.createElement('span');
    value.className = 'hud-buff-value';
    value.textContent = '0.0s';
    root.append(icon, label, value);
    return { root, value };
  }
}

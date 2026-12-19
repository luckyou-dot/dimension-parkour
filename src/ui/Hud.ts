import { CONFIG } from '../app/config';
import { clamp01 } from '../core/math';
import { TEXTS } from './texts';

export interface HudState {
  readonly distance: number;
  readonly speed: number;
  /** 当前车道序号：0 左 / 1 中 / 2 右 */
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
  /** 当前倍率 */
  readonly multiplier: number;
  /** 已收集的金币 / 星星数 */
  readonly coins: number;
  readonly stars: number;
  /** P7：距下一次维度切换还有多少秒（Infinity = 无排期） */
  readonly secondsToSwitch: number;
}

/** DOM 文本刷新节流：10Hz 足够，避免每帧写 DOM */
const REFRESH_INTERVAL = 0.1;

/**
 * HUD 全字段（P7 补齐）：
 * - 顶部中央总分；左上距离；右上倍率与速度；左下金币 / 星星；右下操作提示（保留）；
 * - 底部中央维度徽章 + 下次切换倒计时 + 速度。
 * 只读 App 传入的状态快照。
 */
export class Hud {
  public readonly element: HTMLDivElement;
  private readonly distanceValue: HTMLSpanElement;
  private readonly speedValue: HTMLSpanElement;
  private readonly speedValueBottom: HTMLSpanElement;
  private readonly scoreValue: HTMLSpanElement;
  private readonly multiplierValue: HTMLSpanElement;
  private readonly coinValue: HTMLSpanElement;
  private readonly starValue: HTMLSpanElement;
  private readonly lanePills: HTMLSpanElement[] = [];
  private readonly laneName: HTMLSpanElement;
  private readonly dimensionBadge: HTMLDivElement;
  private readonly dimensionPill: HTMLDivElement;
  private readonly dimensionText3d: HTMLSpanElement;
  private readonly dimensionText2d: HTMLSpanElement;
  private readonly dimensionWarning: HTMLSpanElement;
  private readonly dimensionCountdown: HTMLSpanElement;
  private readonly dimensionFlash: HTMLDivElement;
  private readonly dimensionFlashText: HTMLSpanElement;
  private elapsed = REFRESH_INTERVAL;
  /** 上一次已写入 DOM 的值（只在变化时写，避免每帧无谓的样式 / 文本失效） */
  private lastIs2d: boolean | null = null;
  private lastFlashOpacity: string | null = null;
  private lastFlashText: string | null = null;
  private lastLane: number | null = null;
  private lastWarning: string | null = null;

  constructor(parent: HTMLElement) {
    this.element = document.createElement('div');
    this.element.className = 'hud';

    // 左上：距离
    const distanceBlock = this.createBlock(TEXTS.hud.distance, TEXTS.hud.units.meter);
    distanceBlock.root.classList.add('hud-corner', 'hud-corner-left');
    this.distanceValue = distanceBlock.value;

    // 右上：速度 + 倍率
    const speedBlock = this.createBlock(TEXTS.hud.speed, TEXTS.hud.units.speed);
    speedBlock.root.classList.add('hud-corner', 'hud-corner-right');
    this.speedValue = speedBlock.value;

    const multiplierBlock = this.createBlock(TEXTS.hud.multiplier, TEXTS.hud.units.times);
    multiplierBlock.root.classList.add('hud-multiplier');
    this.multiplierValue = multiplierBlock.value;
    speedBlock.root.append(multiplierBlock.root);

    // 顶部中央：总分
    const scoreBlock = this.createBlock(TEXTS.hud.score, '');
    scoreBlock.root.classList.add('hud-score');
    this.scoreValue = scoreBlock.value;

    // 左下：金币 / 星星
    const pickupBlock = document.createElement('div');
    pickupBlock.className = 'hud-pickups';
    this.coinValue = this.createPickupItem(pickupBlock, 'is-coin', TEXTS.hud.coins);
    this.starValue = this.createPickupItem(pickupBlock, 'is-star', TEXTS.hud.stars);

    // 左下第二行：车道指示（保留 P2 字段）
    const laneBlock = document.createElement('div');
    laneBlock.className = 'hud-lane';
    const laneLabel = document.createElement('span');
    laneLabel.className = 'hud-label';
    laneLabel.textContent = TEXTS.hud.lane;
    const pills = document.createElement('span');
    pills.className = 'hud-lane-pills';
    for (let i = 0; i < CONFIG.world.laneCenters.length; i += 1) {
      const pill = document.createElement('span');
      pill.className = 'hud-lane-pill';
      pills.appendChild(pill);
      this.lanePills.push(pill);
    }
    this.laneName = document.createElement('span');
    this.laneName.className = 'hud-lane-name';
    laneBlock.append(laneLabel, pills, this.laneName);

    // 右下：操作提示
    const hint = document.createElement('div');
    hint.className = 'hud-hint';
    hint.textContent = TEXTS.hud.hint;

    // 底部中央：维度徽章 + 下次切换倒计时 + 速度
    this.dimensionBadge = document.createElement('div');
    this.dimensionBadge.className = 'hud-dimension';
    this.dimensionWarning = document.createElement('span');
    this.dimensionWarning.className = 'hud-dimension-warn';
    this.dimensionWarning.hidden = true;

    this.dimensionPill = document.createElement('div');
    this.dimensionPill.className = 'hud-dimension-badge';
    this.dimensionText3d = document.createElement('span');
    this.dimensionText3d.className = 'hud-dimension-text';
    this.dimensionText3d.textContent = TEXTS.hud.dimension.mode3d;
    this.dimensionText2d = document.createElement('span');
    this.dimensionText2d.className = 'hud-dimension-text';
    this.dimensionText2d.textContent = TEXTS.hud.dimension.mode2d;
    this.dimensionText2d.style.opacity = '0';
    this.dimensionPill.append(this.dimensionText3d, this.dimensionText2d);

    const dimensionMeta = document.createElement('div');
    dimensionMeta.className = 'hud-dimension-meta';
    this.dimensionCountdown = document.createElement('span');
    this.dimensionCountdown.className = 'hud-countdown';
    const bottomSpeed = document.createElement('span');
    bottomSpeed.className = 'hud-speed-bottom';
    const bottomSpeedLabel = document.createElement('span');
    bottomSpeedLabel.className = 'hud-label';
    bottomSpeedLabel.textContent = TEXTS.hud.speed;
    this.speedValueBottom = document.createElement('span');
    this.speedValueBottom.className = 'hud-number';
    this.speedValueBottom.textContent = '0.0';
    const bottomSpeedUnit = document.createElement('span');
    bottomSpeedUnit.className = 'hud-unit';
    bottomSpeedUnit.textContent = TEXTS.hud.units.speed;
    bottomSpeed.append(bottomSpeedLabel, this.speedValueBottom, bottomSpeedUnit);
    dimensionMeta.append(this.dimensionCountdown, bottomSpeed);

    this.dimensionBadge.append(this.dimensionWarning, this.dimensionPill, dimensionMeta);

    // 换维闪光：全屏青白渐变 + 居中的「降维 / 升维」
    this.dimensionFlash = document.createElement('div');
    this.dimensionFlash.className = 'hud-dimension-flash';
    this.dimensionFlashText = document.createElement('span');
    this.dimensionFlashText.className = 'hud-dimension-flash-text';
    this.dimensionFlash.append(this.dimensionFlashText);

    this.element.append(
      distanceBlock.root,
      speedBlock.root,
      scoreBlock.root,
      pickupBlock,
      laneBlock,
      hint,
      this.dimensionBadge,
    );
    parent.append(this.element, this.dimensionFlash);
  }

  update(state: HudState, frameDelta: number): void {
    const is2d = state.dimensionBlend >= 0.5;
    if (is2d !== this.lastIs2d) {
      this.lastIs2d = is2d;
      this.dimensionText3d.style.opacity = is2d ? '0' : '1';
      this.dimensionText2d.style.opacity = is2d ? '1' : '0';
      this.dimensionPill.classList.toggle('is-2d', is2d);
    }

    // 换维闪光：闪光结束时（0）不再每帧写 DOM；动画期间按帧更新（toFixed(3) 自动收敛到 0.000）
    const flash = clamp01(state.dimensionFlash);
    const flashOpacity = (flash * 0.55).toFixed(3);
    const flashText =
      state.dimensionTarget === '2d'
        ? TEXTS.hud.dimension.downgrade
        : TEXTS.hud.dimension.upgrade;
    if (flashOpacity !== this.lastFlashOpacity || flashText !== this.lastFlashText) {
      this.lastFlashOpacity = flashOpacity;
      this.lastFlashText = flashText;
      this.dimensionFlash.style.opacity = flashOpacity;
      this.dimensionFlashText.style.opacity = flash.toFixed(3);
      this.dimensionFlashText.style.transform = `translate(-50%, -50%) scale(${(0.9 + flash * 0.12).toFixed(3)})`;
      this.dimensionFlashText.textContent = flashText;
    }

    this.elapsed += frameDelta;
    if (this.elapsed < REFRESH_INTERVAL) return;
    this.elapsed = 0;

    this.setText(this.distanceValue, Math.floor(state.distance).toString());
    this.setText(this.speedValue, state.speed.toFixed(1));
    this.speedValue.classList.toggle('is-blocked', state.blocked);
    this.speedValue.classList.toggle('is-stumbling', state.stumbling && !state.blocked);
    this.setText(this.speedValueBottom, state.speed.toFixed(1));

    this.setText(this.scoreValue, Math.floor(state.score).toString());
    this.setText(this.multiplierValue, state.multiplier.toFixed(1));
    this.setText(this.coinValue, state.coins.toString());
    this.setText(this.starValue, state.stars.toString());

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

    if (state.lane !== this.lastLane) {
      this.lastLane = state.lane;
      for (let i = 0; i < this.lanePills.length; i += 1) {
        this.lanePills[i]?.classList.toggle('is-active', i === state.lane);
      }
      this.setText(this.laneName, TEXTS.hud.lanes[state.lane] ?? '');
    }

    const warningKey =
      state.dimensionWarning === null
        ? null
        : `${state.dimensionWarning}:${state.dimensionWarningAdjustment}`;
    if (warningKey !== this.lastWarning) {
      this.lastWarning = warningKey;
      if (state.dimensionWarning === null) {
        this.dimensionWarning.hidden = true;
      } else {
        const target2d = state.dimensionWarning === '2d';
        const adjustment = state.dimensionWarningAdjustment;
        this.dimensionWarning.hidden = false;
        this.dimensionWarning.textContent =
          adjustment === 'deferred'
            ? target2d
              ? TEXTS.hud.dimension.warnDeferred2d
              : TEXTS.hud.dimension.warnDeferred3d
            : target2d
              ? TEXTS.hud.dimension.warn2d
              : TEXTS.hud.dimension.warn3d;
        this.dimensionWarning.classList.toggle('is-deferred', adjustment === 'deferred');
      }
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

  private createPickupItem(parent: HTMLElement, iconClass: string, labelText: string): HTMLSpanElement {
    const item = document.createElement('span');
    item.className = 'hud-pickup';

    const icon = document.createElement('i');
    icon.className = `hud-pickup-icon ${iconClass}`;

    const label = document.createElement('span');
    label.className = 'hud-label';
    label.textContent = labelText;

    const value = document.createElement('span');
    value.className = 'hud-pickup-value';
    value.textContent = '0';

    item.append(icon, label, value);
    parent.append(item);
    return value;
  }
}

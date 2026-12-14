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
}

/** DOM 文本刷新节流：10Hz 足够，避免每帧写 DOM */
const REFRESH_INTERVAL = 0.1;

/**
 * 最小版 HUD（P2）：距离、速度、当前车道。
 * 只读 App 传入的状态快照；完整 HUD 字段在 P7 补齐。
 */
export class Hud {
  private readonly element: HTMLDivElement;
  private readonly distanceValue: HTMLSpanElement;
  private readonly speedValue: HTMLSpanElement;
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
  private readonly dimensionFlash: HTMLDivElement;
  private readonly dimensionFlashText: HTMLSpanElement;
  private elapsed = REFRESH_INTERVAL;

  constructor(parent: HTMLElement) {
    this.element = document.createElement('div');
    this.element.className = 'hud';

    const distanceBlock = this.createBlock(TEXTS.hud.distance, TEXTS.hud.units.meter);
    distanceBlock.root.classList.add('hud-corner', 'hud-corner-left');
    this.distanceValue = distanceBlock.value;

    const speedBlock = this.createBlock(TEXTS.hud.speed, TEXTS.hud.units.speed);
    speedBlock.root.classList.add('hud-corner', 'hud-corner-right');
    this.speedValue = speedBlock.value;

    // P6 第二段：顶部中央总分、右上倍率（排在速度下方）、左下金币 / 星星计数
    const scoreBlock = this.createBlock(TEXTS.hud.score, '');
    scoreBlock.root.classList.add('hud-score');
    this.scoreValue = scoreBlock.value;

    const multiplierBlock = this.createBlock(TEXTS.hud.multiplier, TEXTS.hud.units.times);
    multiplierBlock.root.classList.add('hud-multiplier');
    this.multiplierValue = multiplierBlock.value;
    speedBlock.root.append(multiplierBlock.root);

    const pickupBlock = document.createElement('div');
    pickupBlock.className = 'hud-pickups';
    this.coinValue = this.createPickupItem(pickupBlock, 'is-coin', TEXTS.hud.coins);
    this.starValue = this.createPickupItem(pickupBlock, 'is-star', TEXTS.hud.stars);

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

    const hint = document.createElement('div');
    hint.className = 'hud-hint';
    hint.textContent = TEXTS.hud.hint;

    // 底部中央：维度徽章 + 提前 1.5s 的切换预警（预警在徽章上方，出现时不挤动徽章）
    this.dimensionBadge = document.createElement('div');
    this.dimensionBadge.className = 'hud-dimension';
    this.dimensionWarning = document.createElement('span');
    this.dimensionWarning.className = 'hud-dimension-warn';
    this.dimensionWarning.hidden = true;

    // 3D / 2D 两个标签叠在同一格：按切点原子切换（切换前显示源模式，切点后显示目标模式）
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

    this.dimensionBadge.append(this.dimensionWarning, this.dimensionPill);

    // 换维闪光：全屏青白渐变 + 居中的「降维 / 升维」，只覆盖 0.35s 过渡，不做整体变色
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
    // 维度徽章在切点原子切换：dimensionBlend 只有 0 / 1 两态，直接显示目标标签
    const is2d = state.dimensionBlend >= 0.5;
    this.dimensionText3d.style.opacity = is2d ? '0' : '1';
    this.dimensionText2d.style.opacity = is2d ? '1' : '0';
    this.dimensionPill.classList.toggle('is-2d', is2d);

    // 换维闪光同样每帧更新：短促的切点闪光用 10Hz 节流会明显卡顿
    const flash = clamp01(state.dimensionFlash);
    this.dimensionFlash.style.opacity = (flash * 0.55).toFixed(3);
    this.dimensionFlashText.style.opacity = flash.toFixed(3);
    this.dimensionFlashText.style.transform = `translate(-50%, -50%) scale(${(0.9 + flash * 0.12).toFixed(3)})`;
    this.dimensionFlashText.textContent =
      state.dimensionTarget === '2d' ? TEXTS.hud.dimension.downgrade : TEXTS.hud.dimension.upgrade;

    this.elapsed += frameDelta;
    if (this.elapsed < REFRESH_INTERVAL) return;
    this.elapsed = 0;

    this.distanceValue.textContent = Math.floor(state.distance).toString();
    this.speedValue.textContent = state.speed.toFixed(1);
    this.speedValue.classList.toggle('is-blocked', state.blocked);
    this.speedValue.classList.toggle('is-stumbling', state.stumbling && !state.blocked);

    this.scoreValue.textContent = Math.floor(state.score).toString();
    this.multiplierValue.textContent = state.multiplier.toFixed(1);
    this.coinValue.textContent = state.coins.toString();
    this.starValue.textContent = state.stars.toString();

    for (let i = 0; i < this.lanePills.length; i += 1) {
      this.lanePills[i]?.classList.toggle('is-active', i === state.lane);
    }
    this.laneName.textContent = TEXTS.hud.lanes[state.lane] ?? '';

    if (state.dimensionWarning === null) {
      this.dimensionWarning.hidden = true;
    } else {
      this.dimensionWarning.hidden = false;
      const is2d = state.dimensionWarning === '2d';
      const adjustment = state.dimensionWarningAdjustment;
      if (adjustment === 'deferred') {
        this.dimensionWarning.textContent = is2d
          ? TEXTS.hud.dimension.warnDeferred2d
          : TEXTS.hud.dimension.warnDeferred3d;
      } else {
        this.dimensionWarning.textContent = is2d
          ? TEXTS.hud.dimension.warn2d
          : TEXTS.hud.dimension.warn3d;
      }
      this.dimensionWarning.classList.toggle('is-deferred', adjustment === 'deferred');
    }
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

  /** 金币 / 星星计数项：色点 + 名称 + 数量 */
  private createPickupItem(
    parent: HTMLElement,
    iconClass: string,
    labelText: string,
  ): HTMLSpanElement {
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

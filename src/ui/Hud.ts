import { CONFIG } from '../app/config';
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
  private readonly lanePills: HTMLSpanElement[] = [];
  private readonly laneName: HTMLSpanElement;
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

    this.element.append(distanceBlock.root, speedBlock.root, laneBlock, hint);
    parent.appendChild(this.element);
  }

  update(state: HudState, frameDelta: number): void {
    this.elapsed += frameDelta;
    if (this.elapsed < REFRESH_INTERVAL) return;
    this.elapsed = 0;

    this.distanceValue.textContent = Math.floor(state.distance).toString();
    this.speedValue.textContent = state.speed.toFixed(1);
    this.speedValue.classList.toggle('is-blocked', state.blocked);
    this.speedValue.classList.toggle('is-stumbling', state.stumbling && !state.blocked);

    for (let i = 0; i < this.lanePills.length; i += 1) {
      this.lanePills[i]?.classList.toggle('is-active', i === state.lane);
    }
    this.laneName.textContent = TEXTS.hud.lanes[state.lane] ?? '';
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
}

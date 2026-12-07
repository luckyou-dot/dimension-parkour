import { TEXTS } from '../texts';

export type ResultsReason = 'fall' | 'leftBehind' | 'hitObstacle' | 'secondHit';

/**
 * 结算界面（P3 临时版）：失败后显示原因、本轮距离与「按 R 重开」。
 * P7 扩充为完整结算（金币 / 星星 / 倍率 / 总分 / 历史最高 / 按钮）。
 */
export class ResultsScreen {
  private readonly element: HTMLDivElement;
  private readonly reason: HTMLParagraphElement;
  private readonly distanceValue: HTMLSpanElement;

  constructor(parent: HTMLElement) {
    this.element = document.createElement('div');
    this.element.className = 'screen results-screen';
    this.element.hidden = true;

    const title = document.createElement('h2');
    title.className = 'results-title';
    title.textContent = TEXTS.results.title;

    this.reason = document.createElement('p');
    this.reason.className = 'results-reason';
    this.reason.textContent = TEXTS.results.reasons.fall;

    const distanceLine = document.createElement('p');
    distanceLine.className = 'results-distance';
    this.distanceValue = document.createElement('span');
    this.distanceValue.className = 'results-distance-value';
    this.distanceValue.textContent = '0';
    const unit = document.createElement('span');
    unit.className = 'results-distance-unit';
    unit.textContent = TEXTS.hud.units.meter;
    distanceLine.append(TEXTS.results.distanceLabel, this.distanceValue, unit);

    const hint = document.createElement('p');
    hint.className = 'results-hint';
    hint.textContent = TEXTS.results.hint;

    this.element.append(title, this.reason, distanceLine, hint);
    parent.appendChild(this.element);
  }

  show(distance: number, reason: ResultsReason): void {
    this.reason.textContent = TEXTS.results.reasons[reason];
    this.distanceValue.textContent = Math.floor(distance).toString();
    this.element.hidden = false;
  }

  hide(): void {
    this.element.hidden = true;
  }
}

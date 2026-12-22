import { TEXTS } from '../texts';
import { createButton, createHeading, type UIActions } from '../uiKit';

export type ResultsReason =
  | 'fall'
  | 'leftBehind'
  | 'hitObstacle'
  | 'hitProjectile'
  | 'secondHit';

export interface ResultsSnapshot {
  readonly distance: number;
  readonly coins: number;
  readonly stars: number;
  /** 宝石数（第二十四批） */
  readonly gems: number;
  readonly maxMultiplier: number;
  readonly score: number;
  readonly bestScore: number;
  readonly bestDistance: number;
  readonly reason: ResultsReason | null;
  /** 本轮是否刷新了历史最高分（显示「新纪录」） */
  readonly newRecord: boolean;
}

/** 完整结算（P7）：本轮距离 / 金币 / 星星 / 宝石 / 最高倍率 / 总分，历史最高分 / 最远距离；重试 / 主菜单。 */
export class ResultsScreen {
  private readonly element: HTMLDivElement;
  private readonly reason: HTMLParagraphElement;
  private readonly recordBadge: HTMLSpanElement;
  private readonly fields: Record<
    | 'distance'
    | 'coins'
    | 'stars'
    | 'gems'
    | 'maxMultiplier'
    | 'score'
    | 'bestScore'
    | 'bestDistance',
    HTMLSpanElement
  >;

  constructor(parent: HTMLElement, actions: UIActions) {
    this.element = document.createElement('div');
    this.element.className = 'screen results-screen';
    this.element.hidden = true;

    const titleLine = document.createElement('div');
    titleLine.className = 'results-title-line';
    const title = createHeading(TEXTS.results.title, 'results-title');
    this.recordBadge = document.createElement('span');
    this.recordBadge.className = 'results-record';
    this.recordBadge.textContent = TEXTS.results.newRecord;
    this.recordBadge.hidden = true;
    titleLine.append(title, this.recordBadge);

    this.reason = document.createElement('p');
    this.reason.className = 'results-reason';
    this.reason.textContent = TEXTS.results.reasons.fall;

    const grid = document.createElement('div');
    grid.className = 'results-grid';
    this.fields = {
      distance: this.createField(grid, TEXTS.results.distance, TEXTS.hud.units.meter, true),
      score: this.createField(grid, TEXTS.results.score, ''),
      coins: this.createField(grid, TEXTS.results.coins, ''),
      stars: this.createField(grid, TEXTS.results.stars, ''),
      gems: this.createField(grid, TEXTS.results.gems, ''),
      maxMultiplier: this.createField(grid, TEXTS.results.maxMultiplier, TEXTS.hud.units.times),
      bestScore: this.createField(grid, TEXTS.results.bestScore, '', false, true),
      bestDistance: this.createField(grid, TEXTS.results.bestDistance, TEXTS.hud.units.meter, false, true),
    };

    const nav = document.createElement('div');
    nav.className = 'results-nav';
    nav.append(
      createButton(TEXTS.results.retry, actions.onRetry, 'primary'),
      createButton(TEXTS.results.menu, actions.onBackToMenu),
    );
    const hint = document.createElement('p');
    hint.className = 'results-hint';
    hint.textContent = TEXTS.results.hint;

    this.element.append(titleLine, this.reason, grid, nav, hint);
    parent.appendChild(this.element);
  }

  show(snapshot: ResultsSnapshot): void {
    this.reason.textContent =
      snapshot.reason === null ? '' : TEXTS.results.reasons[snapshot.reason];
    this.recordBadge.hidden = !snapshot.newRecord;
    this.fields.distance.textContent = Math.floor(snapshot.distance).toString();
    this.fields.score.textContent = Math.floor(snapshot.score).toString();
    this.fields.coins.textContent = snapshot.coins.toString();
    this.fields.stars.textContent = snapshot.stars.toString();
    this.fields.gems.textContent = snapshot.gems.toString();
    this.fields.maxMultiplier.textContent = snapshot.maxMultiplier.toFixed(1);
    this.fields.bestScore.textContent = Math.floor(snapshot.bestScore).toString();
    this.fields.bestDistance.textContent = Math.floor(snapshot.bestDistance).toString();
    this.element.hidden = false;
  }

  hide(): void {
    this.element.hidden = true;
  }

  private createField(
    parent: HTMLElement,
    labelText: string,
    unitText: string,
    big = false,
    record = false,
  ): HTMLSpanElement {
    const item = document.createElement('div');
    item.className = `results-field${big ? ' is-big' : ''}${record ? ' is-record' : ''}`;
    const label = document.createElement('span');
    label.className = 'results-field-label';
    label.textContent = labelText;
    const valueLine = document.createElement('span');
    valueLine.className = 'results-field-value-line';
    const value = document.createElement('span');
    value.className = 'results-field-value';
    value.textContent = '0';
    valueLine.appendChild(value);
    if (unitText !== '') {
      const unit = document.createElement('span');
      unit.className = 'results-field-unit';
      unit.textContent = unitText;
      valueLine.appendChild(unit);
    }
    item.append(label, valueLine);
    parent.appendChild(item);
    return value;
  }
}

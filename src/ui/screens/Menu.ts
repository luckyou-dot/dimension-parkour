import { TEXTS } from '../texts';
import { createButton, createHeading, type UIActions } from '../uiKit';

export interface MenuSnapshot {
  readonly bestScore: number;
  readonly bestDistance: number;
  readonly totalCoins: number;
  readonly appearanceName: string;
  readonly appearanceCodename: string;
}

/** 主菜单（P7）：开始跑酷 / 外观选择 / 操作说明 / 设置 + 存档摘要（历史最高分、最远距离、累计金币、当前外观）。 */
export class MenuScreen {
  private readonly element: HTMLDivElement;
  private readonly bestScore: HTMLSpanElement;
  private readonly bestDistance: HTMLSpanElement;
  private readonly totalCoins: HTMLSpanElement;
  private readonly currentAppearance: HTMLSpanElement;

  constructor(parent: HTMLElement, actions: UIActions) {
    this.element = document.createElement('div');
    this.element.className = 'screen menu-screen';
    this.element.hidden = true;

    const title = createHeading(TEXTS.app.title, 'menu-title', 'h1');
    const subtitle = document.createElement('p');
    subtitle.className = 'menu-subtitle';
    subtitle.textContent = TEXTS.app.subtitle;

    const nav = document.createElement('div');
    nav.className = 'menu-nav';
    nav.append(
      createButton(TEXTS.menu.start, actions.onStart, 'primary'),
      createButton(TEXTS.menu.appearance, actions.onOpenAppearance),
      createButton(TEXTS.menu.howto, actions.onOpenHowto),
      createButton(TEXTS.menu.settings, actions.onOpenSettings),
    );

    const stats = document.createElement('div');
    stats.className = 'menu-stats';
    this.bestScore = this.createStat(stats, TEXTS.menu.bestScore);
    this.bestDistance = this.createStat(stats, TEXTS.menu.bestDistance);
    this.totalCoins = this.createStat(stats, TEXTS.menu.totalCoins);
    this.currentAppearance = this.createStat(stats, TEXTS.menu.currentAppearance);

    const hint = document.createElement('p');
    hint.className = 'menu-hint';
    hint.textContent = TEXTS.menu.hint;

    this.element.append(title, subtitle, nav, stats, hint);
    parent.appendChild(this.element);
  }

  update(snapshot: MenuSnapshot): void {
    this.bestScore.textContent = Math.floor(snapshot.bestScore).toString();
    this.bestDistance.textContent = `${Math.floor(snapshot.bestDistance)} ${TEXTS.hud.units.meter}`;
    this.totalCoins.textContent = Math.floor(snapshot.totalCoins).toString();
    this.currentAppearance.textContent = `${snapshot.appearanceName} · ${snapshot.appearanceCodename}`;
  }

  show(): void {
    this.element.hidden = false;
  }

  hide(): void {
    this.element.hidden = true;
  }

  private createStat(parent: HTMLElement, label: string): HTMLSpanElement {
    const item = document.createElement('div');
    item.className = 'menu-stat';
    const labelEl = document.createElement('span');
    labelEl.className = 'menu-stat-label';
    labelEl.textContent = label;
    const valueEl = document.createElement('span');
    valueEl.className = 'menu-stat-value';
    item.append(labelEl, valueEl);
    parent.appendChild(item);
    return valueEl;
  }
}

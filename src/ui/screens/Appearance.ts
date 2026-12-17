import { APPEARANCES, type AppearanceDefinition } from '../../gameplay/appearanceCatalog';
import { TEXTS } from '../texts';
import { createButton, createHeading, type UIActions } from '../uiKit';

export interface AppearanceSnapshot {
  readonly selectedId: string;
  readonly totalCoins: number;
}

interface CardView {
  readonly id: string;
  readonly element: HTMLDivElement;
  readonly pick: HTMLButtonElement;
  readonly pickLabel: HTMLSpanElement;
  readonly badge: HTMLSpanElement;
  readonly figure: HTMLDivElement;
}

const SILHOUETTE_SHAPES: Readonly<Record<string, string>> = {
  prism: 'M60 8 L108 54 L84 112 L36 112 L12 54 Z',
  anchor: 'M60 4 L102 30 L94 104 L26 104 L18 30 Z',
  wisp: 'M60 6 C86 22 98 50 90 78 C86 96 72 104 60 116 C48 104 34 96 30 78 C22 50 34 22 60 6 Z',
};

/**
 * 外观选择（P7）：三张皮肤卡并排，展示外形（SVG 剪影）、配色、出场动画；
 * **不显示任何数值条**（附录 A8：三个外观默认全部解锁，累计金币只做展示）。
 */
export class AppearanceScreen {
  private readonly element: HTMLDivElement;
  private readonly cards: CardView[] = [];
  private readonly totalCoins: HTMLSpanElement;

  constructor(parent: HTMLElement, actions: UIActions) {
    this.element = document.createElement('div');
    this.element.className = 'screen appearance-screen';
    this.element.hidden = true;

    const title = createHeading(TEXTS.appearance.title, 'screen-title');
    const subtitle = document.createElement('p');
    subtitle.className = 'screen-subtitle';
    subtitle.textContent = TEXTS.appearance.subtitle;

    const grid = document.createElement('div');
    grid.className = 'appearance-grid';
    for (const appearance of APPEARANCES) {
      grid.appendChild(this.createCard(appearance, actions));
    }

    const footer = document.createElement('div');
    footer.className = 'appearance-footer';
    const coinLine = document.createElement('span');
    coinLine.className = 'appearance-coins';
    const coinLabel = document.createElement('span');
    coinLabel.className = 'menu-stat-label';
    coinLabel.textContent = TEXTS.appearance.totalCoins;
    this.totalCoins = document.createElement('span');
    this.totalCoins.className = 'menu-stat-value';
    coinLine.append(coinLabel, this.totalCoins);
    const note = document.createElement('span');
    note.className = 'appearance-note';
    note.textContent = TEXTS.appearance.unlockedNote;
    footer.append(coinLine, note);
    const back = createButton(TEXTS.appearance.back, actions.onCloseAppearance);
    footer.append(back);

    this.element.append(title, subtitle, grid, footer);
    parent.appendChild(this.element);
  }

  update(snapshot: AppearanceSnapshot): void {
    this.totalCoins.textContent = Math.floor(snapshot.totalCoins).toString();
    for (const card of this.cards) {
      const selected = card.id === snapshot.selectedId;
      card.element.classList.toggle('is-selected', selected);
      card.pick.disabled = selected;
      card.pickLabel.textContent = TEXTS.appearance.select;
      card.badge.textContent = selected ? TEXTS.appearance.selected : '';
      card.badge.hidden = !selected;
    }
  }

  show(): void {
    this.element.hidden = false;
    // 每次打开重播出场动画
    for (const card of this.cards) {
      card.figure.classList.remove('is-entering');
      void card.figure.offsetWidth;
      card.figure.classList.add('is-entering');
    }
  }

  hide(): void {
    this.element.hidden = true;
  }

  private createCard(appearance: AppearanceDefinition, actions: UIActions): HTMLDivElement {
    const card = document.createElement('div');
    card.className = 'appearance-card';
    card.dataset.id = appearance.id;

    const figure = document.createElement('div');
    figure.className = 'appearance-figure';
    figure.style.setProperty('--skin-primary', appearance.palette.primary);
    figure.style.setProperty('--skin-secondary', appearance.palette.secondary);
    figure.style.setProperty('--skin-accent', appearance.palette.accent);
    figure.style.setProperty('--skin-trail', appearance.palette.trail);
    figure.style.setProperty('--skin-shadow', appearance.palette.shadow);
    figure.style.setProperty('--entrance-ms', `${appearance.entrance.durationMs}ms`);
    const bezier = appearance.entrance.cubicBezier.join(', ');
    figure.style.setProperty('--entrance-ease', `cubic-bezier(${bezier})`);
    figure.dataset.entrance = appearance.entrance.style;

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 120 120');
    svg.classList.add('appearance-svg');
    const shape = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    shape.setAttribute('d', SILHOUETTE_SHAPES[appearance.silhouette] ?? SILHOUETTE_SHAPES['prism'] ?? '');
    shape.classList.add('appearance-shape');
    const inner = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    inner.setAttribute('d', 'M60 34 L78 58 L60 86 L42 58 Z');
    inner.classList.add('appearance-shape-inner');
    svg.append(shape, inner);
    figure.appendChild(svg);

    const swatches = document.createElement('div');
    swatches.className = 'appearance-swatches';
    for (const color of [appearance.palette.primary, appearance.palette.secondary, appearance.palette.accent]) {
      const swatch = document.createElement('span');
      swatch.className = 'appearance-swatch';
      swatch.style.background = color;
      swatches.appendChild(swatch);
    }
    figure.appendChild(swatches);

    const name = document.createElement('h3');
    name.className = 'appearance-name';
    name.textContent = `${appearance.name} · ${appearance.codename}`;
    const tagline = document.createElement('p');
    tagline.className = 'appearance-tagline';
    tagline.textContent = appearance.tagline;

    const entranceLabel = document.createElement('p');
    entranceLabel.className = 'appearance-entrance';
    entranceLabel.textContent = `${TEXTS.appearance.entranceReplay} · ${TEXTS.appearance.entrances[appearance.entrance.style]}`;

    const pick = document.createElement('button');
    pick.type = 'button';
    pick.className = 'ui-button ui-button-primary appearance-pick';
    const pickLabel = document.createElement('span');
    pickLabel.textContent = TEXTS.appearance.select;
    const badge = document.createElement('span');
    badge.className = 'appearance-badge';
    badge.hidden = true;
    pick.append(pickLabel, badge);
    pick.addEventListener('click', () => actions.onSelectAppearance(appearance.id));

    card.append(figure, name, tagline, entranceLabel, pick);
    this.cards.push({ id: appearance.id, element: card, pick, pickLabel, badge, figure });
    return card;
  }
}

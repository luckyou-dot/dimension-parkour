import { TEXTS } from '../texts';
import { createButton, createHeading, type UIActions } from '../uiKit';

/** 操作说明（P7）：键位表 + 玩法要点（全部文案来自 texts.ts）。 */
export class HowtoScreen {
  private readonly element: HTMLDivElement;

  constructor(parent: HTMLElement, actions: UIActions) {
    this.element = document.createElement('div');
    this.element.className = 'screen howto-screen';
    this.element.hidden = true;

    const title = createHeading(TEXTS.howto.title, 'screen-title');
    const subtitle = document.createElement('p');
    subtitle.className = 'screen-subtitle';
    subtitle.textContent = TEXTS.howto.subtitle;

    const table = document.createElement('dl');
    table.className = 'howto-table';
    for (const row of TEXTS.howto.rows) {
      const dt = document.createElement('dt');
      dt.className = 'howto-keys';
      dt.textContent = row.keys;
      const dd = document.createElement('dd');
      dd.className = 'howto-action';
      dd.textContent = row.action;
      table.append(dt, dd);
    }

    const rulesTitle = createHeading(TEXTS.howto.rulesTitle, 'howto-rules-title', 'h2');
    const rules = document.createElement('ul');
    rules.className = 'howto-rules';
    for (const line of TEXTS.howto.rules) {
      const item = document.createElement('li');
      item.textContent = line;
      rules.appendChild(item);
    }

    const back = createButton(TEXTS.howto.back, actions.onCloseHowto);
    this.element.append(title, subtitle, table, rulesTitle, rules, back);
    parent.appendChild(this.element);
  }

  show(): void {
    this.element.hidden = false;
  }

  hide(): void {
    this.element.hidden = true;
  }
}

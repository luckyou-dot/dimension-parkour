import { TEXTS } from '../texts';
import { createButton, createHeading, type UIActions } from '../uiKit';

/** 完整暂停菜单（P7）：继续 / 重新开始 / 设置 / 返回主菜单（替换 P2 的最小暂停提示）。 */
export class PauseScreen {
  private readonly element: HTMLDivElement;

  constructor(parent: HTMLElement, actions: UIActions) {
    this.element = document.createElement('div');
    this.element.className = 'screen pause-screen';
    this.element.hidden = true;

    const title = createHeading(TEXTS.pause.title, 'pause-title');
    const nav = document.createElement('div');
    nav.className = 'pause-nav';
    nav.append(
      createButton(TEXTS.pause.resume, actions.onResume, 'primary'),
      createButton(TEXTS.pause.restart, actions.onRestart),
      createButton(TEXTS.pause.settings, actions.onOpenSettings),
      createButton(TEXTS.pause.menu, actions.onBackToMenu),
    );
    const hint = document.createElement('p');
    hint.className = 'pause-hint';
    hint.textContent = TEXTS.pause.hint;

    this.element.append(title, nav, hint);
    parent.appendChild(this.element);
  }

  show(): void {
    this.element.hidden = false;
  }

  hide(): void {
    this.element.hidden = true;
  }
}

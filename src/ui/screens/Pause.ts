import { TEXTS } from '../texts';

/**
 * 最小暂停提示（P2）：Esc 冻结逻辑时显示，再按 Esc 继续。
 * P7 会替换为带「继续 / 重开 / 设置 / 返回主菜单」的完整暂停菜单。
 */
export class PauseScreen {
  private readonly element: HTMLDivElement;

  constructor(parent: HTMLElement) {
    this.element = document.createElement('div');
    this.element.className = 'screen pause-screen';
    this.element.hidden = true;

    const title = document.createElement('h2');
    title.className = 'pause-title';
    title.textContent = TEXTS.pause.title;

    const hint = document.createElement('p');
    hint.className = 'pause-hint';
    hint.textContent = TEXTS.pause.hint;

    this.element.append(title, hint);
    parent.appendChild(this.element);
  }

  show(): void {
    this.element.hidden = false;
  }

  hide(): void {
    this.element.hidden = true;
  }
}

import { TEXTS } from '../texts';

/** 加载页：资源就绪后由 UIRoot 隐藏。 */
export class LoadingScreen {
  private readonly element: HTMLDivElement;

  constructor(parent: HTMLElement) {
    this.element = document.createElement('div');
    this.element.className = 'screen loading-screen';

    const title = document.createElement('h1');
    title.textContent = TEXTS.app.title;

    const subtitle = document.createElement('p');
    subtitle.className = 'loading-subtitle';
    subtitle.textContent = TEXTS.app.subtitle;

    const hint = document.createElement('p');
    hint.className = 'loading-hint';
    hint.textContent = TEXTS.loading.hint;

    this.element.append(title, subtitle, hint);
    parent.appendChild(this.element);
  }

  show(): void {
    this.element.hidden = false;
  }

  hide(): void {
    this.element.hidden = true;
  }
}

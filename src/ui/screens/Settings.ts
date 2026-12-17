import type { Settings } from '../../app/Settings';
import { TEXTS } from '../texts';
import { createButton, createHeading, type UIActions } from '../uiKit';

export interface SettingsSnapshot {
  readonly settings: Settings;
  /** 返回按钮文案（主菜单 / 暂停菜单） */
  readonly backLabel: string;
}

/** 设置（P7）：主音量（滑块）/ 屏幕震动（开关）/ 减少动态效果（开关）。 */
export class SettingsScreen {
  private readonly element: HTMLDivElement;
  private readonly volume: HTMLInputElement;
  private readonly volumeValue: HTMLSpanElement;
  private readonly screenShake: HTMLButtonElement;
  private readonly reduceMotion: HTMLButtonElement;
  private readonly back: HTMLButtonElement;

  constructor(parent: HTMLElement, actions: UIActions) {
    this.element = document.createElement('div');
    this.element.className = 'screen settings-screen';
    this.element.hidden = true;

    const title = createHeading(TEXTS.settings.title, 'screen-title');

    const list = document.createElement('div');
    list.className = 'settings-list';

    // 主音量：0..100 滑块
    const volumeRow = document.createElement('label');
    volumeRow.className = 'settings-row';
    const volumeLabel = document.createElement('span');
    volumeLabel.className = 'settings-label';
    volumeLabel.textContent = TEXTS.settings.masterVolume;
    const volumeHint = document.createElement('span');
    volumeHint.className = 'settings-hint';
    volumeHint.textContent = TEXTS.settings.volumeNote;
    this.volume = document.createElement('input');
    this.volume.type = 'range';
    this.volume.min = '0';
    this.volume.max = '100';
    this.volume.step = '1';
    this.volume.className = 'settings-slider';
    this.volumeValue = document.createElement('span');
    this.volumeValue.className = 'settings-value';
    this.volume.addEventListener('input', () => {
      const value = Number(this.volume.value) / 100;
      this.volumeValue.textContent = `${Math.round(value * 100)}%`;
      actions.onChangeSetting('masterVolume', value);
    });
    const volumeHead = document.createElement('span');
    volumeHead.className = 'settings-head';
    volumeHead.append(volumeLabel, volumeHint);
    const volumeLine = document.createElement('span');
    volumeLine.className = 'settings-control';
    volumeLine.append(this.volume, this.volumeValue);
    volumeRow.append(volumeHead, volumeLine);

    // 屏幕震动 / 减少动态效果：开关按钮
    const shakeRow = document.createElement('div');
    shakeRow.className = 'settings-row';
    this.screenShake = this.createToggle(shakeRow, TEXTS.settings.screenShake, TEXTS.settings.screenShakeNote, () => {
      const next = !this.screenShake.classList.contains('is-on');
      this.screenShake.classList.toggle('is-on', next);
      this.screenShake.textContent = next ? TEXTS.settings.on : TEXTS.settings.off;
      this.screenShake.setAttribute('aria-checked', String(next));
      actions.onChangeSetting('screenShake', next);
    });

    const motionRow = document.createElement('div');
    motionRow.className = 'settings-row';
    this.reduceMotion = this.createToggle(motionRow, TEXTS.settings.reduceMotion, TEXTS.settings.reduceMotionNote, () => {
      const next = !this.reduceMotion.classList.contains('is-on');
      this.reduceMotion.classList.toggle('is-on', next);
      this.reduceMotion.textContent = next ? TEXTS.settings.on : TEXTS.settings.off;
      this.reduceMotion.setAttribute('aria-checked', String(next));
      actions.onChangeSetting('reduceMotion', next);
    });

    list.append(volumeRow, shakeRow, motionRow);

    this.back = createButton(TEXTS.settings.back, actions.onCloseSettings);
    this.element.append(title, list, this.back);
    parent.appendChild(this.element);
  }

  update(snapshot: SettingsSnapshot): void {
    const { settings } = snapshot;
    this.volume.value = Math.round(settings.masterVolume * 100).toString();
    this.volumeValue.textContent = `${Math.round(settings.masterVolume * 100)}%`;
    this.setToggle(this.screenShake, settings.screenShake);
    this.setToggle(this.reduceMotion, settings.reduceMotion);
    this.back.textContent = snapshot.backLabel;
  }

  show(): void {
    this.element.hidden = false;
  }

  hide(): void {
    this.element.hidden = true;
  }

  private setToggle(button: HTMLButtonElement, on: boolean): void {
    button.classList.toggle('is-on', on);
    button.textContent = on ? TEXTS.settings.on : TEXTS.settings.off;
    button.setAttribute('aria-checked', String(on));
  }

  private createToggle(
    row: HTMLElement,
    labelText: string,
    hintText: string,
    onClick: () => void,
  ): HTMLButtonElement {
    const head = document.createElement('span');
    head.className = 'settings-head';
    const label = document.createElement('span');
    label.className = 'settings-label';
    label.textContent = labelText;
    const hint = document.createElement('span');
    hint.className = 'settings-hint';
    hint.textContent = hintText;
    head.append(label, hint);

    const toggle = createButton(TEXTS.settings.off, onClick);
    toggle.classList.add('settings-toggle');
    toggle.setAttribute('role', 'switch');
    toggle.setAttribute('aria-checked', 'false');
    row.append(head, toggle);
    return toggle;
  }
}

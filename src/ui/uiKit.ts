/** 界面动作回调集合：UI 只读状态、通过这里通知 app 层。 */
export interface UIActions {
  readonly onStart: () => void;
  readonly onOpenAppearance: () => void;
  readonly onOpenHowto: () => void;
  readonly onOpenSettings: () => void;
  readonly onSelectAppearance: (id: string) => void;
  readonly onCloseAppearance: () => void;
  readonly onCloseHowto: () => void;
  readonly onCloseSettings: () => void;
  readonly onChangeSetting: (
    key: 'masterVolume' | 'screenShake' | 'reduceMotion',
    value: number | boolean,
  ) => void;
  readonly onResume: () => void;
  readonly onRestart: () => void;
  readonly onBackToMenu: () => void;
  readonly onRetry: () => void;
}

export type UIButtonVariant = 'primary' | 'ghost';

/** 通用按钮工厂：原生 <button>，文案只来自 texts.ts */
export function createButton(
  label: string,
  onClick: () => void,
  variant: UIButtonVariant = 'ghost',
): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `ui-button ui-button-${variant}`;
  button.textContent = label;
  button.addEventListener('click', () => onClick());
  return button;
}

/** 简易标题 / 副标题 */
export function createHeading(text: string, className: string, tag: 'h1' | 'h2' = 'h2'): HTMLElement {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  return el;
}

/** 输入动作：映射 W / S / A / D / Esc / R / Enter；没有前进、停止、倒退、手动切换维度的键。 */
export type InputAction =
  | 'jump'
  | 'slide'
  | 'laneLeft'
  | 'laneRight'
  | 'pause'
  | 'restart'
  | 'confirm';

export type InputPhase = 'press' | 'release';

export type InputHandler = (action: InputAction, phase: InputPhase) => void;

/** 物理键位表（用 event.code，与键盘布局无关）；Enter 只在主菜单 / 结算用作「开始 / 重试」 */
const KEY_BINDINGS: Readonly<Record<string, InputAction>> = {
  KeyW: 'jump',
  KeyS: 'slide',
  KeyA: 'laneLeft',
  KeyD: 'laneRight',
  Escape: 'pause',
  KeyR: 'restart',
  Enter: 'confirm',
  NumpadEnter: 'confirm',
};

/**
 * 键盘 → 动作事件。
 * 按下只发一次 press（忽略系统重复），按住状态可用 isDown() 查询（滑铲等按住语义在 P3 使用）。
 * 带 Ctrl / Meta / Alt 的组合键不拦截，避免劫持浏览器快捷键（如 Ctrl+R）。
 */
export class Input {
  private readonly pressed = new Set<InputAction>();
  private readonly handlers = new Set<InputHandler>();

  constructor() {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
  }

  /** 订阅动作事件，返回取消订阅函数 */
  onAction(handler: InputHandler): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }

  isDown(action: InputAction): boolean {
    return this.pressed.has(action);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    this.pressed.clear();
    this.handlers.clear();
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    // 第三十批：F1 完全屏蔽（不触发任何游戏功能，也阻止浏览器弹出帮助窗口）
    if (event.key === 'F1' || event.code === 'F1') {
      event.preventDefault();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const action = KEY_BINDINGS[event.code];
    if (action === undefined) return;
    if (event.repeat) return;

    this.pressed.add(action);
    this.emit(action, 'press');
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    const action = KEY_BINDINGS[event.code];
    if (action === undefined || !this.pressed.has(action)) return;

    this.pressed.delete(action);
    this.emit(action, 'release');
  };

  /** 切走窗口时清空按住状态，避免回来后角色一直处于按住语义 */
  private readonly handleBlur = (): void => {
    for (const action of this.pressed) {
      this.emit(action, 'release');
    }
    this.pressed.clear();
  };

  private emit(action: InputAction, phase: InputPhase): void {
    for (const handler of this.handlers) {
      handler(action, phase);
    }
  }
}

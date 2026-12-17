/**
 * 应用状态机（P7，纯类：不依赖 DOM / three，可单测）：
 * Boot → Menu → Appearance → Playing → Paused → Results，外加设置 / 操作说明两个覆盖页。
 * - Boot 只能进 Menu；
 * - Menu：Appearance / HowTo / Settings / Playing；Appearance 可返回 Menu（或直接开始 Playing）；
 * - Playing ↔ Paused（Esc）；Paused → Playing（继续 / 重开）/ Menu / Settings / HowTo；
 * - Playing → Results（本轮结束）；Results → Playing（重试）/ Menu；
 * - Settings / HowTo 是覆盖页：从 Menu 或 Paused 打开，返回时回到打开它的状态（overlayOrigin）。
 * 非法流转抛出 `StateTransitionError`，不改动当前状态（绝不静默卡死）。
 */

export type AppState =
  | 'boot'
  | 'menu'
  | 'appearance'
  | 'howto'
  | 'settings'
  | 'playing'
  | 'paused'
  | 'results';

/** 覆盖页的来源：主菜单 / 暂停 */
export type OverlayOrigin = 'menu' | 'paused';

const TRANSITIONS: Readonly<Record<AppState, readonly AppState[]>> = {
  boot: ['menu'],
  menu: ['appearance', 'howto', 'settings', 'playing'],
  appearance: ['menu', 'playing'],
  howto: ['menu', 'paused'],
  settings: ['menu', 'paused'],
  playing: ['paused', 'results', 'menu', 'settings', 'howto'],
  paused: ['playing', 'menu', 'settings', 'howto'],
  results: ['playing', 'menu'],
};

export class StateTransitionError extends Error {
  constructor(
    readonly from: AppState,
    readonly to: AppState,
  ) {
    super(`非法状态流转：${from} → ${to}`);
    this.name = 'StateTransitionError';
  }
}

export type StateListener = (to: AppState, from: AppState) => void;

export class StateMachine {
  private state: AppState = 'boot';
  /** 覆盖页（设置 / 操作说明）从哪个状态打开：menu 或 paused */
  private _overlayOrigin: OverlayOrigin = 'menu';
  private readonly listeners = new Set<StateListener>();

  get current(): AppState {
    return this.state;
  }

  get isPlaying(): boolean {
    return this.state === 'playing';
  }

  get isPaused(): boolean {
    return this.state === 'paused';
  }

  get isResults(): boolean {
    return this.state === 'results';
  }

  /** 覆盖页返回时要回到的状态（设置 / 说明页的「返回」按钮） */
  get overlayOrigin(): OverlayOrigin {
    return this._overlayOrigin;
  }

  can(to: AppState): boolean {
    return TRANSITIONS[this.state].includes(to);
  }

  /** 尝试流转；非法时抛 `StateTransitionError` 且状态不变 */
  go(to: AppState): void {
    if (!this.can(to)) throw new StateTransitionError(this.state, to);
    const from = this.state;
    if (to === 'settings' || to === 'howto') {
      this._overlayOrigin = from === 'paused' ? 'paused' : 'menu';
    }
    this.state = to;
    for (const listener of this.listeners) listener(to, from);
  }

  /** 订阅状态变化，返回取消订阅函数 */
  on(listener: StateListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  reset(): void {
    this.state = 'boot';
    this._overlayOrigin = 'menu';
  }
}

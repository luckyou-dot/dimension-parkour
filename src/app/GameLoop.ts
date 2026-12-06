import { CONFIG } from './config';

/**
 * 固定步长累加器：纯逻辑，不依赖 rAF / DOM，可在 Node 中单测。
 * - 每次 advance() 返回本帧应执行的固定步数；
 * - 单帧 delta 被钳制在 maxFrameDelta 以内；
 * - alpha 是「距离上一次固定步还差多少步」的插值系数，供渲染插值使用。
 */
export class FixedStepAccumulator {
  private accumulator = 0;
  /** 渲染插值系数，取值 [0, 1) */
  public alpha = 0;

  constructor(
    private readonly fixedDt: number = CONFIG.loop.fixedDt,
    private readonly maxFrameDelta: number = CONFIG.loop.maxFrameDelta,
  ) {}

  advance(frameDelta: number): number {
    const clamped = Math.min(Math.max(frameDelta, 0), this.maxFrameDelta);
    this.accumulator += clamped;

    let steps = 0;
    while (this.accumulator >= this.fixedDt) {
      this.accumulator -= this.fixedDt;
      steps += 1;
    }

    this.alpha = this.accumulator / this.fixedDt;
    return steps;
  }

  reset(): void {
    this.accumulator = 0;
    this.alpha = 0;
  }
}

export interface LoopHandlers {
  /** 固定步长逻辑更新，dt 恒为 CONFIG.loop.fixedDt */
  fixedUpdate(dt: number): void;
  /** 渲染：alpha 用于插值，frameDelta 为原始帧间隔（诊断用；逻辑推进的钳制在累加器内部），logicSteps 为本帧执行的逻辑步数 */
  render(alpha: number, frameDelta: number, logicSteps: number): void;
}

/**
 * 主循环：requestAnimationFrame + 固定时间步 1/60s 累加器。
 * 逻辑推进与渲染解耦，渲染帧率不影响玩法结果。
 */
export class GameLoop {
  private readonly accumulator = new FixedStepAccumulator();
  private rafId: number | null = null;
  private lastTimestampMs: number | null = null;

  constructor(private readonly handlers: LoopHandlers) {}

  get running(): boolean {
    return this.rafId !== null;
  }

  start(): void {
    if (this.rafId !== null) return;
    this.lastTimestampMs = null;
    this.accumulator.reset();
    this.rafId = requestAnimationFrame(this.tick);
  }

  stop(): void {
    if (this.rafId === null) return;
    cancelAnimationFrame(this.rafId);
    this.rafId = null;
    this.lastTimestampMs = null;
  }

  private readonly tick = (timestampMs: number): void => {
    const rawDelta =
      this.lastTimestampMs === null ? 0 : (timestampMs - this.lastTimestampMs) / 1000;
    this.lastTimestampMs = timestampMs;

    const logicSteps = this.accumulator.advance(rawDelta);
    for (let i = 0; i < logicSteps; i += 1) {
      this.handlers.fixedUpdate(CONFIG.loop.fixedDt);
    }

    this.handlers.render(this.accumulator.alpha, Math.max(rawDelta, 0), logicSteps);

    this.rafId = requestAnimationFrame(this.tick);
  };
}

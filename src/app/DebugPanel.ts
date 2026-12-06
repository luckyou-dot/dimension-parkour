/**
 * F1 调试面板（仅开发构建启用，发布构建中不创建）。
 * P1 阶段提供循环与渲染指标；后续阶段补齐玩法字段。
 */
export interface DebugStats {
  drawCalls?: number;
  triangles?: number;
  /** 已跑距离（m） */
  distance?: number;
  /** 当前速度（m/s） */
  speed?: number;
  /** 当前车道序号：0 左 / 1 中 / 2 右 */
  lane?: number;
  /** 当前维度：'3D' | '2D' */
  dimension?: string;
  /** 当前倍率 */
  multiplier?: number;
  /** 3D 相机当前 FOV（随速度变化，验证速度感用） */
  fov?: number;
  /** 当前 chunk 标识 */
  chunk?: string;
  /** 场上飞行物数量 */
  projectiles?: number;
  /** 场上碰撞体数量 */
  colliders?: number;
}

const REFRESH_INTERVAL = 0.25;

export class DebugPanel {
  private readonly element: HTMLPreElement;
  private visible = false;
  private elapsed = 0;
  private frames = 0;
  private fps = 0;
  private frameMs = 0;
  private latestSteps = 0;
  private latestAlpha = 0;

  constructor(
    parent: HTMLElement,
    private readonly provider: () => DebugStats,
  ) {
    this.element = document.createElement('pre');
    this.element.className = 'debug-panel';
    this.element.hidden = true;
    parent.appendChild(this.element);
    window.addEventListener('keydown', this.handleKeyDown);
  }

  toggle(): void {
    this.visible = !this.visible;
    this.element.hidden = !this.visible;
    if (this.visible) {
      this.element.textContent = this.composeText();
    }
  }

  /** 每帧调用：累计帧时间，按 0.25s 节流刷新文本 */
  update(frameDelta: number, logicSteps: number, alpha: number): void {
    this.elapsed += frameDelta;
    this.frames += 1;
    this.latestSteps = logicSteps;
    this.latestAlpha = alpha;

    if (this.elapsed < REFRESH_INTERVAL) return;
    this.fps = this.frames / this.elapsed;
    this.frameMs = (this.elapsed / this.frames) * 1000;
    this.elapsed = 0;
    this.frames = 0;

    if (this.visible) {
      this.element.textContent = this.composeText();
    }
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    this.element.remove();
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'F1' || event.repeat) return;
    event.preventDefault();
    this.toggle();
  };

  private composeText(): string {
    const stats = this.provider();
    const number = (value: number | undefined, digits = 0): string =>
      value === undefined ? '-' : value.toFixed(digits);
    const text = (value: string | undefined): string => value ?? '-';

    return [
      `FPS ${this.fps.toFixed(1)} | 帧 ${this.frameMs.toFixed(1)}ms | 逻辑步 ${this.latestSteps} | alpha ${this.latestAlpha.toFixed(2)}`,
      `绘制调用 ${number(stats.drawCalls)} | 三角面 ${number(stats.triangles)} | FOV ${number(stats.fov, 1)}`,
      `距离 ${number(stats.distance, 1)}m | 速度 ${number(stats.speed, 2)} m/s | 车道 ${number(stats.lane)}`,
      `维度 ${text(stats.dimension)} | 倍率 ${number(stats.multiplier, 1)}`,
      `chunk ${text(stats.chunk)} | 飞行物 ${number(stats.projectiles)} | 碰撞体 ${number(stats.colliders)}`,
    ].join('\n');
  }
}

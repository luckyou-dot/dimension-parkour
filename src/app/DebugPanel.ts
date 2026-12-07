/**
 * F1 调试面板（仅开发构建启用，发布构建中不创建）。
 * P1 阶段提供循环与渲染指标；后续阶段补齐玩法字段。
 */
export interface DebugStats {
  drawCalls?: number;
  triangles?: number;
  /** 已跑距离（m，玩家实际 z） */
  distance?: number;
  /** 当前前进速度（m/s，撞上实体或失败时为 0） */
  speed?: number;
  /** 速度钟（m；与玩家距离同步推进，失败后一起冻结） */
  worldDistance?: number;
  /** 世界速度（m/s，速度曲线） */
  worldSpeed?: number;
  /** cameraLead：相机额外前移量（m） */
  lag?: number;
  /** 是否被 world 实体挡住前进 */
  blocked?: boolean;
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
  /** 玩家状态标签，例如 Jump+LaneChange */
  playerState?: string;
  /** 角色脚底高度（m） */
  playerY?: number;
  /** 当前碰撞高度（站立 1.8 / 滑铲 0.9） */
  playerHeight?: number;
  /** 垂直速度（m/s） */
  verticalSpeed?: number;
  /** 是否站在地面上 */
  grounded?: boolean;
  /** Stumble 阶段：none / hold / recover */
  stumblePhase?: string;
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
      `进度 ${number(stats.worldDistance, 1)}m | 落后 ${number(stats.lag, 2)}m | 拦截 ${stats.blocked === undefined ? '-' : stats.blocked ? '是' : '否'} | 世界速度 ${number(stats.worldSpeed, 2)}`,
      `状态 ${text(stats.playerState)} | 脚底 ${number(stats.playerY, 2)}m | 碰撞高 ${number(stats.playerHeight, 2)}m | 垂直速度 ${number(stats.verticalSpeed, 2)} | 地面 ${stats.grounded === undefined ? '-' : stats.grounded ? '是' : '否'}`,
      `受击 ${text(stats.stumblePhase)}`,
      `维度 ${text(stats.dimension)} | 倍率 ${number(stats.multiplier, 1)}`,
      `chunk ${text(stats.chunk)} | 飞行物 ${number(stats.projectiles)} | 碰撞体 ${number(stats.colliders)}`,
    ].join('\n');
  }
}

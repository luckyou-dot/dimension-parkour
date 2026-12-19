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
  /** 当前维度：'3D' | '2D'（目标模式，过渡一开始就变） */
  dimension?: string;
  /** 2D 相机混合系数：0 = 3D，1 = 2D */
  dimensionBlend?: number;
  /** 换维阶段：'无' | '转镜' | '登场' */
  transitionPhase?: string;
  /** 登场进度 0..1 */
  entranceProgress?: number;
  /** 角色屏幕横向比例 0..1；null 表示不可见（相机后方） */
  screenX?: number | null;
  /** 下一处维度切换的玩家距离（m） */
  nextDimensionDistance?: number;
  /** 下一处切换的目标模式：'3D' | '2D' */
  nextDimensionMode?: string;
  /** 是否处于提前 1.5s 的切换预警窗口 */
  dimensionWarning?: boolean;
  /** 是否处于维度过渡保护（不判定障碍） */
  protection?: boolean;
  /** 玩家横向位置 x（2D 锁中道验证用） */
  x?: number;
  /** 当前倍率 */
  multiplier?: number;
  /** 总分（P6 第二段） */
  score?: number;
  /** 已收集的金币 / 星星数 */
  coins?: number;
  stars?: number;
  /** 场上未收集的拾取物数量 */
  pickups?: number;
  /** 3D 追尾相机的竖直 FOV（度） */
  fov?: number;
  /** 2D 正交半高 */
  orthoSize?: number;
  /** 投影混合：0 = 透视，1 = 正交 */
  projectionBlend?: number;
  /** 相机当前世界 yaw / pitch（度）：3D 追尾约 0 / 6，2D 侧视约 90 / 0 */
  cameraYaw?: number;
  cameraPitch?: number;
  /** 当前 chunk 标识 */
  chunk?: string;
  /** 场上飞行物数量 */
  projectiles?: number;
  /** 场上飞行物的明细：类型@车道 距玩家多远 / 会合点距玩家多远 */
  projectileInfo?: string;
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
  /** 当前主题标签（纸雕白昼） */
  theme?: string;
  /** 难度阶段序号（P6 第三段：0 起，按距离分段） */
  difficultyStage?: number;
  /** 当前阶段的障碍密度上限（组 / 100m） */
  densityCap?: number;
  /** 下一次喘息段的起点距离（m） */
  nextBreatherAt?: number;
  /** 当前应用状态（P7：boot / menu / playing / paused / results 等） */
  appState?: string;
  /** 当前外观 id（P7） */
  appearance?: string;
  /** 自适应画质档位摘要（2026-12-18）：tier | 像素比上限 */
  quality?: string;
}

/** 文本刷新节流：10Hz，既够看清跳动，也能在 1.1s 维度过渡中采到多个中间值 */
const REFRESH_INTERVAL = 0.1;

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
      `绘制调用 ${number(stats.drawCalls)} | 三角面 ${number(stats.triangles)} | FOV ${number(stats.fov, 1)} | 正交 ${number(stats.orthoSize, 1)} | 投影 ${number(stats.projectionBlend, 2)} | yaw ${number(stats.cameraYaw, 1)}° / pitch ${number(stats.cameraPitch, 1)}°`,
      `距离 ${number(stats.distance, 1)}m | 速度 ${number(stats.speed, 2)} m/s | 车道 ${number(stats.lane)}`,
      `进度 ${number(stats.worldDistance, 1)}m | 落后 ${number(stats.lag, 2)}m | 拦截 ${stats.blocked === undefined ? '-' : stats.blocked ? '是' : '否'} | 世界速度 ${number(stats.worldSpeed, 2)}`,
      `状态 ${text(stats.playerState)} | 脚底 ${number(stats.playerY, 2)}m | 碰撞高 ${number(stats.playerHeight, 2)}m | 垂直速度 ${number(stats.verticalSpeed, 2)} | 地面 ${stats.grounded === undefined ? '-' : stats.grounded ? '是' : '否'}`,
      `受击 ${text(stats.stumblePhase)}`,
      `得分 ${number(stats.score)} | 金币 ${number(stats.coins)} | 星星 ${number(stats.stars)} | 拾取物 ${number(stats.pickups)}`,
      `维度 ${text(stats.dimension)} | 混合 ${number(stats.dimensionBlend, 2)} | x ${number(stats.x, 2)} | 倍率 ${number(stats.multiplier, 1)}`,
      `换维 ${text(stats.transitionPhase)} | 登场 ${stats.entranceProgress === undefined ? '-' : (stats.entranceProgress * 100).toFixed(0) + '%'} | 屏位 ${stats.screenX === null || stats.screenX === undefined ? '--' : (stats.screenX * 100).toFixed(0) + '%'}`,
      `切换 ${number(stats.nextDimensionDistance)}m 后 → ${text(stats.nextDimensionMode)} | 预警 ${stats.dimensionWarning === undefined ? '-' : stats.dimensionWarning ? '是' : '否'} | 保护 ${stats.protection === undefined ? '-' : stats.protection ? '是' : '否'}`,
      `chunk ${text(stats.chunk)} | 飞行物 ${number(stats.projectiles)} | 碰撞体 ${number(stats.colliders)}${stats.projectileInfo ? ` | ${stats.projectileInfo}` : ''}`,
      `主题 ${text(stats.theme)}`,
      `难度 阶段 ${number(stats.difficultyStage)} | 上限 ${number(stats.densityCap)} 组/100m | 喘息 ${number(stats.nextBreatherAt)}m`,
      `界面 ${text(stats.appState)} | 外观 ${text(stats.appearance)}`,
      `画质 ${text(stats.quality)}`,
    ].join('\n');
  }
}

import { CONFIG } from '../../app/config';
import type { DimensionMode } from '../../core/collision/layers';
import { createRng, randomInt, randomPick, type Rng } from '../../core/rng';
import { DifficultyDirector } from '../DifficultyDirector';
import {
  computeSwitchApproachLength,
  computeSwitchSafetyWindowLength,
  cullObstaclesInWindow,
  hasObstacleInRange,
  type StagedChunk,
} from '../switchSafety';
import { applyThemeVariant, themeIndexAt } from '../themeCycle';
import { createChunkRuntime, type ChunkRuntime } from './ChunkRuntime';
import type { ChunkDefinition, ChunkManifest, RawChunk } from './ChunkTypes';
import { validateChunk } from './ChunkValidator';
import { ChunkWorld } from './ChunkWorld';
import { breatherDefinition, connectorDefinition, safeChunkDefinition } from './SafeChunks';

const DEFAULT_SEED = 20261213;
/** 单次 update 的生成步数上限（正常情况下 190m / 20m ≈ 10 步 + 衔接 / 进场 / 暂存） */
const MAX_STEPS = 64;
/** 切点前净空不足时追加的无障碍直线进场段 */
const SWITCH_APPROACH_ID = 'switch-approach';

/** 切点是怎么选出来的：候选边界直接定案 / 补衔接 chunk 或进场段后定案 */
export type SwitchAdjustment = 'normal' | 'deferred';

export interface SwitchPlan {
  /** 切点距离（m）：一定是真实 chunk 边界 */
  readonly distance: number;
  /** 切到哪个维度 */
  readonly mode: DimensionMode;
  readonly adjustment: SwitchAdjustment;
}

export interface ChunkSpawnerOptions {
  readonly manifest: ChunkManifest;
  readonly seed?: number;
}

/**
 * chunk 生成器：维护玩家周围的 chunk（前方 `chunk.lookAheadDistance`、身后 `recycleBehindDistance`），
 * 并负责**换维排期**——切点吸附到真实 chunk 边界，前后净空由构造保证。
 *
 * 排期与前瞻是一体的：生成前沿永远不越过「下一次未定案切点的候选边界」，
 * 因此暂存（pending）的新模式内容一定还没进入玩家视野，丢弃它不会造成画面跳变。
 *
 * 单次 update 的流程：
 * 1. 前沿未到候选边界（`锚点 + pendingInterval` 之后的第一个真实边界）：按当前模式补 chunk；
 * 2. 前沿到达候选边界：
 *    - 出口斜率不为 0：先补一段回到直线的衔接 chunk（2D / safe 段必须直线）；
 *    - 候选边界前 `速度 × switchApproachLead` 内有障碍：追加一段等长的无障碍直线进场段，
 *      切点推进到该段末端（记为 deferred）；进场段本身无障碍，因此最多推迟一次；
 *    - 否则直接定案：用**目标模式**暂存覆盖落地安全窗的 chunk，剔除窗内的障碍后提交，
 *      记录切点。
 *
 * 每个 chunk 在提交前经过两道按距离决定的改写（都不改变判定类型）：
 * - **主题变体**（`themeCycle.applyThemeVariant`）：激光周期 / 崩塌平台长度按 chunk 所属主题取值；
 * - **难度阶梯与密度兜底**（`DifficultyDirector.thin`）：只放出 `stage ≤ 当前阶段` 的障碍，并保证任意 100m 内不超上限。
 * 此外每 500m（500、1000、1500m…）放一段无障碍的喘息段；起点段算第 0 段。
 *
 * 同一随机种子下，生成事件序列（补 chunk / 暂存 / 提交）与玩家推进节奏无关，可重放。
 */
export class ChunkSpawner {
  /** 当前激活 chunk 的碰撞世界（路径相对坐标） */
  public readonly world = new ChunkWorld();

  private readonly pools: Readonly<Record<DimensionMode, readonly ChunkDefinition[]>>;
  private readonly seed: number;
  private readonly difficulty = new DifficultyDirector();

  private rng: Rng;
  private active: ChunkRuntime[] = [];
  private plans: SwitchPlan[] = [];
  private nextIndex = 0;
  private revisionValue = 0;
  /** 前沿之后的生成模式（= 已定案切点的目标模式） */
  private mode: DimensionMode = '3d';
  /** 前沿 chunk 的出口斜率：下一段的入口斜率必须与它相等（C1 连续） */
  private slope = 0;
  private lastId = '';
  /** 上一次切点（或起点）；下一次切点的候选边界 = 锚点 + pendingInterval 之后的第一个真实边界 */
  private anchor = 0;
  private pendingInterval = 0;
  /** 本次排期是否已追加过切点前进场段：进场段本身无障碍，因此最多推迟一次 */
  private approachAdded = false;
  private deferred = false;
  /** 已保留障碍的世界 z：难度抽稀的滑窗统计 */
  private densityHistory: number[] = [];
  /** 下一次喘息段的起点距离（m） */
  private nextBreatherAt = 0;

  constructor(options: ChunkSpawnerOptions) {
    this.seed = options.seed ?? DEFAULT_SEED;
    this.pools = {
      '3d': this.loadPool(options.manifest['3d']),
      '2d': this.loadPool(options.manifest['2d']),
    };
    this.rng = createRng(this.seed);
    this.reset(0);
  }

  /** 当前激活的 chunk（按 z 升序） */
  get chunks(): readonly ChunkRuntime[] {
    return this.active;
  }

  /** chunk 集合每变化一次（生成 / 回收 / 重置）加 1：渲染层据此重建槽位 */
  get revision(): number {
    return this.revisionValue;
  }

  /** 下一个已定案的切点；尚未定案（候选边界还没生成到）时为 null */
  get upcomingSwitch(): SwitchPlan | null {
    return this.plans[0] ?? null;
  }

  /** 从 startDistance 重新开始：同一种子下内容与排期完全一致 */
  reset(startDistance = 0): void {
    this.rng = createRng(this.seed);
    this.active = [];
    this.plans = [];
    this.nextIndex = 0;
    this.mode = '3d';
    this.slope = 0;
    this.lastId = '';
    this.anchor = startDistance;
    this.pendingInterval = this.drawInterval();
    this.approachAdded = false;
    this.deferred = false;
    this.densityHistory = [];
    this.nextBreatherAt = this.difficulty.nextBreatherAt(startDistance);
    this.world.reset();
    // 起点：一段无障碍直线，给玩家起跑反应时间
    this.append(safeChunkDefinition('start'));
    this.update(startDistance);
  }

  update(playerZ: number): void {
    this.recycle(playerZ);
    const horizon = playerZ + CONFIG.chunk.lookAheadDistance;

    for (let step = 0; step < MAX_STEPS; step += 1) {
      const frontier = this.frontierZ();
      if (frontier < this.anchor + this.pendingInterval) {
        if (frontier >= horizon) return;
        this.append(this.draw(this.mode, this.slope, this.lastId, frontier));
        continue;
      }
      this.resolveCandidate(frontier);
    }
  }

  /** 玩家越过切点时由 App 调用：返回要切到的维度；未到切点返回 null */
  consumeSwitch(distance: number): DimensionMode | null {
    const plan = this.plans[0];
    if (plan === undefined || distance < plan.distance) return null;
    this.plans.shift();
    return plan.mode;
  }

  /** z 所在的 chunk */
  chunkAt(z: number): ChunkRuntime | undefined {
    for (const chunk of this.active) {
      if (z >= chunk.startZ && z <= chunk.endZ) return chunk;
    }
    return undefined;
  }

  /** 中心线在世界 x 上的位置；超出已生成范围时按端点斜率线性外推 */
  centerlineX(z: number): number {
    const chunk = this.chunkAt(z);
    if (chunk !== undefined) return chunk.centerX(z);
    const first = this.active[0];
    if (first !== undefined && z < first.startZ) {
      return first.startX - (first.startZ - z) * first.entrySlope;
    }
    const last = this.active[this.active.length - 1];
    if (last !== undefined && z > last.endZ) {
      return last.endX + (z - last.endZ) * last.exitSlope;
    }
    return 0;
  }

  /** 中心线斜率 dx/dz */
  slopeAt(z: number): number {
    const chunk = this.chunkAt(z);
    if (chunk !== undefined) return chunk.slopeAt(z);
    const first = this.active[0];
    if (first !== undefined && z < first.startZ) return first.entrySlope;
    const last = this.active[this.active.length - 1];
    if (last !== undefined && z > last.endZ) return last.exitSlope;
    return 0;
  }

  private loadPool(raws: readonly RawChunk[]): readonly ChunkDefinition[] {
    const pool: ChunkDefinition[] = [];
    for (const raw of raws) {
      const result = validateChunk(raw);
      if (result.ok) {
        pool.push(result.chunk);
      } else {
        console.error(`chunk 校验失败，已跳过：${result.errors.join('；')}`);
      }
    }
    return pool;
  }

  private drawInterval(): number {
    return randomInt(
      this.rng,
      CONFIG.dimension.minInterval,
      CONFIG.dimension.maxInterval,
    );
  }

  private frontierZ(): number {
    return this.active[this.active.length - 1]?.endZ ?? this.anchor;
  }

  private frontierX(): number {
    return this.active[this.active.length - 1]?.endX ?? 0;
  }

  /**
   * 前沿之后该放什么：到喘息段排期点（500m 整数倍）时放喘息段，否则从当前模式的池里选一个。
   * 喘息段必须直线：前沿还在弯道上时先补一段回到直线的衔接 chunk（它本身也是无障碍的）。
   */
  private draw(
    mode: DimensionMode,
    slope: number,
    lastId: string,
    startZ: number,
  ): ChunkDefinition {
    if (startZ >= this.nextBreatherAt) {
      if (slope !== 0) return connectorDefinition(slope);
      this.nextBreatherAt = this.difficulty.nextBreatherAt(startZ);
      return breatherDefinition();
    }
    return this.pick(mode, slope, lastId);
  }

  /** 选一个入口斜率与前沿匹配的 chunk；池里没有匹配项时用衔接 chunk 回到直线 */
  private pick(mode: DimensionMode, slope: number, lastId: string): ChunkDefinition {
    const candidates = this.pools[mode].filter(
      (definition) => (definition.curve?.entrySlope ?? 0) === slope,
    );
    if (candidates.length === 0) return connectorDefinition(slope);
    const fresh = candidates.filter((definition) => definition.id !== lastId);
    return randomPick(this.rng, fresh.length > 0 ? fresh : candidates);
  }

  private append(definition: ChunkDefinition): ChunkRuntime {
    const startZ = this.frontierZ();
    // 主题变体（激光周期 / 崩塌平台长度）→ 难度阶梯与密度兜底，之后才创建运行时实例
    const themed = applyThemeVariant(definition, themeIndexAt(startZ));
    const thinned = this.difficulty.thin(themed, startZ, this.densityHistory);
    const runtime = createChunkRuntime(thinned, this.nextIndex, startZ, this.frontierX());
    this.nextIndex += 1;
    this.active.push(runtime);
    this.slope = runtime.exitSlope;
    this.lastId = definition.id;
    this.commit();
    return runtime;
  }

  private recycle(playerZ: number): void {
    const limit = playerZ - CONFIG.chunk.recycleBehindDistance;
    let removed = false;
    while (this.active.length > 1 && (this.active[0]?.endZ ?? Infinity) < limit) {
      this.active.shift();
      removed = true;
    }
    if (removed) this.commit();
  }

  private commit(): void {
    this.revisionValue += 1;
    this.world.sync(this.active);
  }

  /** 在候选边界定案：前后净空由构造保证（切点前补进场段 / 切点后剔除落地窗内的障碍） */
  private resolveCandidate(boundary: number): void {
    if (this.slope !== 0) {
      // 切点必须落在直线边界：2D / safe 段必须直线，弯道中途切换会留下折角
      this.append(connectorDefinition(this.slope));
      this.deferred = true;
      return;
    }

    // 切点前净空：候选边界前「速度 × switchApproachLead」内有障碍时，在该边界补一段等长的
    // 无障碍直线进场段，切点推进到该段末端；进场段本身无障碍，因此最多推迟一次。
    if (!this.approachAdded && this.hasObstacleBefore(boundary)) {
      this.append(safeChunkDefinition(SWITCH_APPROACH_ID, computeSwitchApproachLength()));
      this.approachAdded = true;
      this.deferred = true;
      return;
    }

    const target: DimensionMode = this.mode === '2d' ? '3d' : '2d';
    const windowLength = computeSwitchSafetyWindowLength(CONFIG.run.speed, target);
    // 切点后净空：暂存内容里与落地安全窗相交的障碍一律剔除后再提交
    const staged = cullObstaclesInWindow(
      this.stagePending(boundary, target, windowLength),
      boundary,
      boundary + windowLength,
    );
    for (const chunk of staged) this.append(chunk.definition);

    this.plans.push({
      distance: boundary,
      mode: target,
      adjustment: this.deferred ? 'deferred' : 'normal',
    });
    this.mode = target;
    this.anchor = boundary;
    this.pendingInterval = this.drawInterval();
    this.approachAdded = false;
    this.deferred = false;
  }

  /** 候选边界前「速度 × switchApproachLead」范围内（激活 chunk）是否有障碍 */
  private hasObstacleBefore(boundary: number): boolean {
    const approach = computeSwitchApproachLength();
    const obstacles = this.active.flatMap((chunk) =>
      chunk.obstacles.map((obstacle) => ({ z: obstacle.z, depth: obstacle.end - obstacle.start })),
    );
    return hasObstacleInRange(boundary - approach, boundary, obstacles);
  }

  /** 用目标模式暂存覆盖落地安全窗的 chunk（不进入激活列表，不参与碰撞与渲染） */
  private stagePending(
    boundary: number,
    mode: DimensionMode,
    windowLength: number,
  ): StagedChunk[] {
    const needed = boundary + windowLength;
    const staged: StagedChunk[] = [];
    let startZ = boundary;
    let slope = this.slope;
    let lastId = this.lastId;
    while (startZ < needed) {
      const definition = this.draw(mode, slope, lastId, startZ);
      staged.push({ definition, startZ });
      startZ += definition.length;
      slope = definition.curve?.exitSlope ?? 0;
      lastId = definition.id;
    }
    return staged;
  }
}

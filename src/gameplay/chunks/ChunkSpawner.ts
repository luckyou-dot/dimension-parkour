import { CONFIG } from '../../app/config';
import type { DimensionMode } from '../../core/collision/layers';
import { createRng, randomInt, randomPick, type Rng } from '../../core/rng';
import {
  computeSwitchSafetyWindowLength,
  isSwitchLandingSafe,
  type SwitchObstacle,
} from '../switchSafety';
import { createChunkRuntime, type ChunkRuntime } from './ChunkRuntime';
import type { ChunkDefinition, ChunkManifest, RawChunk } from './ChunkTypes';
import { validateChunk } from './ChunkValidator';
import { ChunkWorld } from './ChunkWorld';
import { obstacleDepth } from './obstacleGeometry';
import { connectorDefinition, safeChunkDefinition } from './SafeChunks';

const DEFAULT_SEED = 20261213;
/** 单次 update 的生成步数上限（正常情况下 190m / 20m ≈ 10 步 + 安全扫描） */
const MAX_STEPS = 64;

/** 切点是怎么选出来的：首个候选边界就安全 / 向后扫描后安全 / 扫描超限强制切换 */
export type SwitchAdjustment = 'normal' | 'deferred' | 'bestEffort';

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
  /** 调试空轨：只生成无障碍直线 chunk，碰撞仍由调试轨道提供 */
  readonly empty?: boolean;
}

interface StagedChunk {
  readonly definition: ChunkDefinition;
  readonly startZ: number;
}

/**
 * chunk 生成器：维护玩家周围的 chunk（前方 `chunk.lookAheadDistance`、身后 `recycleBehindDistance`），
 * 并负责**换维排期**——切点吸附到真实 chunk 边界，候选边界不安全时向后扫描。
 *
 * 排期与前瞻是一体的：生成前沿永远不越过「下一次未定案切点的候选边界」，
 * 因此暂存（pending）的新模式内容一定还没进入玩家视野，丢弃它不会造成画面跳变。
 *
 * 单次 update 的流程：
 * 1. 前沿未到候选边界（`锚点 + pendingInterval` 之后的第一个真实边界）：按当前模式补 chunk；
 * 2. 前沿到达候选边界：用**目标模式**暂存覆盖落地安全窗的 chunk，用 `switchSafety` 评估净空；
 *    - 安全：提交暂存内容、记录切点；
 *    - 不安全且扫描距离未超限：丢弃暂存，按当前模式再补一个 chunk，推进到下一个真实边界重试；
 *    - 不安全且扫描超限：在当前边界强制切换（bestEffort）；
 * 3. 候选边界处出口斜率不为 0 时先补一段回到直线的衔接 chunk（2D / safe 段必须直线）。
 *
 * 同一随机种子下，生成事件序列（补 chunk / 暂存 / 丢弃 / 提交）与玩家推进节奏无关，可重放。
 */
export class ChunkSpawner {
  /** 当前激活 chunk 的碰撞世界（路径相对坐标） */
  public readonly world = new ChunkWorld();

  private readonly pools: Readonly<Record<DimensionMode, readonly ChunkDefinition[]>>;
  private readonly empty: boolean;
  private readonly seed: number;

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
  /** 本次排期扫描的起点（首个候选边界） */
  private firstCandidate = Infinity;
  private deferred = false;

  constructor(options: ChunkSpawnerOptions) {
    this.empty = options.empty ?? false;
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
    this.firstCandidate = Infinity;
    this.deferred = false;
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
        this.append(this.pick(this.mode, this.slope, this.lastId));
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

  /** 选一个入口斜率与前沿匹配的 chunk；池里没有匹配项时用衔接 chunk 回到直线 */
  private pick(mode: DimensionMode, slope: number, lastId: string): ChunkDefinition {
    if (this.empty) return safeChunkDefinition('debug-empty', CONFIG.chunk.minLength);
    const candidates = this.pools[mode].filter(
      (definition) => (definition.curve?.entrySlope ?? 0) === slope,
    );
    if (candidates.length === 0) return connectorDefinition(slope);
    const fresh = candidates.filter((definition) => definition.id !== lastId);
    return randomPick(this.rng, fresh.length > 0 ? fresh : candidates);
  }

  private append(definition: ChunkDefinition): ChunkRuntime {
    const runtime = createChunkRuntime(
      definition,
      this.nextIndex,
      this.frontierZ(),
      this.frontierX(),
    );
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

  /** 在候选边界定案：安全则切换，否则丢弃暂存内容并推进到下一个真实边界 */
  private resolveCandidate(boundary: number): void {
    if (this.slope !== 0) {
      // 切点必须落在直线边界：2D / safe 段必须直线，弯道中途切换会留下折角
      this.append(connectorDefinition(this.slope));
      this.deferred = true;
      return;
    }
    if (this.firstCandidate === Infinity) this.firstCandidate = boundary;

    const target: DimensionMode = this.mode === '2d' ? '3d' : '2d';
    const staged = this.stagePending(boundary, target);
    const safe = isSwitchLandingSafe(boundary, target, this.stagedObstacles(staged));
    const scanned = boundary - this.firstCandidate;

    if (!safe && scanned < CONFIG.dimension.maxSafetyScanDistance) {
      this.append(this.pick(this.mode, this.slope, this.lastId));
      this.deferred = true;
      return;
    }

    for (const chunk of staged) this.append(chunk.definition);
    this.plans.push({
      distance: boundary,
      mode: target,
      adjustment: safe ? (this.deferred ? 'deferred' : 'normal') : 'bestEffort',
    });
    this.mode = target;
    this.anchor = boundary;
    this.pendingInterval = this.drawInterval();
    this.firstCandidate = Infinity;
    this.deferred = false;
  }

  /** 用目标模式暂存覆盖落地安全窗的 chunk（不进入激活列表，不参与碰撞与渲染） */
  private stagePending(boundary: number, mode: DimensionMode): StagedChunk[] {
    const needed = boundary + computeSwitchSafetyWindowLength(CONFIG.run.speed, mode);
    const staged: StagedChunk[] = [];
    let startZ = boundary;
    let slope = this.slope;
    let lastId = this.lastId;
    while (startZ < needed) {
      const definition = this.pick(mode, slope, lastId);
      staged.push({ definition, startZ });
      startZ += definition.length;
      slope = definition.curve?.exitSlope ?? 0;
      lastId = definition.id;
    }
    return staged;
  }

  private stagedObstacles(staged: readonly StagedChunk[]): SwitchObstacle[] {
    return staged.flatMap((chunk) =>
      chunk.definition.obstacles.map((obstacle) => ({
        z: chunk.startZ + obstacle.z,
        depth: obstacleDepth(obstacle),
        lane: obstacle.lane,
      })),
    );
  }
}

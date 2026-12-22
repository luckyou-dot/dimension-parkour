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
import { applyThemeVariant } from '../themeVariant';
import { fallDistance } from '../jumpMetrics';
import { createChunkRuntime, type ChunkRuntime } from './ChunkRuntime';
import type { ChunkDefinition, ChunkManifest, ChunkObstacleDef, RawChunk } from './ChunkTypes';
import { validateChunk } from './ChunkValidator';
import { ChunkWorld } from './ChunkWorld';
import { obstacleHalfSpan, obstacleLanes } from './obstacles/ObstacleRegistry';
import { breatherDefinition, connectorDefinition, safeChunkDefinition } from './SafeChunks';

const DEFAULT_SEED = 20261213;
/** 单次 update 的生成步数上限（正常情况下 190m / 20m ≈ 10 步 + 衔接 / 进场 / 暂存） */
const MAX_STEPS = 64;
/** 切点前净空不足时追加的无障碍直线进场段 */
const SWITCH_APPROACH_ID = 'switch-approach';

/** 障碍顶部高度（m）：用于判断从高台末端下落时是否会被该障碍（含轻障碍）碰到 */
function obstacleTopHeight(obstacle: ChunkObstacleDef): number {
  const o = CONFIG.obstacle;
  switch (obstacle.type) {
    case 'low_bar':
      return o.lowBarBottom + o.lowBarHeight;
    case 'pillar':
      return obstacle.variant === 'tall' ? o.pillarTallHeight : o.pillarShortHeight;
    case 'iron_frame':
      return o.ironFrameHeight;
    case 'guardrail':
      return o.guardrailBottom + o.guardrailHeight;
    case 'gap':
      return 0;
    case 'crumble':
      return 0.2;
    case 'spike':
      return o.spikeHeight;
    case 'laser_gate':
      return o.laser.bottom + o.laser.height;
    case 'saw':
      return o.saw.pivotHeight;
    case 'phase_wall':
      return obstacle.variant === 'upper' ? o.phaseWall.upperTop : o.phaseWall.lowerTop;
    case 'moving_block':
      return obstacle.variant === 'high'
        ? o.movingBlock.highBottom + o.movingBlock.height
        : o.movingBlock.height;
    case 'jump_pad':
      return o.jumpPad.height;
    case 'high_platform':
      return o.highPlatform.topY;
  }
}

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
 * - **主题变体**（`themeVariant.applyThemeVariant`）：激光周期（3.0s）/ 崩塌平台长度（7.2m）按纸雕白昼取值；
 * - **难度阶梯与密度兜底**（`DifficultyDirector.thin`）：只放出 `stage ≤ 当前阶段` 的障碍，并保证任意 100m 内不超上限。
 * 此外每 500m（500、1000、1500m…）放一段无障碍的喘息段；起点段算第 0 段。
 *
 * 同一随机种子下，生成事件序列（补 chunk / 暂存 / 提交）与玩家推进节奏无关，可重放。
 */
export class ChunkSpawner {
  /** 当前激活 chunk 的碰撞世界（路径相对坐标） */
  public readonly world = new ChunkWorld();

  private readonly pools: Readonly<Record<DimensionMode, readonly ChunkDefinition[]>>;
  private seed: number;
  private readonly difficulty = new DifficultyDirector();

  private rng: Rng;
  /** 2D 随机高台专用随机流：不占用主干 rng，保持同种子下既有轨道与难度曲线不变 */
  private platformRng: Rng;
  /** 3D 随机高台专用随机流（第二十四批）：与 2D 分开，互不扰动 */
  private platform3dRng: Rng;
  /** 3D 是否已经投放过高台：首个可放置的 3D chunk 必定投放，保证进入 3D 后能见到 */
  private platform3dIntroduced = false;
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
    this.platformRng = createRng((this.seed ^ 0x9e3779b9) >>> 0);
    this.platform3dRng = createRng((this.seed ^ 0x51ed270b) >>> 0);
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

  /** 从 startDistance 重新开始：同一种子下内容与排期完全一致；传入新 seed 可开始一条新轨道 */
  reset(startDistance = 0, seed = this.seed): void {
    this.seed = seed;
    this.rng = createRng(this.seed);
    this.platformRng = createRng((this.seed ^ 0x9e3779b9) >>> 0);
    this.platform3dRng = createRng((this.seed ^ 0x51ed270b) >>> 0);
    this.platform3dIntroduced = false;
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
    const picked = randomPick(this.rng, fresh.length > 0 ? fresh : candidates);
    if (mode === '2d') return this.maybeAddPlatform2d(picked);
    return this.maybeAddPlatform3d(picked);
  }

  /**
   * 3D 随机高台（2026-12-20 第二十四批，用户「我 3D 维度下的高台呢」）：与 2D 的单中道不同，
   * 3D 高台必须只落在**某一条车道**上。每个 3D chunk 选中后：
   * - 清单里已有高台（straight-weave / straight-slide / straight-moving）直接沿用并记为已投放；
   * - 否则第一个可放置的 3D chunk 必定投放（优先中道），之后按 `highPlatform.spawnChance3d` 掷骰；
   * - 长度在 `minLength–maxLength` 随机、z 0.5m 步进（全区间扫描合法位置后再随机取一个，
   *   长平台也能在有限空档里可靠放下），用独立随机流 `platform3dRng`（reset 同步复位，不扰动主干 rng）；
   * - 安全约束：含 `jump_pad` 的 chunk 跳过；所选车道内平台占位区间不能压到其它障碍，
   *   末端自然落地点（末端 + `fallDistance(topY)`）前后 `landingClearance` 内无障碍，
   *   末端给切点前净空留出余量（`computeSwitchApproachLength`）。
   * 同一 chunk 只放一个高台；同一种子可重放。
   */
  private maybeAddPlatform3d(definition: ChunkDefinition): ChunkDefinition {
    if (definition.dimension !== '3d') return definition;
    const existing = definition.obstacles.find((obstacle) => obstacle.type === 'high_platform');
    if (existing !== undefined) {
      // 仅当清单高台在阶段 0 就会放出时，才算「3D 已经见过高台」（否则它会被阶段门楣过滤）
      if ((existing.stage ?? 0) === 0) this.platform3dIntroduced = true;
      return definition;
    }
    const cfg = CONFIG.obstacle.highPlatform;
    if (this.platform3dIntroduced && this.platform3dRng() >= cfg.spawnChance3d) return definition;
    if (definition.obstacles.some((obstacle) => obstacle.type === 'jump_pad')) return definition;

    const halfSpans = definition.obstacles.map((obstacle) => obstacleHalfSpan(obstacle));
    const occupied = definition.obstacles.map((obstacle) => obstacleLanes(obstacle));
    const drop = fallDistance(cfg.topY);
    const landingClearance = cfg.landingClearance;
    const entry = CONFIG.chunk.entryClearance;
    const exit = CONFIG.chunk.exitClearance;
    const approach = computeSwitchApproachLength();
    const laneCount = CONFIG.world.laneCenters.length;
    const preferredLane = Math.floor(laneCount / 2);
    const lanes: number[] = [];
    for (let lane = 0; lane < laneCount; lane += 1) lanes.push(lane);
    if (this.platform3dIntroduced) {
      for (let i = lanes.length - 1; i > 0; i -= 1) {
        const j = randomInt(this.platform3dRng, 0, i);
        const a = lanes[i];
        const b = lanes[j];
        if (a !== undefined && b !== undefined) {
          lanes[i] = b;
          lanes[j] = a;
        }
      }
    } else {
      // 首个高台优先中道，方便玩家直接跳上去体验
      const target = lanes.indexOf(preferredLane);
      if (target > 0) lanes.unshift(...lanes.splice(target, 1));
    }
    // 长度也随机打乱尝试顺序：优先尝试某个随机长度，不满足再换其它长度
    const lengths: number[] = [];
    for (let length = cfg.minLength; length <= cfg.maxLength; length += 1) lengths.push(length);
    for (let i = lengths.length - 1; i > 0; i -= 1) {
      const j = randomInt(this.platform3dRng, 0, i);
      const a = lengths[i];
      const b = lengths[j];
      if (a !== undefined && b !== undefined) {
        lengths[i] = b;
        lengths[j] = a;
      }
    }

    for (const lane of lanes) {
      for (const length of lengths) {
        const minCenter = entry + length / 2;
        const maxCenter = definition.length - exit - approach - length / 2;
        if (maxCenter < minCenter) continue;
        const steps = Math.floor((maxCenter - minCenter) / 0.5);
        const valid: number[] = [];
        for (let step = 0; step <= steps; step += 1) {
          const z = minCenter + step * 0.5;
          const start = z - length / 2;
          const end = z + length / 2;
          const landing = end + drop;
          let conflict = false;
          for (let i = 0; i < definition.obstacles.length; i += 1) {
            const occupies = occupied[i];
            const half = halfSpans[i];
            const obstacle = definition.obstacles[i];
            if (obstacle === undefined || half === undefined || occupies === undefined) continue;
            if (!occupies.includes(null) && !occupies.includes(lane)) continue;
            const near = obstacle.z - half;
            const far = obstacle.z + half;
            // 1) 平台占位区间（同一车道 / 全宽障碍）不能压到任何障碍
            if (far > start - 0.3 && near < end + 0.3) {
              conflict = true;
              break;
            }
            // 2) 落地点前后 landingClearance 内不能有障碍（含断崖 / 崩塌平台等地面缺失）
            if (far > landing - landingClearance && near < landing + landingClearance) {
              conflict = true;
              break;
            }
            // 3) 平台末端到落地窗口之前的下落路径：按自由落体检查障碍顶部是否高于当时脚底高度，
            //    避免高轻障碍（如 1.7m 的细铁架）藏在平台末端下方，落下途中把玩家阴到
            if (far > end - 0.3 && near < landing - landingClearance) {
              const d = Math.max(0, far + CONFIG.player.radius - end);
              const t = d / CONFIG.run.speed;
              const feetY = cfg.topY - 0.5 * CONFIG.jump.gravity * t * t;
              if (obstacleTopHeight(obstacle) > feetY + 0.02) {
                conflict = true;
                break;
              }
            }
          }
          if (!conflict) valid.push(z);
        }
        if (valid.length === 0) continue;
        const z = valid[randomInt(this.platform3dRng, 0, valid.length - 1)] ?? 0;
        this.platform3dIntroduced = true;
        const platform: ChunkObstacleDef = { type: 'high_platform', lane, z, depth: length };
        return { ...definition, obstacles: [...definition.obstacles, platform] };
      }
    }
    return definition;
  }

  /**
   * 2D 随机高台（2026-12-20 第二十三批；第三十一批修正与障碍叠放 / 落下被阴）：
   * 2D 侧视是单中道，高台以「随机出现」加入——每个 2D chunk 生成时按 `highPlatform.spawnChance2d` 掷一次，
   * 长度在 `minLength–maxLength` 内随机、位置 0.5m 步进全区间扫描，用独立随机流 `platformRng`。
   * 第三十一批：单中道没有第二条车道可绕开障碍，平台若与障碍叠在一起（如压着 crumble / 高处移动块 / 锯片），
   * 或落下走廊里藏着低矮轻障碍，玩家会莫名其妙被阴。因此 2D 投放改为：
   * - 在所有合法位置里选「需要清掉的障碍最少」的那批（并列随机取一个）；
   * - 清掉与平台占位 `[start−0.3, end+0.3]` 或下落走廊 `[end−0.3, landing + landingClearance]`
   *   重叠的障碍（`landing = end + fallDistance(topY)`），把这块变成干净的高台跑道；
   * - 给切点前净空留出余量（`computeSwitchApproachLength`），不落在 chunk 末端的换维进场区；
   * - 含弹跳板或已有高台的 chunk 不投放。
   * 同一种子可重放。
   */
  private maybeAddPlatform2d(definition: ChunkDefinition): ChunkDefinition {
    if (definition.dimension !== '2d') return definition;
    const cfg = CONFIG.obstacle.highPlatform;
    if (this.platformRng() >= cfg.spawnChance2d) return definition;
    if (definition.obstacles.some((obstacle) => obstacle.type === 'jump_pad')) return definition;
    if (definition.obstacles.some((obstacle) => obstacle.type === 'high_platform')) return definition;

    const halfSpans = definition.obstacles.map((obstacle) => obstacleHalfSpan(obstacle));
    const drop = fallDistance(cfg.topY);
    const landingClearance = cfg.landingClearance;
    const entry = CONFIG.chunk.entryClearance;
    const exit = CONFIG.chunk.exitClearance;
    // 给切点前净空留出余量：2D 随机高台不会落在 chunk 末端换维进场区的范围内
    const approach = computeSwitchApproachLength();
    const lane = Math.floor(CONFIG.world.laneCenters.length / 2);
    const lengths: number[] = [];
    for (let length = cfg.minLength; length <= cfg.maxLength; length += 1) lengths.push(length);
    for (let i = lengths.length - 1; i > 0; i -= 1) {
      const j = randomInt(this.platformRng, 0, i);
      const a = lengths[i];
      const b = lengths[j];
      if (a !== undefined && b !== undefined) {
        lengths[i] = b;
        lengths[j] = a;
      }
    }

    for (const length of lengths) {
      const minCenter = entry + length / 2;
      const maxCenter = definition.length - exit - approach - length / 2;
      if (maxCenter < minCenter) continue;
      const steps = Math.floor((maxCenter - minCenter) / 0.5);
      let bestCost = Infinity;
      const best: number[] = [];
      for (let step = 0; step <= steps; step += 1) {
        const z = minCenter + step * 0.5;
        const start = z - length / 2;
        const end = z + length / 2;
        const landing = end + drop;
        let cost = 0;
        for (let i = 0; i < definition.obstacles.length; i += 1) {
          const obstacle = definition.obstacles[i];
          const half = halfSpans[i];
          if (obstacle === undefined || half === undefined) continue;
          const near = obstacle.z - half;
          const far = obstacle.z + half;
          const inFootprint = far > start - 0.3 && near < end + 0.3;
          const inCorridor = far > end - 0.3 && near < landing + landingClearance;
          if (inFootprint || inCorridor) cost += 1;
        }
        if (cost < bestCost) {
          bestCost = cost;
          best.length = 0;
          best.push(z);
        } else if (cost === bestCost) {
          best.push(z);
        }
      }
      if (best.length === 0) continue;
      const z = best[randomInt(this.platformRng, 0, best.length - 1)] ?? 0;
      const start = z - length / 2;
      const end = z + length / 2;
      const landing = end + drop;
      const keptObstacles = definition.obstacles.filter((obstacle) => {
        const half = obstacleHalfSpan(obstacle);
        const near = obstacle.z - half;
        const far = obstacle.z + half;
        const inFootprint = far > start - 0.3 && near < end + 0.3;
        const inCorridor = far > end - 0.3 && near < landing + landingClearance;
        return !inFootprint && !inCorridor;
      });
      const platform: ChunkObstacleDef = { type: 'high_platform', lane, z, depth: length };
      return { ...definition, obstacles: [...keptObstacles, platform] };
    }
    return definition;
  }

  private append(definition: ChunkDefinition): ChunkRuntime {
    const startZ = this.frontierZ();
    // 主题变体（纸雕白昼：激光周期 / 崩塌平台长度）→ 难度阶梯与密度兜底，之后才创建运行时实例
    const themed = applyThemeVariant(definition);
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

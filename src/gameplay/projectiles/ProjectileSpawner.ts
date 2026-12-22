import { CONFIG } from '../../app/config';
import type { DimensionMode } from '../../core/collision/layers';
import { createRng, randomRange, type Rng } from '../../core/rng';
import type { SwitchPlan } from '../chunks/ChunkSpawner';
import type { ChunkRuntime } from '../chunks/ChunkRuntime';
import { obstacleLanes } from '../chunks/obstacles/ObstacleRegistry';
import type { CollisionSink, ObstacleRuntime } from '../chunks/obstacles/ObstacleTypes';
import { jumpPadFlightDistance } from '../jumpMetrics';
import { CENTER_LANE, LANE_COUNT, laneCenterAt } from '../LaneSystem';
import { computeSwitchSafetyWindowLength } from '../switchSafety';
import { missileBox, missileCenterY } from './Missile';
import type { ProjectileWarning } from './Warning';

/**
 * 飞行物类型：三种发射高度的导弹（2026-12-20 用户指定：滑铲高度 / 正常奔跑高度 / 第一次跳跃高度；
 * 2026-12-19 已移除陨石）
 */
export const PROJECTILE_KINDS = ['missile_slide', 'missile_run', 'missile_jump'] as const;
export type ProjectileKind = (typeof PROJECTILE_KINDS)[number];

/** 飞行物的 obstacleId 起点：与 chunk 障碍 id（chunk 序号 × 64 + 序号）不重叠 */
const PROJECTILE_ID_BASE = 1_000_000;

/** 生成条件不满足时的重试间隔（s） */
const SPAWN_RETRY_INTERVAL = 0.2;
const DEFAULT_SEED = 20261214;
/** 3D 车道加权：玩家当前车道的抽签权重（其余车道各 1）——三条车道都能出导弹，玩家车道更容易被选 */
const PLAYER_LANE_WEIGHT = 2;

export interface Projectile {
  /** 稳定标识：「同一障碍只触发一次」按它判断 */
  id: number;
  kind: ProjectileKind;
  /** 生成时的车道序号（表现层在 3D 用它定位；2D 一律投影到中道） */
  lane: number;
  /** 相对中心线的车道偏移 */
  x: number;
  /** 当前 z（世界前进轴） */
  z: number;
  /** 当前高度（m）：弹体中心高度 */
  y: number;
  /** 出现位置 / 预定会合点（世界 z） */
  spawnZ: number;
  meetZ: number;
  /** 沿 z 逼近玩家的速度（m/s） */
  speed: number;
  /** 从生成到会合的时长（s），恒 ≥ warnLeadTime */
  leadTime: number;
  /** 已经过的时长（s） */
  elapsed: number;
  warning: ProjectileWarning;
  active: boolean;
}

export interface ProjectileSpawnContext {
  /** 玩家当前 z（m） */
  readonly playerZ: number;
  /** 玩家当前前进速度（m/s）：被挡 / 失败时为 0 */
  readonly playerSpeed: number;
  readonly mode: DimensionMode;
  readonly chunks: readonly ChunkRuntime[];
  /** 维度过渡是否已结束：过渡期间不生成（玩家无法变道，且过渡保护期不判定障碍） */
  readonly stable: boolean;
  /** 受击恢复中不生成：速度在变，会合点预测不准 */
  readonly stumbling: boolean;
  /** 玩家当前车道：3D 下优先在玩家所在车道生成 */
  readonly playerLane: number;
  /** 下一个已定案的换维切点；没有则 null */
  readonly upcomingSwitch: SwitchPlan | null;
}

export interface ProjectileSpawnerCallbacks {
  onSpawn?: (projectile: Projectile) => void;
}

export interface ProjectileLaunch {
  /** 生成点在玩家前方多远（m） */
  readonly distance: number;
  /** 沿 z 逼近玩家的速度（m/s） */
  readonly speed: number;
  /** 从生成到会合的时长（s） */
  readonly leadTime: number;
}

/**
 * 生成距离与弹速（附录 A4「预警先行 + 弹速自适应」）：
 * `距离 = (弹速 + 玩家速度) × warnLeadTime`，并要求距离 ∈ [35, 45]、弹速 ∈ [20, 28]。
 * 由此解出弹速的可行区间 `[max(speedMin, 35 / T − u), min(speedMax, 45 / T − u)]`
 * （u = 11 m/s、T = 1.4s 时为 20–24.7 m/s，对应距离 43.4–50m），预警恒为 1.4s。
 * 区间为空（玩家速度异常）时返回 null，不生成。
 */
export function resolveLaunch(playerSpeed: number, fraction: number): ProjectileLaunch | null {
  const { spawnMinDistance, spawnMaxDistance, speedMin, speedMax, warnLeadTime } =
    CONFIG.projectiles;
  const low = Math.max(speedMin, spawnMinDistance / warnLeadTime - playerSpeed);
  const high = Math.min(speedMax, spawnMaxDistance / warnLeadTime - playerSpeed);
  if (high < low) return null;
  const speed = low + (high - low) * Math.min(1, Math.max(0, fraction));
  const distance = (speed + playerSpeed) * warnLeadTime;
  return { distance, speed, leadTime: distance / (speed + playerSpeed) };
}

/** 障碍在「会合区」判定里算到多远为止：弹跳板要到落地点，其余到占位末端 */
function obstacleFarEdge(obstacle: ObstacleRuntime): number {
  if (obstacle.kind === 'jump_pad') {
    return obstacle.end + CONFIG.player.radius + jumpPadFlightDistance();
  }
  return obstacle.end;
}

/**
 * 飞行物生成器：固定容量的对象池，前方 35–50m 生成，弹速 20–28 m/s，预警 ≥ 1.4s。
 *
 * 只在**会合区安全**时生成：会合点前 `clearance.before`、后 `clearance.after` 的范围内，
 * 导弹所在车道不能有固定障碍（2D 下所有车道的障碍都会投影到中道，一律算），
 * 也不能落在换维切点到落地安全窗之间。三种发射高度各有躲法（2026-12-20）：
 * 滑铲高度只能跳、奔跑高度可滑铲或跳、跳跃高度不能起跳（站立 / 滑铲通过）；
 * 会合区与固定障碍重叠会出现「必须同时跳又滑 / 必须跳又被跳跃高度导弹打中」的必死组合。
 *
 * 碰撞走致命层（2026-12-19 用户要求「撞到或者碰上导弹都判定为失败死亡」）：
 * 任何接触（站立 / 跳跃 / 滑铲，无论在不在受击恢复期）都直接判「被导弹击中」失败死亡；
 * 滑铲从下方、跳跃从上方躲开则不判定。
 */
export class ProjectileSpawner {
  /** 对象池：槽位复用，不在运行期分配 */
  public readonly slots: readonly Projectile[];
  private rng: Rng;
  private cooldown: number = CONFIG.projectiles.intervalMin;
  private serial = 0;

  private seed: number;

  constructor(
    private readonly callbacks: ProjectileSpawnerCallbacks = {},
    seed: number = DEFAULT_SEED,
  ) {
    this.seed = seed;
    this.rng = createRng(seed);
    this.slots = Array.from({ length: CONFIG.projectiles.poolSize }, () => idleProjectile());
  }

  get activeCount(): number {
    return this.slots.reduce((count, projectile) => count + (projectile.active ? 1 : 0), 0);
  }

  /** 重新开始：传入新 seed 可换一套导弹时序，否则按当前种子重放 */
  reset(seed = this.seed): void {
    this.seed = seed;
    this.rng = createRng(this.seed);
    this.cooldown = CONFIG.projectiles.intervalMin;
    this.serial = 0;
    for (const projectile of this.slots) projectile.active = false;
  }

  /** 每逻辑步：推进在飞的导弹，并在冷却结束后尝试生成（条件不满足则每 0.2s 重试） */
  update(dt: number, context: ProjectileSpawnContext): void {
    const step = Math.max(dt, 0);
    for (const projectile of this.slots) {
      if (projectile.active) this.advance(projectile, step, context.playerZ);
    }

    this.cooldown -= step;
    if (this.cooldown > 0) return;
    if (!this.trySpawn(context)) this.cooldown = SPAWN_RETRY_INTERVAL;
  }

  /** 把当前有判定的盒写入收集器（2D 投影与层激活由 ChunkWorld 处理；走致命层，碰到即失败死亡） */
  collect(sink: CollisionSink): void {
    for (const projectile of this.slots) {
      if (!projectile.active) continue;
      const box = missileBox(projectile.kind, projectile.x, projectile.z);
      if (sink.pushProjectileLethal !== undefined) {
        sink.pushProjectileLethal(box, projectile.id);
      } else {
        sink.pushLethal(box, projectile.id);
      }
    }
  }

  private advance(projectile: Projectile, step: number, playerZ: number): void {
    projectile.elapsed += step;
    projectile.warning.elapsed = projectile.elapsed;
    projectile.z = projectile.spawnZ - projectile.speed * projectile.elapsed;
    if (projectile.z < playerZ - CONFIG.projectiles.despawnBehind) projectile.active = false;
  }

  private trySpawn(context: ProjectileSpawnContext): boolean {
    if (!context.stable || context.stumbling) return false;
    if (context.playerZ < CONFIG.projectiles.startGraceDistance) return false;

    const launch = resolveLaunch(context.playerSpeed, this.rng());
    if (launch === null) return false;
    const meetZ = context.playerZ + context.playerSpeed * launch.leadTime;

    // 3D：三车道都能出导弹（任意车道），但玩家所在车道概率更高：
    // 首选车道 = 玩家车道（权重 PLAYER_LANE_WEIGHT）与另外两条（各权重 1）的加权随机；
    // 首选车道会合区被障碍挡住时，顺序回退到其余车道（顺序随机）。
    const kindOrder = this.shuffled(PROJECTILE_KINDS);
    const laneOrder = context.mode === '2d' ? [CENTER_LANE] : this.laneOrder(context.playerLane);
    for (const lane of laneOrder) {
      for (const kind of kindOrder) {
        if (!this.isZoneSafe(kind, lane, meetZ, context)) continue;
        this.spawn(kind, lane, launch, context.playerZ, meetZ);
        return true;
      }
    }
    return false;
  }

  /**
   * 占用一个空闲槽位并放入导弹；池满时返回 null。
   * 正常游玩由 `update` 在会合区安全时调用；单测用它摆放指定类型 / 车道的导弹。
   */
  spawn(
    kind: ProjectileKind,
    lane: number,
    launch: ProjectileLaunch,
    playerZ: number,
    meetZ: number,
  ): Projectile | null {
    const slot = this.slots.find((projectile) => !projectile.active);
    if (slot === undefined) return null;

    const x = laneCenterAt(lane);
    slot.id = PROJECTILE_ID_BASE + this.serial;
    this.serial += 1;
    slot.kind = kind;
    slot.lane = lane;
    slot.x = x;
    slot.spawnZ = playerZ + launch.distance;
    slot.meetZ = meetZ;
    slot.speed = launch.speed;
    slot.leadTime = launch.leadTime;
    slot.elapsed = 0;
    slot.z = slot.spawnZ;
    slot.y = missileCenterY(kind);
    slot.active = true;
    slot.warning = {
      laneX: x,
      meetZ,
      height: slot.y,
      leadTime: launch.leadTime,
      elapsed: 0,
    };
    this.cooldown = randomRange(
      this.rng,
      CONFIG.projectiles.intervalMin,
      CONFIG.projectiles.intervalMax,
    );
    this.callbacks.onSpawn?.(slot);
    return slot;
  }

  /** 会合区是否安全：范围内同车道没有固定障碍，且不落在换维切点禁区 */
  private isZoneSafe(
    kind: ProjectileKind,
    lane: number,
    meetZ: number,
    context: ProjectileSpawnContext,
  ): boolean {
    const { before, after } = CONFIG.projectiles.clearance[kind];
    const zoneStart = meetZ - before;
    const zoneEnd = meetZ + after;
    const radius = CONFIG.player.radius;

    for (const chunk of context.chunks) {
      if (chunk.endZ < zoneStart || chunk.startZ > zoneEnd + 20) continue;
      for (const obstacle of chunk.obstacles) {
        if (!occupiesLane(obstacle, lane, context.mode)) continue;
        const start = obstacle.start - radius;
        const end = obstacleFarEdge(obstacle) + radius;
        if (end > zoneStart && start < zoneEnd) return false;
      }
    }

    const plan = context.upcomingSwitch;
    if (plan !== null) {
      const windowEnd =
        plan.distance + computeSwitchSafetyWindowLength(CONFIG.run.speed, plan.mode);
      if (zoneEnd > plan.distance - CONFIG.projectiles.switchMargin && zoneStart < windowEnd) {
        return false;
      }
    }
    return true;
  }

  /**
   * 3D 车道顺序：三条车道都可能出导弹，权重上偏向玩家当前车道。
   * 第一条 = `rng` 加权抽签（玩家车道权重 PLAYER_LANE_WEIGHT，其余各 1）；其余两条随机排序作回退。
   */
  private laneOrder(playerLane: number): number[] {
    const all: number[] = [];
    for (let lane = 0; lane < LANE_COUNT; lane += 1) all.push(lane);
    const others = all.filter((lane) => lane !== playerLane);
    // 加权抽签：玩家车道占 PLAYER_LANE_WEIGHT 份，每一条其它车道各占 1 份
    const pick = this.rng() * (PLAYER_LANE_WEIGHT + others.length);
    const firstLane = pick < PLAYER_LANE_WEIGHT ? playerLane : this.shuffled(others)[0] ?? playerLane;
    const rest = this.shuffled(all.filter((lane) => lane !== firstLane));
    return [firstLane, ...rest];
  }

  private shuffled<T>(items: readonly T[]): T[] {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i -= 1) {
      const j = Math.floor(this.rng() * (i + 1));
      const a = result[i];
      const b = result[j];
      if (a === undefined || b === undefined) continue;
      result[i] = b;
      result[j] = a;
    }
    return result;
  }
}

/** 2D 下所有车道的障碍都投影到中道；3D 下看它是否占用导弹所在车道（全宽障碍占所有车道） */
function occupiesLane(obstacle: ObstacleRuntime, lane: number, mode: DimensionMode): boolean {
  if (mode === '2d') return true;
  const lanes = obstacleLanes(obstacle.def);
  return lanes.includes(null) || lanes.includes(lane);
}

function idleProjectile(): Projectile {
  return {
    id: PROJECTILE_ID_BASE,
    kind: 'missile_run',
    lane: CENTER_LANE,
    x: 0,
    z: 0,
    y: 0,
    spawnZ: 0,
    meetZ: 0,
    speed: 0,
    leadTime: 0,
    elapsed: 0,
    warning: {
      laneX: 0,
      meetZ: 0,
      height: 0,
      leadTime: 0,
      elapsed: 0,
    },
    active: false,
  };
}

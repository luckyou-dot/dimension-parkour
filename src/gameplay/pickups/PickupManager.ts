import { CONFIG } from '../../app/config';
import type { DimensionMode } from '../../core/collision/layers';
import {
  capsuleIntersectsAabb,
  createAabb,
  type Aabb,
  type CapsuleBounds,
} from '../../core/collision/shapes';
import { createRng, randomInt, type Rng } from '../../core/rng';
import type { ChunkRuntime } from '../chunks/ChunkRuntime';
import { obstacleLanes, obstaclePassAction } from '../chunks/obstacles/ObstacleRegistry';
import type { CollisionSink, ObstacleRuntime } from '../chunks/obstacles/ObstacleTypes';
import {
  jumpAirtime,
  jumpDistance,
  jumpPadFlightDistance,
  jumpPadLaunchSpeed,
} from '../jumpMetrics';
import { CENTER_LANE, laneCenterAt } from '../LaneSystem';

export type PickupKind = 'coin' | 'star';

export interface Pickup {
  readonly id: number;
  readonly kind: PickupKind;
  /** 相对中心线的车道偏移 */
  readonly x: number;
  /** 中心高度（m） */
  readonly y: number;
  /** 世界 z */
  readonly z: number;
  /** 所属 chunk 的生成序号 */
  readonly chunkIndex: number;
  collected: boolean;
}

export interface PickupCallbacks {
  onCollect?: (pickup: Pickup) => void;
}

/** 每个 chunk 的拾取物 id 步长：id = chunk 序号 × 该值 + chunk 内序号 */
const PICKUP_ID_STRIDE = 256;
/** 拾取物离 chunk 两端至少留多远（m） */
const CHUNK_EDGE_MARGIN = 0.5;
/** 跳越弧线的落点至少越过障碍远端多远 / 起跳点至少在障碍近端前多远（m） */
const ARC_LANDING_MARGIN = 0.6;
const ARC_TAKEOFF_MARGIN = 0.2;
/** 滑铲引导线：障碍前后的金币偏移（m）；间距 1.3m > minSpacing */
const SLIDE_LINE_OFFSETS = [-1.3, 0, 1.3];

/** 拾取判定盒 */
export function pickupBox(pickup: Pickup, x: number): Aabb {
  const { halfWidth, halfHeight } = CONFIG.pickups;
  return createAabb(
    x,
    pickup.z,
    halfWidth * 2,
    halfHeight * 2,
    halfWidth * 2,
    pickup.y - halfHeight,
  );
}

/** 起跳后 t 秒的脚底高度（m）：竖直上抛 */
function launchHeight(speed: number, t: number): number {
  return CONFIG.world.groundY + speed * t - 0.5 * CONFIG.jump.gravity * t * t;
}

/** 收集 chunk 里所有障碍当前的碰撞盒（含致命盒），用来剔除落在障碍内部的拾取物 */
class BoxCollector implements CollisionSink {
  readonly boxes: Aabb[] = [];
  push(_layer: string, box: Aabb): void {
    this.boxes.push(box);
  }
  pushLethal(box: Aabb): void {
    this.boxes.push(box);
  }
}

function boxesOverlap(a: Aabb, b: Aabb): boolean {
  return (
    a.minX < b.maxX &&
    a.maxX > b.minX &&
    a.minY < b.maxY &&
    a.maxY > b.minY &&
    a.minZ < b.maxZ &&
    a.maxZ > b.minZ
  );
}

/** 障碍在该 chunk 里占用的车道：2D 下全部投影到中道；3D 下全宽障碍占所有车道 */
function occupiedLanes(obstacle: ObstacleRuntime, is2d: boolean): readonly (number | null)[] {
  return is2d ? [CENTER_LANE] : obstacleLanes(obstacle.def);
}

function occupies(obstacle: ObstacleRuntime, lane: number, is2d: boolean): boolean {
  const lanes = occupiedLanes(obstacle, is2d);
  return lanes.includes(null) || lanes.includes(lane);
}

/** 地面直线不能穿过弹跳板的飞行区（玩家会被弹到 4m 高），所以它的占位算到落地点 */
function groundBlockedUntil(obstacle: ObstacleRuntime): number {
  if (obstacle.kind === 'jump_pad') {
    return obstacle.end + CONFIG.player.radius + jumpPadFlightDistance();
  }
  return obstacle.end;
}

/** 拾取物候选（尚未编号） */
type Candidate = Omit<Pickup, 'id'>;

/** 一组一起取舍的拾取物：一条弧线 / 引导线 / 直线 */
interface PickupGroup {
  readonly pickups: readonly Candidate[];
  /** 取舍优先级：0 = 全宽障碍的引导（所有车道都得处理），1 = 占道障碍的引导，2 = 地面直线 */
  readonly priority: number;
}

/**
 * 拾取物在 x 处能被哪些车道够到（拾取盒半宽 + 玩家半径）；落在两条车道之间时归到最近的车道。
 */
function lanesReachedBy(x: number): number[] {
  const reach = CONFIG.pickups.halfWidth + CONFIG.player.radius;
  const centers = CONFIG.world.laneCenters;
  const lanes: number[] = [];
  for (let lane = 0; lane < centers.length; lane += 1) {
    if (Math.abs((centers[lane] ?? 0) - x) <= reach) lanes.push(lane);
  }
  if (lanes.length > 0) return lanes;

  let nearest = 0;
  let best = Infinity;
  for (let lane = 0; lane < centers.length; lane += 1) {
    const distance = Math.abs((centers[lane] ?? 0) - x);
    if (distance < best - 1e-9) {
      best = distance;
      nearest = lane;
    }
  }
  return [nearest];
}

/**
 * 为一个 chunk 程序化生成拾取物（按 chunk 序号播种，可复现）：
 * - **弧线**：跳越类障碍上方沿首跳抛物线排 5 枚金币（断崖 / 崩塌平台 / 弹跳板的最高点换成星星）；
 * - **滑铲引导线**：低梁 / 激光门 / 上带相位墙 / 悬空移动块下方贴地排 3 枚（只有滑铲姿态自然吃到）；
 * - **变道引导线**：高柱前从被挡住的车道斜向相邻车道；
 * - **直线**：某条车道最长的无障碍空地中央排一列。
 *
 * 2D chunk 的拾取物一律在中道（与障碍的 2D 投影一致）。最后剔除落在障碍碰撞盒内部、
 * 彼此过近或超出 chunk 范围的拾取物。
 *
 * **3D 下不会出现三车道同时有金币**（用户 2026-12-14 要求）：同一位置（前后 `laneWindow` 米内）
 * 最多 `maxSimultaneousLanes` 条车道有拾取物；一条弧线 / 引导线 / 直线里只要有一枚会撞上就整组不要，
 * 按「全宽障碍的引导 → 占道障碍的引导 → 地面直线」的优先级取舍。
 */
export function generatePickups(chunk: ChunkRuntime): Pickup[] {
  const { lineHeight, slideLineHeight, lineSpacing, lineCount, minSpacing, lineMargin } =
    CONFIG.pickups;
  const is2d = chunk.definition.dimension === '2d';
  const rng: Rng = createRng(0x9e3779b9 ^ (chunk.index * 7919 + 17));
  const obstacles = [...chunk.obstacles].sort((a, b) => a.z - b.z);
  const groups: PickupGroup[] = [];

  const make = (kind: PickupKind, x: number, y: number, z: number): Candidate => ({
    kind,
    x,
    y,
    z,
    chunkIndex: chunk.index,
    collected: false,
  });
  /** 障碍的引导线放在哪条车道：占道障碍放在它自己的车道，全宽障碍 3D 随机、2D 中道 */
  const laneOf = (obstacle: ObstacleRuntime): number => {
    if (is2d) return CENTER_LANE;
    return obstacle.lane ?? randomInt(rng, 0, CONFIG.world.laneCenters.length - 1);
  };

  for (const obstacle of obstacles) {
    const action = obstaclePassAction(obstacle.def);
    const lane = laneOf(obstacle);
    const laneX = laneCenterAt(lane);
    const radius = CONFIG.player.radius;
    const fullWidth = obstacle.lane === null;
    const group: Candidate[] = [];
    const add = (kind: PickupKind, x: number, y: number, z: number): void => {
      group.push(make(kind, x, y, z));
    };

    if (action === 'pad') {
      // 弹跳板：沿弹射抛物线（4m 高、约 11.4m）排金币，最高点放星星
      const speed = jumpPadLaunchSpeed();
      const airtime = jumpAirtime(speed);
      const takeoff = obstacle.start - radius;
      for (const fraction of CONFIG.pickups.padArcFractions) {
        const t = fraction * airtime;
        add('coin', laneX, launchHeight(speed, t), takeoff + CONFIG.run.speed * t);
      }
      const apex = airtime / 2;
      add('star', laneX, launchHeight(speed, apex), takeoff + CONFIG.run.speed * apex);
    } else if (obstacle.kind === 'pillar' && obstacle.def.variant === 'tall') {
      // 高柱跳不过：柱前从被挡车道斜向相邻车道
      const target = lane === CENTER_LANE ? (rng() < 0.5 ? 0 : 2) : CENTER_LANE;
      const fromX = laneX;
      const toX = laneCenterAt(target);
      const count = CONFIG.pickups.guideCount;
      const start = obstacle.start - CONFIG.pickups.guideLead;
      const end = obstacle.start - 1.5;
      for (let i = 0; i < count; i += 1) {
        const f = count > 1 ? i / (count - 1) : 0;
        const eased = f * f * (3 - 2 * f);
        add('coin', fromX + (toX - fromX) * eased, lineHeight, start + (end - start) * f);
      }
    } else if (action === 'jump') {
      // 跳越弧线：最高点对准障碍中心；过长的障碍（断崖 / 崩塌平台）保证落点越过远端
      const speed = CONFIG.jump.firstJumpSpeed;
      const airtime = jumpAirtime(speed);
      const distance = jumpDistance(speed);
      const earliest = obstacle.end + radius + ARC_LANDING_MARGIN - distance;
      const latest = obstacle.start - radius - ARC_TAKEOFF_MARGIN;
      const takeoff = Math.min(
        Math.max(obstacle.z - distance / 2, earliest),
        Math.max(earliest, latest),
      );
      for (const fraction of CONFIG.pickups.arcFractions) {
        const t = fraction * airtime;
        const apex = Math.abs(fraction - 0.5) < 1e-9;
        add(
          apex && fullWidth ? 'star' : 'coin',
          laneX,
          launchHeight(speed, t),
          takeoff + CONFIG.run.speed * t,
        );
      }
    } else if (obstacle.kind !== 'saw') {
      // 滑铲类：摆锤锯要等时机，不放引导；其余在障碍下方贴地排 3 枚
      for (const offset of SLIDE_LINE_OFFSETS) {
        add('coin', laneX, slideLineHeight, obstacle.z + offset);
      }
    }

    if (group.length > 0) groups.push({ pickups: group, priority: fullWidth ? 0 : 1 });
  }

  // 直线：某条车道最长的无障碍空地中央
  const lineLane = is2d ? CENTER_LANE : randomInt(rng, 0, CONFIG.world.laneCenters.length - 1);
  const lineX = laneCenterAt(lineLane);
  const blocked = obstacles
    .filter((obstacle) => occupies(obstacle, lineLane, is2d))
    .map((obstacle) => ({ start: obstacle.start, end: groundBlockedUntil(obstacle) }))
    .sort((a, b) => a.start - b.start);
  const span = (lineCount - 1) * lineSpacing;
  let bestStart = 0;
  let bestEnd = -1;
  let cursor = chunk.startZ + CHUNK_EDGE_MARGIN;
  for (const obstacle of blocked) {
    const freeEnd = obstacle.start - lineMargin;
    if (freeEnd - cursor > bestEnd - bestStart) {
      bestStart = cursor;
      bestEnd = freeEnd;
    }
    cursor = Math.max(cursor, obstacle.end + lineMargin);
  }
  if (chunk.endZ - CHUNK_EDGE_MARGIN - cursor > bestEnd - bestStart) {
    bestStart = cursor;
    bestEnd = chunk.endZ - CHUNK_EDGE_MARGIN;
  }
  if (bestEnd - bestStart >= span) {
    const center = (bestStart + bestEnd) / 2;
    const line: Candidate[] = [];
    for (let i = 0; i < lineCount; i += 1) {
      line.push(make('coin', lineX, lineHeight, center - span / 2 + i * lineSpacing));
    }
    groups.push({ pickups: line, priority: 2 });
  }

  // 逐组取舍：① 超出 chunk、落在障碍碰撞盒内、与已保留的过近 → 逐枚剔除；
  // ② 会让同一位置出现三车道同时有拾取物 → 整组不要
  const collector = new BoxCollector();
  const mode: DimensionMode = is2d ? '2d' : '3d';
  for (const obstacle of obstacles) obstacle.collect(collector, mode);
  const { maxSimultaneousLanes, laneWindow } = CONFIG.pickups;
  const kept: Candidate[] = [];
  for (const group of groups.sort((a, b) => a.priority - b.priority)) {
    const accepted: Candidate[] = [];
    let crowded = false;
    for (const candidate of group.pickups) {
      if (
        candidate.z < chunk.startZ + CHUNK_EDGE_MARGIN ||
        candidate.z > chunk.endZ - CHUNK_EDGE_MARGIN
      ) {
        continue;
      }
      const box = createAabb(
        candidate.x,
        candidate.z,
        CONFIG.pickups.halfWidth * 2,
        CONFIG.pickups.halfHeight * 2,
        CONFIG.pickups.halfWidth * 2,
        candidate.y - CONFIG.pickups.halfHeight,
      );
      if (collector.boxes.some((obstacleBox) => boxesOverlap(box, obstacleBox))) continue;
      const tooClose = [...kept, ...accepted].some(
        (other) =>
          Math.hypot(other.x - candidate.x, other.y - candidate.y, other.z - candidate.z) <
          minSpacing - 1e-6,
      );
      if (tooClose) continue;

      const lanes = new Set(lanesReachedBy(candidate.x));
      for (const other of [...kept, ...accepted]) {
        if (Math.abs(other.z - candidate.z) > laneWindow) continue;
        for (const lane of lanesReachedBy(other.x)) lanes.add(lane);
      }
      if (lanes.size > maxSimultaneousLanes) {
        crowded = true;
        break;
      }
      accepted.push(candidate);
    }
    if (!crowded) kept.push(...accepted);
  }

  return kept.map((pickup, i) => ({ ...pickup, id: chunk.index * PICKUP_ID_STRIDE + i }));
}

/**
 * 拾取物管理：chunk 出现时生成、回收时丢弃；每步用玩家胶囊做收集判定（只判一次）。
 * 2D 模式下 x 投影到中道，与障碍的 2D 投影一致。
 */
export class PickupManager {
  private readonly byChunk = new Map<number, readonly Pickup[]>();
  private list: readonly Pickup[] = [];
  /** 上次同步时的 chunk 集合版本（App 每个逻辑步都会调 sync；版本未变则直接跳过，避免逐帧分配） */
  private syncedRevision: number | null = null;

  constructor(private readonly callbacks: PickupCallbacks = {}) {}

  /** 当前激活 chunk 的全部拾取物（含已收集的；表现层据此绘制） */
  get pickups(): readonly Pickup[] {
    return this.list;
  }

  /**
   * chunk 集合变化时调用：为新 chunk 生成拾取物，丢弃已回收 chunk 的。
   * 传入 `revision`（ChunkSpawner.revision）后，版本未变直接返回。
   */
  sync(chunks: readonly ChunkRuntime[], revision?: number): void {
    if (revision !== undefined) {
      if (revision === this.syncedRevision) return;
      this.syncedRevision = revision;
    }
    const alive = new Set<number>();
    for (const chunk of chunks) {
      alive.add(chunk.index);
      if (!this.byChunk.has(chunk.index)) this.byChunk.set(chunk.index, generatePickups(chunk));
    }
    for (const index of [...this.byChunk.keys()]) {
      if (!alive.has(index)) this.byChunk.delete(index);
    }
    this.list = chunks.flatMap((chunk) => this.byChunk.get(chunk.index) ?? []);
  }

  /** 收集判定：玩家胶囊与拾取盒相交即收集 */
  update(capsule: CapsuleBounds, mode: DimensionMode): void {
    const reach = CONFIG.player.radius + CONFIG.pickups.halfWidth;
    for (const pickup of this.list) {
      if (pickup.collected) continue;
      if (Math.abs(pickup.z - capsule.z) > reach) continue;
      const x = mode === '2d' ? 0 : pickup.x;
      if (!capsuleIntersectsAabb(capsule, pickupBox(pickup, x))) continue;
      pickup.collected = true;
      this.callbacks.onCollect?.(pickup);
    }
  }

  reset(): void {
    this.byChunk.clear();
    this.list = [];
    this.syncedRevision = null;
  }
}

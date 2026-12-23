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

export type PickupKind = 'coin' | 'star' | 'gem' | 'shield' | 'magnet';
/** 稀有道具（宝石 / 护盾 / 磁铁）：独立出现，且相邻两个不会同种 / 过近 */
export type SpecialPickupKind = 'gem' | 'shield' | 'magnet';

export function isSpecialPickupKind(kind: PickupKind): kind is SpecialPickupKind {
  return kind === 'gem' || kind === 'shield' || kind === 'magnet';
}

export interface Pickup {
  readonly id: number;
  readonly kind: PickupKind;
  /** 相对中心线的车道偏移（磁铁吸附时会移动，故非只读） */
  x: number;
  /** 中心高度（m） */
  y: number;
  /** 世界 z */
  z: number;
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
export function generatePickups(
  chunk: ChunkRuntime,
  options: {
    readonly forceSpecial?: boolean;
    readonly seed?: number;
    /** 禁止出现的稀有道具种类（避免与上一个稀有道具相同） */
    readonly avoidSpecialKind?: SpecialPickupKind | null;
    /** 本 chunk 是否允许出现稀有道具（false = 与上一个道具距离不足，直接不放） */
    readonly allowSpecial?: boolean;
  } = {},
): Pickup[] {
  const { lineHeight, slideLineHeight, lineSpacing, lineCount, minSpacing, lineMargin } =
    CONFIG.pickups;
  const is2d = chunk.definition.dimension === '2d';
  // 每局种子混入 chunk 序号：同一局内可复现，不同开局布局不同（默认 seed=0 保持单测的旧序列）
  const runSeed = options.seed ?? 0;
  const rng: Rng = createRng(
    (0x9e3779b9 ^ (chunk.index * 7919 + 17) ^ Math.imul(runSeed, 0x9e3779b1)) >>> 0,
  );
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

    if (obstacle.kind === 'high_platform') {
      // 高台：沿台面排一列金币（站在台上才吃得到），引导玩家跳上去小跑一段
      const top = CONFIG.obstacle.highPlatform.topY;
      const count = Math.max(3, Math.floor((obstacle.depth - 2.4) / lineSpacing) + 1);
      const span = (count - 1) * lineSpacing;
      for (let i = 0; i < count; i += 1) {
        add('coin', laneX, top + lineHeight, obstacle.z - span / 2 + i * lineSpacing);
      }
    } else if (action === 'pad') {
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

  // 稀有道具（第二十五批）：独立出现，不与金币 / 星星混在一起。
  // 第二十九批修复：3D 若三条车道都有金币也常常找不到「空车道」导致 3D 几乎见不到道具；
  // 改为选一条车道作为专属道具车道——清空该车道本 chunk 的其它拾取物，再把道具单独放在这条车道上。
  // 第三十三批：allowSpecial=false（与上一个道具太近）时完全不放；避免连续两个稀有道具同种。
  const specialKind =
    options.allowSpecial === false
      ? null
      : rollSpecialPickup(rng, options.forceSpecial === true, options.avoidSpecialKind ?? null);
  if (specialKind !== null) {
    const placed = placeSpecialPickup({
      chunk,
      is2d,
      obstacles,
      collectorBoxes: collector.boxes,
      kept,
      kind: specialKind,
      make,
    });
    if (placed !== null) {
      if (!is2d) {
        const laneX = laneCenterAt(placed.lane);
        for (let i = kept.length - 1; i >= 0; i -= 1) {
          const existing = kept[i];
          if (existing !== undefined && Math.abs(existing.x - laneX) < 1) kept.splice(i, 1);
        }
      }
      kept.push(placed.pickup);
    }
  }

  return kept.map((pickup, i) => ({ ...pickup, id: chunk.index * PICKUP_ID_STRIDE + i }));
}

/** 稀有道具寻找独立位置所需的输入 */
interface SpecialPlacementInput {
  readonly chunk: ChunkRuntime;
  readonly is2d: boolean;
  readonly obstacles: readonly ObstacleRuntime[];
  readonly collectorBoxes: readonly Aabb[];
  readonly kept: readonly Candidate[];
  readonly kind: PickupKind;
  readonly make: (kind: PickupKind, x: number, y: number, z: number) => Candidate;
}

interface SpecialPlacement {
  readonly pickup: Candidate;
  readonly lane: number;
}

/**
 * 为稀有道具寻找一个「单独出现」的位置：
 * - 3D：选一条专属车道（优先拾取物最少 / 空车道；避开有高台的车道以免清掉台面金币），
 *   该车道上的其它拾取物稍后会被清空，道具独占整条车道；2D：只有中道，放在距其它拾取物 ≥ `specialIsolation` 的位置；
 * - 位置必须在 chunk 范围内、不撞障碍碰撞盒、不落在该车道的障碍占位 / 断崖 / 崩塌平台 / 高台上方；
 * - 与其它车道拾取物保持 `specialOtherLaneGap` 的 z 间距，并满足 3D 同一位置最多 `maxSimultaneousLanes` 条车道有拾取物；
 * - 在选定车道的所有合法位置中选「与最近拾取物距离最大」的一个。
 */
function placeSpecialPickup(input: SpecialPlacementInput): SpecialPlacement | null {
  const { chunk, is2d, obstacles, collectorBoxes, kept, kind, make } = input;
  const { specialHeight, specialIsolation, specialOtherLaneGap, maxSimultaneousLanes, laneWindow } =
    CONFIG.pickups;
  const laneCount = CONFIG.world.laneCenters.length;
  const lanes: number[] = is2d ? [CENTER_LANE] : [];
  if (!is2d) {
    for (let lane = 0; lane < laneCount; lane += 1) lanes.push(lane);
    // 避开高台所在车道（该车道有台面金币奖励，不清空它）
    const platformLanes = new Set<number>();
    for (const obstacle of obstacles) {
      if (obstacle.kind !== 'high_platform') continue;
      for (let lane = 0; lane < laneCount; lane += 1) {
        if (occupies(obstacle, lane, false)) platformLanes.add(lane);
      }
    }
    const withoutPlatform = lanes.filter((lane) => !platformLanes.has(lane));
    if (withoutPlatform.length > 0) {
      lanes.length = 0;
      lanes.push(...withoutPlatform);
    }
    // 优先选空车道 / 拾取物最少的车道（尽量少清掉原有金币）；并列时偏好中道，玩家更容易看到并吃到
    const centerLane = Math.floor(laneCount / 2);
    const laneLoad = (lane: number): number => {
      const x = laneCenterAt(lane);
      return kept.filter((pickup) => Math.abs(pickup.x - x) < 1).length;
    };
    lanes.sort((a, b) => {
      const diff = laneLoad(a) - laneLoad(b);
      if (diff !== 0) return diff;
      if (a === centerLane && b !== centerLane) return -1;
      if (b === centerLane && a !== centerLane) return 1;
      return a - b;
    });
  }

  const minZ = chunk.startZ + CHUNK_EDGE_MARGIN + 0.5;
  const maxZ = chunk.endZ - CHUNK_EDGE_MARGIN - 0.5;
  for (const lane of lanes) {
    const x = laneCenterAt(lane);
    // 3D 专属车道上的其它拾取物会被清空；2D 单中道全部保留并做同车道间隔约束
    const others = is2d ? kept : kept.filter((pickup) => Math.abs(pickup.x - x) >= 1);
    let best: Candidate | null = null;
    let bestScore = -Infinity;
    for (let z = minZ; z <= maxZ + 1e-9; z += 0.5) {
      const candidate = make(kind, x, specialHeight, z);
      const box = pickupCollisionBox(candidate);
      if (collectorBoxes.some((obstacleBox) => boxesOverlap(box, obstacleBox))) continue;

      // 同车道障碍占位（含断崖 / 崩塌平台 / 高台 / 弹跳板飞行区）附近不放
      let blocked = false;
      for (const obstacle of obstacles) {
        if (!occupies(obstacle, lane, is2d)) continue;
        const near = obstacle.start - 0.8;
        const far = groundBlockedUntil(obstacle) + 0.8;
        if (z > near && z < far) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      // 与已有拾取物保持独立间距
      let ok = true;
      let nearest = Infinity;
      for (const other of others) {
        const dz = Math.abs(other.z - z);
        if (is2d) {
          if (dz < specialIsolation - 1e-6) {
            ok = false;
            break;
          }
        } else if (dz < specialOtherLaneGap - 1e-6) {
          ok = false;
          break;
        }
        nearest = Math.min(nearest, Math.hypot(other.x - x, other.y - specialHeight, dz));
      }
      if (!ok) continue;

      // 3D 三车道限制：同一位置（laneWindow 内）最多 maxSimultaneousLanes 条车道有拾取物
      if (!is2d) {
        const lanesNear = new Set<number>(lanesReachedBy(x));
        for (const other of others) {
          if (Math.abs(other.z - z) > laneWindow) continue;
          for (const otherLane of lanesReachedBy(other.x)) lanesNear.add(otherLane);
        }
        if (lanesNear.size > maxSimultaneousLanes) continue;
      }

      if (nearest > bestScore) {
        bestScore = nearest;
        best = candidate;
      }
    }
    if (best !== null) return { pickup: best, lane };
  }
  return null;
}

/** 拾取物碰撞盒（与收集 / 过滤口径一致） */
function pickupCollisionBox(pickup: Candidate): Aabb {
  const { halfWidth, halfHeight } = CONFIG.pickups;
  return createAabb(
    pickup.x,
    pickup.z,
    halfWidth * 2,
    halfHeight * 2,
    halfWidth * 2,
    pickup.y - halfHeight,
  );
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
  /** 磁铁剩余时间（s）；> 0 时吸附半径内的拾取物飞向玩家 */
  private magnetRemainingTime = 0;
  /** 本局是否已经在 3D chunk 放出过稀有道具（保证首个 3D segment 就能见到道具） */
  private first3dSpecialDone = false;
  /** 连续多少个 3D chunk 没有出稀有道具（达到阈值强制投放，避免长时间看不到 3D 道具） */
  private chunks3dWithoutSpecial = 0;
  /** 上一个稀有道具的种类与位置（第三十三批：相邻道具不同种、且至少间隔 specialMinGap） */
  private lastSpecialKind: SpecialPickupKind | null = null;
  private lastSpecialZ = -Infinity;
  /** 本局随机种子：混入拾取物生成，避免每局道具 / 稀有道具种类与位置都一模一样 */
  private runSeed = 0;

  constructor(private readonly callbacks: PickupCallbacks = {}) {}

  /** 当前激活 chunk 的全部拾取物（含已收集的；表现层据此绘制） */
  get pickups(): readonly Pickup[] {
    return this.list;
  }

  /** 磁铁剩余时间（s）；0 表示未激活 */
  get magnetRemaining(): number {
    return this.magnetRemainingTime;
  }

  get isMagnetActive(): boolean {
    return this.magnetRemainingTime > 0;
  }

  /** 拾取磁铁：刷新持续时间（重复拾取取较长剩余） */
  activateMagnet(duration: number = CONFIG.powerUps.magnetDuration): void {
    this.magnetRemainingTime = Math.max(this.magnetRemainingTime, duration);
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
      if (this.byChunk.has(chunk.index)) continue;
      const is3d = chunk.definition.dimension === '3d';
      // 第三十三批：相邻两个稀有道具至少间隔 specialMinGap（按 chunk 起点保守估算），且不会同种
      const gapBlocked = chunk.startZ - this.lastSpecialZ < CONFIG.pickups.specialMinGap;
      // 第二十九批：3D 道具保底——第一个 3D chunk 必出；之后连续 3 个 3D chunk 没出则下一个强制出
      const forceSpecial =
        is3d && !gapBlocked && (!this.first3dSpecialDone || this.chunks3dWithoutSpecial >= 3);
      const generated = generatePickups(chunk, {
        forceSpecial,
        seed: this.runSeed,
        allowSpecial: !gapBlocked,
        avoidSpecialKind: this.lastSpecialKind,
      });
      this.byChunk.set(chunk.index, generated);
      const special = generated.find((pickup) => isSpecialPickupKind(pickup.kind));
      if (special !== undefined) {
        this.lastSpecialKind = special.kind as SpecialPickupKind;
        this.lastSpecialZ = special.z;
      }
      if (is3d) {
        if (special !== undefined) {
          this.first3dSpecialDone = true;
          this.chunks3dWithoutSpecial = 0;
        } else if (this.first3dSpecialDone) {
          this.chunks3dWithoutSpecial += 1;
        }
      }
    }
    for (const index of [...this.byChunk.keys()]) {
      if (!alive.has(index)) this.byChunk.delete(index);
    }
    this.list = chunks.flatMap((chunk) => this.byChunk.get(chunk.index) ?? []);
  }

  /**
   * 收集判定：玩家胶囊与拾取盒相交即收集。
   * 传入 `dt`（s）时同时推进磁铁倒计时并按半径吸附附近的拾取物；
   * 旧调用方不传 `dt` 时只做基础收集，行为与之前一致。
   */
  update(capsule: CapsuleBounds, mode: DimensionMode, dt = 0): void {
    const step = Math.max(dt, 0);
    if (step > 0) {
      this.magnetRemainingTime = Math.max(0, this.magnetRemainingTime - step);
      if (this.magnetRemainingTime > 0) this.attract(capsule, mode, step);
    }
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

  /** 磁铁吸附：半径内的未收集拾取物以固定速度飞向玩家胶囊中心（2D 投影到中道） */
  private attract(capsule: CapsuleBounds, mode: DimensionMode, dt: number): void {
    const { magnetRadius, magnetPullSpeed } = CONFIG.powerUps;
    const targetX = mode === '2d' ? 0 : capsule.x;
    const targetY = (capsule.bottomY + capsule.topY) / 2;
    const targetZ = capsule.z;
    for (const pickup of this.list) {
      if (pickup.collected) continue;
      // 第二十五批：磁铁只吸金币与星星，宝石 / 护盾 / 磁铁等道具不会被吸走
      if (pickup.kind !== 'coin' && pickup.kind !== 'star') continue;
      const dx = pickup.x - targetX;
      const dy = pickup.y - targetY;
      const dz = pickup.z - targetZ;
      const distance = Math.hypot(dx, dy, dz);
      if (distance > magnetRadius || distance <= 1e-6) continue;
      const move = Math.min(distance, magnetPullSpeed * dt);
      pickup.x -= (dx / distance) * move;
      pickup.y -= (dy / distance) * move;
      pickup.z -= (dz / distance) * move;
    }
  }

  reset(seed = 0): void {
    this.runSeed = seed;
    this.byChunk.clear();
    this.list = [];
    this.syncedRevision = null;
    this.magnetRemainingTime = 0;
    this.first3dSpecialDone = false;
    this.chunks3dWithoutSpecial = 0;
    this.lastSpecialKind = null;
    this.lastSpecialZ = -Infinity;
  }
}

/**
 * 稀有道具抽取：force 为 true 时跳过概率判定（保底）；否则先按 specialChance 掷一次。
 * avoid 指定一个本次不出的种类（与上一个稀有道具相同），在其余种类里按权重重新归一化抽取。
 */
function rollSpecialPickup(
  rng: Rng,
  force = false,
  avoid: SpecialPickupKind | null = null,
): PickupKind | null {
  const { specialChance, specialWeights } = CONFIG.pickups;
  if (!force && rng() >= specialChance) return null;
  const kinds: readonly SpecialPickupKind[] = ['gem', 'shield', 'magnet'];
  const available = kinds.filter((kind) => kind !== avoid);
  const total = available.reduce((sum, kind) => sum + specialWeights[kind], 0);
  if (total <= 0) return null;
  let roll = rng() * total;
  for (const kind of available) {
    roll -= specialWeights[kind];
    if (roll < 0) return kind;
  }
  return available[available.length - 1] ?? null;
}

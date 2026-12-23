import { CONFIG } from '../../app/config';
import {
  COLLISION_MATRIX,
  isLayerActiveInDimension,
  type CollisionLayerName,
  type DimensionMode,
} from '../../core/collision/layers';
import {
  capsuleIntersectsAabb,
  capsuleSweepIntersectsAabb,
  circleIntersectsRectXZ,
  type Aabb,
  type CapsuleBounds,
} from '../../core/collision/shapes';
import { easeInOutCubic } from '../../core/easing';
import { lerp } from '../../core/math';
import { LANE_COUNT, LaneSystem, laneCenterAt } from '../LaneSystem';
import { jumpPadLaunchSpeed } from '../jumpMetrics';
import { PlayerController, type PlayerDeathReason } from '../PlayerController';
import { RunManager } from '../RunManager';
import type { ChunkDefinition } from './ChunkTypes';
import { createChunkRuntime } from './ChunkRuntime';
import { ChunkWorld } from './ChunkWorld';
import { projectBox2d } from './obstacleGeometry';
import { CrumbleObstacle } from './obstacles/Crumble';
import { PLATFORM_FEET_TOLERANCE } from './obstacles/HighPlatform';
import type { CollisionSink, ObstacleRuntime, PlayerProbe } from './obstacles/ObstacleTypes';

/**
 * chunk 的无头求解：在一组「进入状态 × 周期相位」下，搜索一条**无伤**通过 chunk 的动作序列。
 *
 * - 障碍的碰撞盒与动态行为直接复用运行时实例（`createChunkRuntime` + `ObstacleRuntime.collect`），
 *   求解器只重写玩家的运动学（与 `PlayerController` 同一套积分与判定顺序）；
 * - 求解出的动作序列可以用 `replayPlan` 交给真实的 `PlayerController` 回放，作为第二重验证；
 * - 规则层校验（`ChunkValidator`）保证参数与反应净距，求解器保证「没有必死组合」。
 */

const DT = CONFIG.loop.fixedDt;
const SPEED = CONFIG.run.speed;
const RADIUS = CONFIG.player.radius;
const EPSILON = 1e-6;
/** 走出高台边缘 / 地面塌陷的高度差容差（m，与 PlayerController 一致） */
const STEP_DOWN_TOLERANCE = 0.05;

export type SolverAction = 'none' | 'jump' | 'slide' | 'left' | 'right';

/** 进入 chunk 时的玩家状态：上一个 chunk 的最后一个障碍可能让人跳着或滑着越过边界 */
export type SolverEntry =
  | { readonly kind: 'grounded'; readonly lane: number }
  | { readonly kind: 'airborne'; readonly lane: number; readonly sinceJump: number }
  | { readonly kind: 'sliding'; readonly lane: number; readonly elapsed: number }
  /**
   * P8：从真实运行状态（任意 chunk 内偏移 z）直接求解（自动驾驶 / 换维过渡结束后重规划）。
   * z 是相对 chunk 起点的局部坐标；x / y / vy / 跳跃次数 / 滑铲计时 / 变道插值均取自真实控制器。
   */
  | {
      readonly kind: 'live';
      readonly lane: number;
      readonly x: number;
      readonly z: number;
      readonly y: number;
      readonly vy: number;
      readonly grounded: boolean;
      readonly jumpsUsed: number;
      readonly sliding: boolean;
      readonly slideElapsed: number;
      readonly laneElapsed: number;
      readonly laneFromX: number;
      readonly laneToX: number;
      readonly coyote?: number;
    };

/** P8 自动驾驶：把「未来某处会合的一枚导弹」作为约束纳入 chunk 求解（只读，不改变游戏逻辑） */
export interface SolverMissileConstraint {
  /** 会合点在本 chunk 内的局部 z（m） */
  readonly z: number;
  readonly kind: 'missile_slide' | 'missile_run' | 'missile_jump';
  /** 3D 下导弹所在车道（0/1/2）；2D 可省略（全投影到中道） */
  readonly lane?: number;
}

export interface SolveOptions {
  readonly entry: SolverEntry;
  /** 进入 chunk 时的世界时间（s）：决定周期障碍（激光 / 摆锤 / 移动块）的相位 */
  readonly entryTime?: number;
  /** 搜索预算（展开的状态数）；超出即判为未找到 */
  readonly maxExpansions?: number;
  /**
   * P8 自动驾驶用：禁止求解路径「落到地面（y < -0.02m）以下」再靠空中跳救回——
   * 断崖 / 崩塌平台必须提前正常起跳通过，避免把二段跳浪费在坑里、随后躲不开需要跳跃的导弹。
   */
  readonly forbidBelowGround?: boolean;
  /** P8 自动驾驶用：会合窗口（z ± 0.42m）内必须满足对应导弹的竖向 / 车道避让条件 */
  readonly missile?: SolverMissileConstraint;
}

export interface SolveResult {
  readonly solvable: boolean;
  /** 无伤通过的动作序列（按逻辑步；solvable 为 false 时为空） */
  readonly plan: readonly SolverAction[];
  readonly expansions: number;
  /** false = 搜索预算用尽，结论不可靠 */
  readonly exhausted: boolean;
}

interface SolverState {
  step: number;
  z: number;
  x: number;
  lane: number;
  laneFromX: number;
  laneToX: number;
  laneElapsed: number;
  y: number;
  vy: number;
  grounded: boolean;
  jumpsUsed: number;
  coyote: number;
  sliding: boolean;
  slideElapsed: number;
  /** 每个崩塌平台首次被踩时的世界时间（s）；-1 = 还没被踩 */
  crumble: number[];
}

/** 求解器自己的碰撞世界：按固定模式收集盒，并提供地面查询 */
class SolverWorld implements CollisionSink {
  readonly solids: Aabb[] = [];
  readonly hazards: Aabb[] = [];
  readonly lethal: Aabb[] = [];
  readonly triggers: Aabb[] = [];
  /** 高台顶面支撑盒（maxY = 可站立高度） */
  readonly platformTops: Aabb[] = [];

  constructor(
    private readonly mode: DimensionMode,
    private readonly obstacles: readonly ObstacleRuntime[],
  ) {}

  clear(): void {
    this.solids.length = 0;
    this.hazards.length = 0;
    this.lethal.length = 0;
    this.triggers.length = 0;
    this.platformTops.length = 0;
  }

  collect(): void {
    this.clear();
    for (const obstacle of this.obstacles) obstacle.collect(this, this.mode);
  }

  push(layer: CollisionLayerName, box: Aabb, obstacleId: number): void {
    if (!isLayerActiveInDimension(layer, this.mode)) return;
    const rule = COLLISION_MATRIX[layer];
    const placed = this.place(box, obstacleId);
    if (rule.blocking) this.solids.push(placed);
    if (rule.hazard) this.hazards.push(placed);
    if (rule.trigger) this.triggers.push(placed);
  }

  pushLethal(box: Aabb, obstacleId: number): void {
    this.lethal.push(this.place(box, obstacleId));
  }

  pushPlatformTop(box: Aabb, obstacleId: number): void {
    this.platformTops.push(this.place(box, obstacleId));
  }

  /** 与 ChunkWorld.groundHeightAt 同语义：基础地面 + 不高于脚底（+容差）的高台顶面 */
  groundAt(x: number, z: number, feetY?: number): number | null {
    let base: number | null = CONFIG.world.groundY;
    for (const obstacle of this.obstacles) {
      if (z >= obstacle.start && z <= obstacle.end && obstacle.isGroundMissing(z)) {
        base = null;
        break;
      }
    }
    if (feetY === undefined) return base;
    let support = base;
    for (const box of this.platformTops) {
      if (x < box.minX || x > box.maxX || z < box.minZ || z > box.maxZ) continue;
      if (box.maxY > feetY + PLATFORM_FEET_TOLERANCE) continue;
      if (support === null || box.maxY > support) support = box.maxY;
    }
    return support;
  }

  private place(box: Aabb, obstacleId: number): Aabb {
    return { ...(this.mode === '2d' ? projectBox2d(box) : box), obstacleId };
  }
}

function capsuleAt(state: SolverState, z: number, height: number): CapsuleBounds {
  return { x: state.x, z, radius: RADIUS, bottomY: state.y, topY: state.y + height };
}

function headBlocked(state: SolverState, world: SolverWorld): boolean {
  const standing = capsuleAt(state, state.z, CONFIG.player.standHeight);
  return world.solids.some((box) => capsuleIntersectsAabb(standing, box));
}

function findCeilingY(
  state: SolverState,
  currentTop: number,
  nextTop: number,
  world: SolverWorld,
): number | null {
  let ceiling: number | null = null;
  for (const box of world.solids) {
    if (!circleIntersectsRectXZ(state.x, state.z, RADIUS, box)) continue;
    if (box.minY < currentTop - EPSILON) continue;
    if (box.minY > nextTop + EPSILON) continue;
    ceiling = ceiling === null ? box.minY : Math.min(ceiling, box.minY);
  }
  return ceiling;
}

function cloneState(state: SolverState): SolverState {
  return { ...state, crumble: [...state.crumble] };
}

function probeOf(state: SolverState): PlayerProbe {
  return { x: state.x, z: state.z, grounded: state.grounded, bottomY: state.y };
}

/**
 * 推进一步（与 `PlayerController.update` 同一套顺序）：车道 → 地面 / 滑铲 → 跳跃 → 竖直积分
 * → 前进（撞实体即失败）→ 弹跳板 → 致命 / 轻障碍（命中即失败）→ 坠落。
 * 返回 null 表示这一步失败（撞上障碍 / 掉坑）。
 */
function advance(
  previous: SolverState,
  action: SolverAction,
  world: SolverWorld,
  mode: DimensionMode,
): SolverState | null {
  const state = cloneState(previous);
  state.coyote = Math.max(0, state.coyote - DT);

  // 车道：输入在本步开始时生效，插值在玩家更新之前完成（与 App 的顺序一致）
  if (mode === '3d' && (action === 'left' || action === 'right')) {
    const next = state.lane + (action === 'left' ? -1 : 1);
    const duration = CONFIG.lane.changeDuration;
    if (next >= 0 && next < LANE_COUNT && !(next === state.lane && state.laneElapsed >= duration)) {
      state.lane = next;
      state.laneFromX = state.x;
      state.laneToX = laneCenterAt(next);
      state.laneElapsed = 0;
    }
  }
  const changeDuration = CONFIG.lane.changeDuration;
  if (state.laneElapsed < changeDuration) {
    state.laneElapsed = Math.min(state.laneElapsed + DT, changeDuration);
    state.x = lerp(
      state.laneFromX,
      state.laneToX,
      easeInOutCubic(state.laneElapsed / changeDuration),
    );
  }

  const groundY = world.groundAt(state.x, state.z, state.y);
  if (state.grounded && (groundY === null || groundY < state.y - STEP_DOWN_TOLERANCE)) {
    state.grounded = false;
    state.vy = 0;
    state.coyote = CONFIG.jump.coyoteTime;
    state.jumpsUsed = Math.max(state.jumpsUsed, 1);
  }

  // 滑铲：到时间自动站起；头顶有实体时保持低姿态直到通过
  if (!state.grounded || groundY === null) {
    state.sliding = false;
    state.slideElapsed = 0;
  } else if (state.sliding) {
    state.slideElapsed += DT;
    if (state.slideElapsed >= CONFIG.slide.duration && !headBlocked(state, world)) {
      state.sliding = false;
      state.slideElapsed = 0;
    }
  }

  if (action === 'slide' && state.grounded && !state.sliding && groundY !== null) {
    state.sliding = true;
    state.slideElapsed = 0;
  }

  if (action === 'jump') {
    if (state.grounded || state.coyote > 0) {
      if (!(state.sliding && headBlocked(state, world))) {
        state.grounded = false;
        state.sliding = false;
        state.slideElapsed = 0;
        state.vy = CONFIG.jump.firstJumpSpeed;
        state.jumpsUsed = 1;
        state.coyote = 0;
      }
    } else if (state.jumpsUsed < 2) {
      state.vy = CONFIG.jump.doubleJumpSpeed;
      state.jumpsUsed = 2;
      state.sliding = false;
      state.slideElapsed = 0;
    }
  }

  if (state.grounded) {
    state.y = groundY ?? state.y;
    state.vy = 0;
  } else {
    const gravity = CONFIG.jump.gravity;
    const previousBottom = state.y;
    const rising = state.vy > 0;
    const height = state.sliding ? CONFIG.player.slideHeight : CONFIG.player.standHeight;
    let nextBottom = previousBottom + state.vy * DT - 0.5 * gravity * DT * DT;
    state.vy = Math.max(state.vy - gravity * DT, -CONFIG.jump.maxFallSpeed);
    if (rising) {
      const ceiling = findCeilingY(state, previousBottom + height, nextBottom + height, world);
      if (ceiling !== null) {
        nextBottom = Math.max(previousBottom, ceiling - height);
        state.vy = 0;
      }
    } else {
      const landing = world.groundAt(state.x, state.z, previousBottom);
      if (landing !== null && nextBottom <= landing && previousBottom >= landing - EPSILON) {
        nextBottom = landing;
        state.vy = 0;
        state.grounded = true;
        state.jumpsUsed = 0;
        state.coyote = 0;
      }
    }
    state.y = nextBottom;
  }

  const height = state.sliding ? CONFIG.player.slideHeight : CONFIG.player.standHeight;
  const fromX = previous.x;
  const fromZ = previous.z;
  const toZ = state.z + SPEED * DT;
  const capsule = capsuleAt(state, toZ, height);

  for (const box of world.solids) {
    if (capsuleSweepIntersectsAabb(capsule, fromX, fromZ, state.x, toZ, box)) return null;
  }
  state.z = toZ;

  if (state.grounded) {
    for (const box of world.triggers) {
      if (!capsuleIntersectsAabb(capsule, box)) continue;
      state.grounded = false;
      state.sliding = false;
      state.slideElapsed = 0;
      state.vy = jumpPadLaunchSpeed();
      state.jumpsUsed = 1;
      state.coyote = 0;
      break;
    }
  }

  for (const box of world.lethal) {
    if (capsuleSweepIntersectsAabb(capsule, fromX, fromZ, state.x, toZ, box)) return null;
  }
  for (const box of world.hazards) {
    if (capsuleSweepIntersectsAabb(capsule, fromX, fromZ, state.x, toZ, box)) return null;
  }

  if (state.y < -CONFIG.death.fallDepth) return null;

  state.step += 1;
  return state;
}

function entryState(entry: SolverEntry, mode: DimensionMode): SolverState {
  const lane = mode === '2d' ? 1 : entry.lane;
  const x = mode === '2d' ? 0 : laneCenterAt(lane);
  const state: SolverState = {
    step: 0,
    z: 0,
    x,
    lane,
    laneFromX: x,
    laneToX: x,
    laneElapsed: CONFIG.lane.changeDuration,
    y: CONFIG.world.groundY,
    vy: 0,
    grounded: true,
    jumpsUsed: 0,
    coyote: 0,
    sliding: false,
    slideElapsed: 0,
    crumble: [],
  };
  if (entry.kind === 'airborne') {
    const { firstJumpSpeed, gravity } = CONFIG.jump;
    state.grounded = false;
    state.jumpsUsed = 1;
    state.y = firstJumpSpeed * entry.sinceJump - 0.5 * gravity * entry.sinceJump * entry.sinceJump;
    state.vy = firstJumpSpeed - gravity * entry.sinceJump;
  } else if (entry.kind === 'sliding') {
    state.sliding = true;
    state.slideElapsed = entry.elapsed;
  } else if (entry.kind === 'live') {
    const twoD = mode === '2d';
    state.lane = lane;
    state.x = twoD ? 0 : entry.x;
    state.laneFromX = twoD ? 0 : entry.laneFromX;
    state.laneToX = twoD ? 0 : entry.laneToX;
    state.laneElapsed = entry.laneElapsed;
    state.z = entry.z;
    state.y = entry.y;
    state.vy = entry.vy;
    state.grounded = entry.grounded;
    state.jumpsUsed = entry.jumpsUsed;
    state.sliding = entry.sliding;
    state.slideElapsed = entry.slideElapsed;
    state.coyote = entry.coyote ?? 0;
  }
  return state;
}

function stateKey(state: SolverState): string {
  return [
    state.step,
    state.lane,
    state.x.toFixed(3),
    state.laneElapsed.toFixed(4),
    state.y.toFixed(3),
    state.vy.toFixed(3),
    state.grounded ? 1 : 0,
    state.jumpsUsed,
    state.coyote.toFixed(3),
    state.sliding ? 1 : 0,
    state.slideElapsed.toFixed(4),
    state.crumble.join(','),
  ].join('|');
}

const ACTIONS_3D: readonly SolverAction[] = ['none', 'slide', 'jump', 'left', 'right'];
const ACTIONS_2D: readonly SolverAction[] = ['none', 'slide', 'jump'];

function isCrumble(obstacle: ObstacleRuntime): obstacle is CrumbleObstacle {
  return obstacle instanceof CrumbleObstacle;
}

/** 在给定进入状态与周期相位下，搜索一条无伤通过 chunk 的动作序列 */
export function solveChunk(definition: ChunkDefinition, options: SolveOptions): SolveResult {
  const mode: DimensionMode = definition.dimension === '2d' ? '2d' : '3d';
  const runtime = createChunkRuntime(definition, 0, 0, 0);
  const obstacles = runtime.obstacles;
  const crumbles = obstacles.filter(isCrumble);
  const world = new SolverWorld(mode, obstacles);
  const entryTime = options.entryTime ?? 0;
  const maxExpansions = options.maxExpansions ?? 50_000;
  // live 入口可能从 chunk 中段开始（换维过渡结束后），只需求解剩余路段
  const initial = entryState(options.entry, mode);
  const remaining = Math.max(0, definition.length - Math.max(0, initial.z));
  const totalSteps = Math.ceil(remaining / (SPEED * DT) - EPSILON);
  const actions = mode === '2d' ? ACTIONS_2D : ACTIONS_3D;

  initial.crumble = crumbles.map(() => -1);

  const missile = options.missile;
  const missileLaneX =
    missile === undefined || missile.lane === undefined
      ? 0
      : (missile.lane - 1) * CONFIG.world.laneWidth;
  /** 会合窗口（z ± 0.62m）：导弹长 1.6m + 弹体半径 0.22m + 玩家半径 0.35m，相对速度最慢 31 m/s
   *  → 玩家 z 方向的实际碰撞区间约 ±0.49m，再留一步离散余量 */
  const missileSafeAt = (state: SolverState): boolean => {
    if (missile === undefined) return true;
    if (state.z < missile.z - 0.62 || state.z > missile.z + 0.62) return true;
    if (
      mode === '3d' &&
      missile.lane !== undefined &&
      Math.abs(state.x - missileLaneX) > 0.6
    ) {
      return true;
    }
    const height = state.sliding ? CONFIG.player.slideHeight : CONFIG.player.standHeight;
    if (missile.kind === 'missile_slide') return state.y > 0.95;
    if (missile.kind === 'missile_run') return state.y > 1.78 || state.y + height < 1.17;
    return state.y >= 3.05 || state.y + height <= 2.44;
  };

  const visited = new Set<string>();
  const plan: SolverAction[] = new Array<SolverAction>(totalSteps).fill('none');
  let expansions = 0;
  let exhausted = false;

  const search = (state: SolverState): boolean => {
    if (state.step >= totalSteps) return true;
    if (expansions >= maxExpansions) {
      exhausted = true;
      return false;
    }
    const key = stateKey(state);
    if (visited.has(key)) return false;
    visited.add(key);
    expansions += 1;

    // 动态障碍推进到本步的世界时间；崩塌平台先恢复到「上一步更新之后」的状态。
    // P8 修复：每个候选动作尝试前都要重新恢复（子搜索会改写共享的崩塌平台实例；
    // 不恢复会让回溯后的 action 看到未来分支的 fallen/shaking 状态，得出不真实的路线）。
    const time = entryTime + (state.step + 1) * DT;
    const prepareObstacles = (): void => {
      crumbles.forEach((crumble, i) => crumble.restore(state.crumble[i] ?? -1, time - DT));
      for (const obstacle of obstacles) obstacle.step(DT, time, probeOf(state));
      world.collect();
    };

    for (const action of actions) {
      prepareObstacles();
      const next = advance(state, action, world, mode);
      if (next === null) continue;
      if (options.forbidBelowGround === true && next.y < -0.02) continue;
      if (!missileSafeAt(next)) continue;
      crumbles.forEach((crumble, i) => {
        if ((next.crumble[i] ?? -1) < 0 && crumble.phase !== 'idle') next.crumble[i] = time;
      });
      if (search(next)) {
        plan[state.step] = action;
        return true;
      }
      if (exhausted) return false;
    }
    return false;
  };

  const solvable = search(initial);
  return { solvable, plan: solvable ? plan : [], expansions, exhausted };
}

/** 调试：按求解器自己的运动学重放动作序列（检查计划自身是否自洽） */
export function replaySolverPlan(
  definition: ChunkDefinition,
  entry: SolverEntry,
  entryTime: number,
  plan: readonly SolverAction[],
): string[] {
  const mode: DimensionMode = definition.dimension === '2d' ? '2d' : '3d';
  const runtime = createChunkRuntime(definition, 0, 0, 0);
  const obstacles = runtime.obstacles;
  const crumbles = obstacles.filter(isCrumble);
  const world = new SolverWorld(mode, obstacles);
  let state = entryState(entry, mode);
  state.crumble = crumbles.map(() => -1);
  const log: string[] = [];
  for (let i = 0; i < plan.length; i += 1) {
    const time = entryTime + (state.step + 1) * DT;
    crumbles.forEach((crumble, j) =>
      crumble.restore(state.crumble[j] ?? -1, time - DT),
    );
    for (const obstacle of obstacles) obstacle.step(DT, time, probeOf(state));
    world.collect();
    const action = plan[i] ?? 'none';
    const next = advance(state, action, world, mode);
    log.push(
      `i=${i} z=${state.z.toFixed(2)} y=${state.y.toFixed(2)} g=${state.grounded} sl=${state.sliding} act=${action} -> ${next === null ? 'FAIL' : `${next.z.toFixed(2)},${next.y.toFixed(2)}`}`,
    );
    if (next === null) return log;
    crumbles.forEach((crumble, j) => {
      if ((next.crumble[j] ?? -1) < 0 && crumble.phase !== 'idle') next.crumble[j] = time;
    });
    state = next;
  }
  return log;
}

/** 进入状态：落地 / 跳到一半 / 滑到一半（上一个 chunk 的最后一个障碍会让人这样越过边界） */
const AIRBORNE_ENTRY_TIMES = [0.15, 0.3, 0.45, 0.6] as const;
const SLIDING_ENTRY_TIMES = [0.15, 0.3, 0.45] as const;

export interface ChunkVerification {
  readonly ok: boolean;
  readonly failures: readonly string[];
}

/** chunk 里周期障碍的最长周期（s）；没有周期障碍时为 0 */
function maxDynamicPeriod(definition: ChunkDefinition): number {
  let max = 0;
  for (const obstacle of definition.obstacles) {
    const fallback =
      obstacle.type === 'saw'
        ? CONFIG.obstacle.saw.period
        : obstacle.type === 'moving_block'
          ? CONFIG.obstacle.movingBlock.period
          : 0;
    const period = obstacle.period ?? fallback;
    if (period > max) max = period;
  }
  return max;
}

/**
 * 对一个 chunk 做完整验证：所有进入车道 × 进入状态 × 三个周期相位都必须存在无伤路线。
 * 周期障碍（激光 / 摆锤 / 移动块）本身都有与相位无关的解法（滑铲 / 二段跳 / 跳或滑），
 * 这里验证的是它们与前后障碍的组合在各个相位下仍然成立。
 */
export function verifyChunk(
  definition: ChunkDefinition,
  options: { readonly maxExpansions?: number } = {},
): ChunkVerification {
  if (definition.dimension === 'safe') return { ok: true, failures: [] };
  const mode: DimensionMode = definition.dimension;
  const lanes = mode === '2d' ? [1] : [0, 1, 2];
  const entries: SolverEntry[] = [];
  for (const lane of lanes) {
    entries.push({ kind: 'grounded', lane });
    for (const sinceJump of AIRBORNE_ENTRY_TIMES)
      entries.push({ kind: 'airborne', lane, sinceJump });
    for (const elapsed of SLIDING_ENTRY_TIMES) entries.push({ kind: 'sliding', lane, elapsed });
  }
  const period = maxDynamicPeriod(definition);
  const times = period > 0 ? [0, period / 3, (2 * period) / 3] : [0];

  const failures: string[] = [];
  for (const entry of entries) {
    for (const entryTime of times) {
      const result = solveChunk(definition, { entry, entryTime, ...options });
      if (result.solvable) continue;
      const detail =
        entry.kind === 'grounded'
          ? ''
          : entry.kind === 'airborne'
            ? `+${entry.sinceJump}s`
            : entry.kind === 'sliding'
              ? `+${entry.elapsed}s`
              : `@${entry.z.toFixed(2)}m`;
      failures.push(
        `进入=${entry.kind}${detail} 车道=${entry.lane} t0=${entryTime.toFixed(2)}：` +
          (result.exhausted
            ? `搜索预算用尽（${result.expansions} 步）`
            : `无解（搜索 ${result.expansions} 步）`),
      );
    }
  }
  return { ok: failures.length === 0, failures };
}

export interface ReplayResult {
  readonly stumbles: number;
  readonly dead: boolean;
  readonly reason: PlayerDeathReason | null;
  /** 结束时玩家 z（m） */
  readonly z: number;
}

/**
 * 把求解出的动作序列交给真实的 `PlayerController` + `ChunkWorld` 回放（无头）。
 * 求解器的运动学模型与真实控制器是两份实现：回放通过 = 两条路径互相印证。
 */
export function replayPlan(
  definition: ChunkDefinition,
  lane: number,
  plan: readonly SolverAction[],
  entryTime = 0,
): ReplayResult {
  const mode: DimensionMode = definition.dimension === '2d' ? '2d' : '3d';
  const world = new ChunkWorld();
  world.sync([createChunkRuntime(definition, 0, 0, 0)]);
  world.setMode(mode);
  world.reset(entryTime);

  const lanes = new LaneSystem();
  if (mode === '3d') {
    while (lanes.index > lane) lanes.moveLeft();
    while (lanes.index < lane) lanes.moveRight();
    for (let i = 0; i < Math.ceil(CONFIG.lane.changeDuration / DT) + 1; i++) lanes.update(DT);
  }

  const run = new RunManager();
  let stumbles = 0;
  const player = new PlayerController(run, {
    onStumble: () => {
      stumbles += 1;
    },
  });

  for (const action of plan) {
    world.update(DT, {
      x: lanes.x,
      z: player.z,
      grounded: player.isGrounded,
      bottomY: player.y,
    });
    if (action === 'jump') player.requestJump();
    if (action === 'slide') {
      player.requestSlide();
      player.releaseSlide();
    }
    if (action === 'left') lanes.moveLeft();
    if (action === 'right') lanes.moveRight();
    run.advance(DT);
    lanes.update(DT);
    player.update(DT, { laneX: lanes.x, laneChanging: lanes.isChanging, world });
    if (player.isDead) break;
  }

  return { stumbles, dead: player.isDead, reason: player.deadReason, z: player.z };
}

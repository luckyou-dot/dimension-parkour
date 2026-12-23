import { CONFIG } from './config';
import type { DimensionMode } from '../core/collision/layers';
import type { DimensionPhase } from '../gameplay/DimensionManager';
import type { LaneSystem } from '../gameplay/LaneSystem';
import type { PlayerController } from '../gameplay/PlayerController';
import type { Projectile } from '../gameplay/projectiles/ProjectileSpawner';
import type { SolverAction, SolverEntry } from '../gameplay/chunks/ChunkSolver';
import { solveChunk } from '../gameplay/chunks/ChunkSolver';
import type { ChunkRuntime } from '../gameplay/chunks/ChunkRuntime';
import type { ChunkDefinition } from '../gameplay/chunks/ChunkTypes';

/** 自动驾驶每步读取的只读状态与动作回调（dev-only `?autopilot=1` 与 headless 3000m 模拟共用） */
export interface AutopilotHost {
  readonly player: PlayerController;
  readonly lanes: LaneSystem;
  /** 当前约束后的横向位置 x（2D 为 0；用于 live 求解入口） */
  readonly laneX: number;
  /** 当前世界时间（s；周期障碍相位） */
  readonly worldTime: number;
  readonly mode: DimensionMode;
  readonly protection: boolean;
  readonly dimensionPhase: DimensionPhase;
  readonly projectiles: readonly Projectile[];
  chunkAt(z: number): ChunkRuntime | undefined;
  pressJump(): void;
  pressSlide(): void;
  moveLane(direction: -1 | 1): void;
}

interface ActivePlan {
  readonly chunk: ChunkRuntime;
  readonly actions: readonly SolverAction[];
  readonly constraintKey: string;
  cursor: number;
}

interface PlanConstraint {
  readonly missile: MissileConstraintPlan | null;
  readonly key: string;
}

interface MissileEvasion {
  readonly projectileId: number;
  readonly actions: readonly SolverAction[];
  cursor: number;
}

/** 导弹规避预演用的玩家运动学快照（与 PlayerController 的固定步积分一致） */
interface PolicyState {
  y: number;
  vy: number;
  grounded: boolean;
  sliding: boolean;
  slideElapsed: number;
  jumpsUsed: number;
  coyote: number;
  readonly ground: number;
}

interface MissilePolicy {
  readonly actions: SolverAction[];
  readonly safe: boolean;
}

interface MissileThreat {
  readonly id: number;
  readonly kind: Projectile['kind'];
  readonly timeToMeet: number;
}

/** 求解预算：单个 chunk 展开上限（清单验证通常远低于该值） */
const SOLVE_EXPANSIONS = 120_000;
const DT = CONFIG.loop.fixedDt;
/** 导弹会合窗口半径（s）：0.06s × 11 m/s = 0.66m，覆盖导弹碰撞区间 ±0.49m 与一步离散余量 */
const MISSILE_WINDOW = 0.06;

interface MissileConstraintPlan {
  readonly z: number;
  readonly kind: Projectile['kind'];
  readonly lane: number;
  readonly key: string;
}

/**
 * 自动驾驶（P8 dev-only）：
 * - 用 `ChunkSolver.solveChunk` 从**真实玩家状态**（live 入口，可位于 chunk 任意偏移）求解剩余路段的动作序列；
 * - 逐固定步执行 jump / slide / left / right；chunk 变化、过渡保护结束或动作耗尽时重规划；
 * - 换维转镜 / 登场期间不规划（保护期不判定障碍，且缓拍登场速度不是恒速 11 m/s）；
 * - 导弹用「固定步运动学预演」求一条到会合窗口结束为止的安全动作序列：进入净空区后逐帧执行
 *   该序列；未进净空区但原计划动作（例如跳跃 / 二段跳）会让后续无法通过时提前接管并重规划。
 * 只读玩法状态 + 调用与真实按键等价的动作，不修改任何玩法数值；失败时返回不再动作。
 */
export class Autopilot {
  private plan: ActivePlan | null = null;
  private evasion: MissileEvasion | null = null;
  private plansBuilt = 0;
  private planFailures = 0;

  get planCount(): number {
    return this.plansBuilt;
  }

  get failureCount(): number {
    return this.planFailures;
  }

  get hasActivePlan(): boolean {
    return this.plan !== null;
  }

  reset(): void {
    this.plan = null;
    this.evasion = null;
    this.plansBuilt = 0;
    this.planFailures = 0;
  }

  /** 每个固定逻辑步调用一次（在 run.advance / lanes.update / player.update 之前） */
  step(host: AutopilotHost): void {
    const player = host.player;
    if (player.isDead) {
      this.plan = null;
      this.evasion = null;
      return;
    }
    // 只在本维度稳定且过渡保护结束后规划 / 执行（保护期内障碍不判定，缓拍登场推进速度也不同）
    const stable = host.dimensionPhase === 'stable' && !host.protection;
    if (!stable) {
      this.plan = null;
      this.evasion = null;
      return;
    }
    // 导弹规避队列：按预先求出的安全动作序列逐帧执行（期间不套用旧计划）
    if (this.evasion !== null) {
      const ev = this.evasion;
      const alive = host.projectiles.some(
        (projectile) => projectile.active && projectile.id === ev.projectileId,
      );
      if (!alive || ev.cursor >= ev.actions.length) {
        this.evasion = null;
        this.plan = null;
      } else {
        this.dispatchEvasion(host);
        return;
      }
    }
    const chunk = host.chunkAt(player.z);
    if (chunk === undefined) {
      this.plan = null;
      return;
    }
    const planConstraint = this.desiredPlanConstraint(host, chunk);
    if (
      this.plan !== null &&
      (this.plan.chunk !== chunk ||
        this.plan.cursor >= this.plan.actions.length ||
        this.plan.constraintKey !== planConstraint.key)
    ) {
      this.plan = null;
    }
    if (this.plan === null) this.plan = this.buildPlan(host, chunk, planConstraint);

    const startCursor = this.plan?.cursor ?? 0;
    const planAction: SolverAction = this.plan?.actions[startCursor] ?? 'none';
    const threat = this.pickMissileThreat(host, planAction, startCursor);
    if (threat !== null && threat.timeToMeet <= this.beforeSeconds(threat.kind)) {
      const withPlan =
        this.plan === null
          ? null
          : this.buildMissilePolicy(host, threat.kind, threat.timeToMeet, planAction);
      if (withPlan === null || !withPlan.safe) {
        // 计划动作在会合窗口不安全（或已无计划）：优先采用纯规避策略整段接管
        const pure = this.buildMissilePolicy(host, threat.kind, threat.timeToMeet);
        if (pure.safe) {
          this.startEvasion(host, threat.id, pure.actions);
          return;
        }
        for (const candidate of ['none', 'slide', 'jump'] as const) {
          if (candidate === planAction) continue;
          const alt = this.buildMissilePolicy(
            host,
            threat.kind,
            threat.timeToMeet,
            candidate,
          );
          if (alt.safe) {
            this.startEvasion(host, threat.id, alt.actions);
            return;
          }
        }
      }
    }

    if (this.plan === null) return;
    this.plan.cursor += 1;
    this.execute(host, planAction);
  }

  /** 开始执行一条导弹规避序列（从本步第一个动作起，剩余动作排队逐帧执行） */
  private startEvasion(host: AutopilotHost, projectileId: number, actions: SolverAction[]): void {
    this.plan = null;
    this.evasion = { projectileId, actions, cursor: 0 };
    this.dispatchEvasion(host);
  }

  /** 取出 evasion 队列下一步并派发（队列耗尽即清空，下一步按真实状态重规划） */
  private dispatchEvasion(host: AutopilotHost): void {
    const ev = this.evasion;
    if (ev === null) return;
    const action = ev.actions[ev.cursor] ?? 'none';
    ev.cursor += 1;
    if (ev.cursor >= ev.actions.length) this.evasion = null;
    this.execute(host, action);
  }

  /**
   * 当前 chunk 的求解约束：
   * - 导弹会合点落在本 chunk（或前瞻的下一段）内时纳入竖向 / 车道避让条件；
   * - 求解范围前瞻拼接下一段同维度 chunk（见 withLookahead），避免「本段最后一下跳跃落地在下一段障碍上」。
   */
  private desiredPlanConstraint(host: AutopilotHost, chunk: ChunkRuntime): PlanConstraint {
    const next = this.lookaheadChunk(host, chunk);
    const horizon = chunk.definition.length + (next?.definition.length ?? 0);
    let bestInside: MissileConstraintPlan | null = null;
    let bestInsideTime = Number.POSITIVE_INFINITY;
    for (const projectile of host.projectiles) {
      if (!projectile.active) continue;
      const timeToMeet = projectile.leadTime - projectile.elapsed;
      if (timeToMeet < -0.08 || timeToMeet > 2.6) continue;
      const localZ = projectile.meetZ - chunk.startZ;
      if (localZ < -0.62 || localZ > horizon + 0.62) continue;
      if (timeToMeet >= bestInsideTime) continue;
      bestInsideTime = timeToMeet;
      const key = `${projectile.id}:${projectile.kind}:${projectile.lane}:${projectile.meetZ.toFixed(2)}`;
      bestInside = { z: localZ, kind: projectile.kind, lane: projectile.lane, key };
    }
    const nextKey = next === undefined ? '' : `|next=${next.index}`;
    if (bestInside !== null) {
      return { missile: bestInside, key: `m:${bestInside.key}${nextKey}` };
    }
    return { missile: null, key: `n${nextKey}` };
  }

  /** 前瞻 chunk：紧邻的下一段，且维度相同（换维切点有安全区，不需要拼接） */
  private lookaheadChunk(host: AutopilotHost, chunk: ChunkRuntime): ChunkRuntime | undefined {
    const next = host.chunkAt(chunk.endZ + 0.01);
    if (next === undefined || next === chunk) return undefined;
    if (next.definition.dimension !== chunk.definition.dimension) return undefined;
    return next;
  }

  private buildPlan(
    host: AutopilotHost,
    chunk: ChunkRuntime,
    planConstraint: PlanConstraint,
  ): ActivePlan | null {
    const player = host.player;
    const lanes = host.lanes;
    const twoD = host.mode === '2d' || chunk.definition.dimension === '2d';
    const localZ = Math.max(0, player.z - chunk.startZ);
    const entry: SolverEntry = {
      kind: 'live',
      lane: lanes.index,
      x: twoD ? 0 : host.laneX,
      z: localZ,
      y: player.y,
      vy: player.verticalSpeed,
      grounded: player.isGrounded,
      jumpsUsed: player.jumpsUsedCount,
      sliding: player.isSliding,
      slideElapsed: player.slideElapsedTime,
      laneElapsed: lanes.changeElapsed,
      laneFromX: lanes.changeFromX,
      laneToX: lanes.changeToX,
      coyote: player.coyoteRemainingTime,
    };
    const next = this.lookaheadChunk(host, chunk);
    const definition = withLookahead(chunk, next);
    const constraint = planConstraint.missile;
    const solve = (withConstraint: boolean, forbidBelow: boolean) =>
      solveChunk(definition, {
        entry,
        entryTime: host.worldTime,
        maxExpansions: SOLVE_EXPANSIONS,
        forbidBelowGround: forbidBelow,
        ...(withConstraint && constraint !== null
          ? {
              missile: {
                z: constraint.z,
                kind: constraint.kind,
                lane: constraint.lane,
              },
            }
          : {}),
      });
    let solved = solve(true, true);
    this.plansBuilt += 1;
    if (!solved.solvable) {
      // 带约束无解时退回普通求解（随后的反应式规避仍会处理）；保留 key 避免每帧重复求解
      solved = solve(false, true);
    }
    if (!solved.solvable) {
      // 最后兜底：允许求解器使用落坑后空中救回（真人也可用二段跳救回），尽量别原地发呆
      solved = solve(false, false);
    }
    if (!solved.solvable) {
      this.planFailures += 1;
      return null;
    }
    return { chunk, actions: solved.plan, constraintKey: planConstraint.key, cursor: 0 };
  }

  private execute(host: AutopilotHost, action: SolverAction): void {
    switch (action) {
      case 'left':
        host.moveLane(-1);
        return;
      case 'right':
        host.moveLane(1);
        return;
      case 'jump':
        host.pressJump();
        return;
      case 'slide':
        host.pressSlide();
        return;
      default:
        return;
    }
  }

  /** 导弹会合前「本车道净空区」的秒数（生成器保证该时段内本车道没有固定障碍，可安全脱离原计划做规避） */
  private beforeSeconds(kind: Projectile['kind']): number {
    return CONFIG.projectiles.clearance[kind].before / CONFIG.run.speed;
  }

  /** 当前是否有会落到玩家（当前或计划中会合）车道的导弹（含净空区之前，用于避免提前消耗跳跃） */
  private pickMissileThreat(
    host: AutopilotHost,
    planAction: SolverAction,
    startCursor: number,
  ): MissileThreat | null {
    let best: MissileThreat | null = null;
    for (const projectile of host.projectiles) {
      if (!projectile.active) continue;
      const timeToMeet = projectile.leadTime - projectile.elapsed;
      if (timeToMeet < -0.05 || timeToMeet > 1.2) continue;
      if (
        host.mode === '3d' &&
        projectile.lane !== this.projectedLane(host, planAction, startCursor, timeToMeet)
      ) {
        continue;
      }
      if (best === null || timeToMeet < best.timeToMeet) {
        best = { id: projectile.id, kind: projectile.kind, timeToMeet };
      }
    }
    return best;
  }

  /** 预测到会合时刻玩家所在车道（按当前计划里的后续变道动作） */
  private projectedLane(
    host: AutopilotHost,
    planAction: SolverAction,
    startCursor: number,
    timeToMeet: number,
  ): number {
    let lane = host.lanes.index;
    if (lane < 0 || lane > 2) lane = 1;
    const steps = Math.max(0, Math.min(64, Math.ceil(Math.max(0, timeToMeet) / DT)));
    const actions = this.plan?.actions ?? [];
    for (let i = 0; i <= steps; i += 1) {
      const action = i === 0 ? planAction : actions[startCursor + i] ?? 'none';
      if (action === 'left' && lane > 0) lane -= 1;
      else if (action === 'right' && lane < 2) lane += 1;
    }
    return lane;
  }

  /**
   * 生成从当前真实状态出发到会合窗口结束的导弹规避策略（firstAction 可强制本步动作，
   * 其余步骤按 kind 的反应式规则）：先模拟出完整动作序列并逐帧检查会合窗口是否安全。
   * 返回的 actions 会作为 evasion 队列整段执行，避免「本步只做无操作、下一步再重新规划」的无限拖延。
   */
  private buildMissilePolicy(
    host: AutopilotHost,
    kind: Projectile['kind'],
    timeToMeet: number,
    firstAction?: SolverAction,
  ): MissilePolicy {
    const player = host.player;
    const state: PolicyState = {
      y: player.y,
      vy: player.verticalSpeed,
      grounded: player.isGrounded,
      sliding: player.isSliding,
      slideElapsed: player.slideElapsedTime,
      jumpsUsed: player.jumpsUsedCount,
      coyote: player.coyoteRemainingTime,
      ground: player.isGrounded ? player.y : 0,
    };
    const maxSteps = Math.max(1, Math.ceil((timeToMeet + MISSILE_WINDOW) / DT) + 2);
    const actions: SolverAction[] = [];
    const start = Math.max(0, timeToMeet - MISSILE_WINDOW);
    const end = timeToMeet + MISSILE_WINDOW;
    let elapsed = 0;
    for (let i = 0; i < maxSteps; i += 1) {
      let action: SolverAction;
      if (i === 0 && firstAction !== undefined) {
        action = firstAction;
      } else {
        action = this.policyAction(state, kind, timeToMeet - elapsed);
      }
      actions.push(action);
      this.stepPolicyState(state, action);
      elapsed += DT;
      if (elapsed >= start - 1e-9 && elapsed <= end + 1e-9 && !this.policyStateSafe(state, kind)) {
        return { actions, safe: false };
      }
      if (elapsed > end + DT) break;
    }
    return { actions, safe: true };
  }

  /** 反应式规避规则：滑铲高度只能跳；奔跑高度优先滑铲、空中危险时二段跳；跳跃高度避免起跳 */
  private policyAction(
    state: PolicyState,
    kind: Projectile['kind'],
    remaining: number,
  ): SolverAction {
    if (remaining <= 0.02) return 'none';
    if (kind === 'missile_slide') {
      if (state.grounded || state.coyote > 0) {
        return remaining > 0.04 && remaining <= 0.42 ? 'jump' : 'none';
      }
      if (
        state.jumpsUsed < 2 &&
        remaining > 0.04 &&
        remaining <= 0.33 &&
        !this.naturalSurvivable(state, kind, remaining)
      ) {
        return 'jump';
      }
      return 'none';
    }
    if (kind === 'missile_run') {
      if (state.grounded && !state.sliding) {
        return remaining > 0.045 && remaining <= 0.53 ? 'slide' : 'none';
      }
      if (
        !state.grounded &&
        state.jumpsUsed < 2 &&
        remaining > 0.04 &&
        remaining <= 0.33 &&
        !this.naturalSurvivable(state, kind, remaining)
      ) {
        return 'jump';
      }
      return 'none';
    }
    if (
      !state.grounded &&
      state.jumpsUsed < 2 &&
      remaining > 0.04 &&
      remaining <= 0.33 &&
      !this.naturalSurvivable(state, kind, remaining)
    ) {
      return 'jump';
    }
    return 'none';
  }

  /**
   * 不再额外起跳 / 滑铲时，靠现有轨迹（落地后由策略接上滑铲 / 起跳）能否安全通过：
   * 用于决定空中的二段跳是否真的有必要（避免白白多跳一次）。
   */
  private naturalSurvivable(
    state: PolicyState,
    kind: Projectile['kind'],
    remaining: number,
  ): boolean {
    const probe: PolicyState = { ...state };
    const start = Math.max(0, remaining - MISSILE_WINDOW);
    const end = remaining + MISSILE_WINDOW;
    let elapsed = 0;
    for (let i = 0; i < Math.ceil((end + DT) / DT) + 2; i += 1) {
      if (probe.grounded) {
        const timeToMeet = remaining - elapsed;
        if (kind === 'missile_jump') return true;
        if (kind === 'missile_run' && timeToMeet >= 0.06) return true;
        if (kind === 'missile_slide' && timeToMeet >= 0.14) return true;
      }
      this.stepPolicyState(probe, 'none');
      elapsed += DT;
      if (elapsed >= start - 1e-9 && elapsed <= end + 1e-9) {
        if (!this.policyStateSafe(probe, kind)) return false;
      }
      if (elapsed > end + DT) break;
    }
    return true;
  }

  private policyStateSafe(state: PolicyState, kind: Projectile['kind']): boolean {
    const height = state.sliding ? CONFIG.player.slideHeight : CONFIG.player.standHeight;
    if (kind === 'missile_slide') return state.y > 0.95;
    if (kind === 'missile_run') return state.y > 1.78 || state.y + height < 1.17;
    return state.y >= 3.05 || state.y + height <= 2.44;
  }

  /** 与 PlayerController 固定步一致的输入 + 滑铲计时 + 重力 / 落地积分（忽略横向与障碍） */
  private stepPolicyState(state: PolicyState, action: SolverAction): void {
    const dt = DT;
    const gravity = CONFIG.jump.gravity;
    if (action === 'slide' && state.grounded && !state.sliding) {
      state.sliding = true;
      state.slideElapsed = 0;
    }
    if (action === 'jump') {
      if (state.grounded || state.coyote > 0) {
        state.grounded = false;
        state.sliding = false;
        state.slideElapsed = 0;
        state.vy = CONFIG.jump.firstJumpSpeed;
        state.jumpsUsed = 1;
        state.coyote = 0;
      } else if (state.jumpsUsed < 2) {
        state.vy = CONFIG.jump.doubleJumpSpeed;
        state.jumpsUsed = 2;
        state.sliding = false;
        state.slideElapsed = 0;
      }
    }
    if (!state.grounded) {
      state.sliding = false;
      state.slideElapsed = 0;
    } else if (state.sliding) {
      state.slideElapsed += dt;
      if (state.slideElapsed >= CONFIG.slide.duration - 1e-9) {
        state.sliding = false;
        state.slideElapsed = 0;
      }
    }
    if (state.grounded) {
      state.y = state.ground;
      state.vy = 0;
    } else {
      const next = state.y + state.vy * dt - 0.5 * gravity * dt * dt;
      state.vy = Math.max(state.vy - gravity * dt, -CONFIG.jump.maxFallSpeed);
      if (next <= state.ground && state.vy <= 0) {
        state.y = state.ground;
        state.vy = 0;
        state.grounded = true;
        state.jumpsUsed = 0;
      } else {
        state.y = next;
      }
    }
  }
}

/**
 * 前瞻拼接：把同维度的下一段 chunk 障碍按 z 偏移接在当前段之后，作为求解器的一次性范围。
 * 只用于自动驾驶规划（不改动任何游戏数据）；求解器不依赖 curve，保留当前段 curve 即可。
 */
function withLookahead(chunk: ChunkRuntime, next: ChunkRuntime | undefined): ChunkDefinition {
  const base = chunk.definition;
  if (next === undefined) return base;
  const offset = base.length;
  return {
    ...base,
    id: `${base.id}+${next.definition.id}`,
    length: base.length + next.definition.length,
    obstacles: [
      ...base.obstacles,
      ...next.definition.obstacles.map((obstacle) => ({ ...obstacle, z: obstacle.z + offset })),
    ],
  };
}

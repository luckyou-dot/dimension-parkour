import { CONFIG } from '../../../app/config';
import type { ChunkObstacleDef } from '../ChunkTypes';
import { obstacleDepth } from '../obstacleGeometry';
import type {
  CollisionSink,
  ObstacleDefinition,
  ObstacleRuntime,
  PlayerProbe,
} from './ObstacleTypes';

/** idle = 完好；shaking = 被踩后即将崩塌；fallen = 已塌（无地面） */
export type CrumblePhase = 'idle' | 'shaking' | 'fallen';

/**
 * 崩塌平台（附录 A17）：踩上 `collapseDelay`（0.6s）后坠落，`restoreDelay`（3s）后恢复。
 * 平台长度限定在 `[crumble.minLength, crumble.maxLength]`：11 m/s 下 0.6s 走 6.6m，
 * 短于下限跑过去也不会塌（没有威胁），长于上限踩上后起跳也过不去。
 * 解法：踩上后立刻起跳（单跳约 8.4m）。
 */
export const Crumble: ObstacleDefinition = {
  type: 'crumble',
  laneMode: 'null',
  params: [],
  parseParams(_entry, base, context) {
    const depth = base.depth ?? CONFIG.obstacle.depth.crumble;
    const { minLength, maxLength } = CONFIG.obstacle.crumble;
    if (depth < minLength || depth > maxLength) {
      context.errors.push(
        `${context.field}.depth 崩塌平台长度必须是 ${minLength}–${maxLength}m，当前为 ${depth}m`,
      );
      return null;
    }
    return { ...base };
  },
  halfSpan: (def) => obstacleDepth(def) / 2,
  passAction: () => 'jump',
  lanes: () => [null],
  create(def, id, z) {
    return new CrumbleObstacle(def, id, z);
  },
};

export class CrumbleObstacle implements ObstacleRuntime {
  /** 当前阶段（表现层读取：抖动 / 下坠） */
  public phase: CrumblePhase = 'idle';
  /** 当前阶段已持续时间（s） */
  public timer = 0;
  public readonly kind = 'crumble';
  public readonly lane = null;
  public readonly depth: number;
  public readonly start: number;
  public readonly end: number;

  constructor(
    public readonly def: ChunkObstacleDef,
    public readonly id: number,
    public readonly z: number,
  ) {
    this.depth = obstacleDepth(def);
    this.start = z - this.depth / 2;
    this.end = z + this.depth / 2;
  }

  step(dt: number, _time: number, probe: PlayerProbe): void {
    if (this.phase === 'idle') {
      const onPlatform =
        probe.grounded &&
        probe.z >= this.start &&
        probe.z <= this.end &&
        Math.abs(probe.bottomY - CONFIG.world.groundY) <= 0.01;
      if (onPlatform) {
        this.phase = 'shaking';
        this.timer = 0;
      }
      return;
    }

    this.timer += dt;
    if (this.phase === 'shaking' && this.timer >= CONFIG.obstacle.crumble.collapseDelay) {
      this.phase = 'fallen';
      this.timer = 0;
    } else if (
      this.phase === 'fallen' &&
      this.timer >= CONFIG.obstacle.crumble.restoreDelay
    ) {
      this.phase = 'idle';
      this.timer = 0;
    }
  }

  /**
   * 把状态直接设成「在 triggeredAt 时刻首次被踩」（null / 负数 = 从未被踩）。
   * 只给无头求解器在回溯时保存 / 恢复用；正常游玩由 step 驱动。
   * P8 修复：不能直接用 `time - triggeredAt` 算 elapsed——
   * ① 求解器用 -1 表示未触发，负数必须按未触发处理（否则 elapsed = time + 1 随绝对时间误判为已塌）；
   * ② 绝对时间差与逐帧 `timer += dt` 累加有 1e-16 级浮点差，会让崩塌早 / 晚一帧（求解计划与真实回放错拍），
   *    因此这里按整步数重放与 step() 完全相同的累加过程。
   */
  restore(triggeredAt: number | null, time: number): void {
    const { collapseDelay, restoreDelay } = CONFIG.obstacle.crumble;
    const dt = CONFIG.loop.fixedDt;
    if (triggeredAt === null || triggeredAt < 0) {
      this.phase = 'idle';
      this.timer = 0;
      return;
    }
    const steps = Math.max(0, Math.round((time - triggeredAt) / dt));
    this.phase = 'shaking';
    this.timer = 0;
    for (let i = 0; i < steps; i += 1) {
      this.timer += dt;
      if (this.phase === 'shaking' && this.timer >= collapseDelay) {
        this.phase = 'fallen';
        this.timer = 0;
      } else if (this.phase === 'fallen' && this.timer >= restoreDelay) {
        this.phase = 'idle';
        this.timer = 0;
      }
    }
  }

  collect(_sink: CollisionSink): void {}

  isGroundMissing(probeZ: number): boolean {
    return this.phase === 'fallen' && probeZ >= this.start && probeZ <= this.end;
  }
}

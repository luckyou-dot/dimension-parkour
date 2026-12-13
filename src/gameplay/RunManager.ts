import { CONFIG } from '../app/config';
import { clamp01, lerp } from '../core/math';

/**
 * 全程恒定前进速度（m/s）：无论已跑多远都返回 CONFIG.run.speed。
 * 纯函数，供 RunManager 与单测共用；速度值来自 config。
 */
export function speedAtDistance(_distance: number): number {
  return CONFIG.run.speed;
}

/**
 * 速度感（速度风线）强度：把速度按参考区间 [stumble.minSpeed, run.speed] 归一化到 [0, 1]。
 * 巡航（run.speed）时恒为 1，受击减速时平滑回落；只用于表现，不参与任何玩法判定。
 */
export function speedRatioAt(speed: number): number {
  const min = CONFIG.stumble.minSpeed;
  const span = CONFIG.run.speed - min;
  if (span <= 0) return 0;
  return clamp01((speed - min) / span);
}

export type StumblePhase = 'none' | 'hold' | 'recover';

/**
 * 自动前进：角色以恒定速度持续向 +Z 推进。
 * 没有停止 / 倒退入口——玩法层只提供 advance()，速度永不为负。
 *
 * P3 起额外承载 Stumble 的掉速与恢复：
 * 受击瞬间把速度降到「当前距离目标速度 × speedFactor（下限 minSpeed）」，
 * 保持 holdDuration，再用 recoverDuration 线性恢复到当前距离的目标速度。
 * 失败（markDead）后不再推进。
 *
 * 注意：这里的 distance / z 是**速度钟**，与玩家实际 z 同步推进；
 * 玩家 z 由 PlayerController 推进，失败后两者一起冻结。
 */
export class RunManager {
  /** 已跑距离（m）；起点为 0，玩家 z 与它同值 */
  private traveled = 0;
  private currentSpeed: number = speedAtDistance(0);

  private dead = false;
  private stumbling = false;
  private stumbleElapsed = 0;
  /** 受击瞬间锁定的低速值 */
  private stumbleSpeed = 0;

  get distance(): number {
    return this.traveled;
  }

  get z(): number {
    return this.traveled;
  }

  get speed(): number {
    return this.currentSpeed;
  }

  /** 当前距离的目标速度（恒定速度；Stumble 期间也不变），失败慢镜头用它做恢复目标 */
  get targetSpeed(): number {
    return speedAtDistance(this.traveled);
  }

  get isDead(): boolean {
    return this.dead;
  }

  get isStumbling(): boolean {
    return this.stumbling;
  }

  get stumblePhase(): StumblePhase {
    if (!this.stumbling) return 'none';
    return this.stumbleElapsed <= CONFIG.stumble.holdDuration ? 'hold' : 'recover';
  }

  advance(dt: number): void {
    if (this.dead) return;

    const step = Math.max(dt, 0);
    const targetSpeed = speedAtDistance(this.traveled);

    if (!this.stumbling) {
      this.currentSpeed = targetSpeed;
    } else {
      this.stumbleElapsed += step;
      const hold = CONFIG.stumble.holdDuration;
      const recover = CONFIG.stumble.recoverDuration;
      if (this.stumbleElapsed >= hold + recover) {
        this.stumbling = false;
        this.stumbleElapsed = 0;
        this.currentSpeed = targetSpeed;
      } else if (this.stumbleElapsed <= hold) {
        this.currentSpeed = this.stumbleSpeed;
      } else {
        const t = clamp01((this.stumbleElapsed - hold) / recover);
        this.currentSpeed = lerp(this.stumbleSpeed, targetSpeed, t);
      }
    }

    this.traveled += this.currentSpeed * step;
  }

  /** 受击：速度立刻降到当前阶段目标速度的 35%（最低 3 m/s），随后保持 + 线性恢复 */
  applyStumble(): void {
    if (this.dead) return;
    const targetSpeed = speedAtDistance(this.traveled);
    this.stumbleSpeed = Math.max(targetSpeed * CONFIG.stumble.speedFactor, CONFIG.stumble.minSpeed);
    this.stumbleElapsed = 0;
    this.stumbling = true;
    this.currentSpeed = this.stumbleSpeed;
  }

  markDead(): void {
    this.dead = true;
    this.stumbling = false;
    this.stumbleElapsed = 0;
  }

  reset(): void {
    this.traveled = 0;
    this.currentSpeed = speedAtDistance(0);
    this.dead = false;
    this.stumbling = false;
    this.stumbleElapsed = 0;
    this.stumbleSpeed = 0;
  }

  /**
   * 调试 / 验证用：把速度钟推进到指定距离，速度按恒定速度取值。
   * 只在 dev 的 ?startDistance 入口调用；发布构建不会走到。
   */
  warp(distance: number): void {
    this.traveled = Math.max(0, distance);
    this.currentSpeed = speedAtDistance(this.traveled);
    this.dead = false;
    this.stumbling = false;
    this.stumbleElapsed = 0;
    this.stumbleSpeed = 0;
  }
}

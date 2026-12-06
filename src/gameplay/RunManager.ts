import { CONFIG } from '../app/config';
import { clamp01 } from '../core/math';

/**
 * 速度曲线：按已跑距离在关键帧之间线性插值，超出末段后保持末速。
 * 纯函数，供 RunManager 与单测共用；关键帧全部来自 config。
 */
export function speedAtDistance(distance: number): number {
  const keyframes = CONFIG.run.speedKeyframes;
  const first = keyframes[0];
  const last = keyframes[keyframes.length - 1];
  if (first === undefined || last === undefined) {
    throw new Error('速度曲线缺少关键帧');
  }

  if (distance <= first.distance) return first.speed;
  if (distance >= last.distance) return last.speed;

  for (let i = 1; i < keyframes.length; i += 1) {
    const previous = keyframes[i - 1];
    const next = keyframes[i];
    if (previous === undefined || next === undefined) continue;
    if (distance <= next.distance) {
      const span = next.distance - previous.distance;
      const t = span <= 0 ? 1 : (distance - previous.distance) / span;
      return previous.speed + (next.speed - previous.speed) * t;
    }
  }
  return last.speed;
}

/**
 * 当前速度在曲线首末速度之间的归一化比例 [0, 1]。
 * 只用于速度感表现（FOV / 风线），不参与任何玩法判定。
 */
export function speedRatioAt(speed: number): number {
  const keyframes = CONFIG.run.speedKeyframes;
  const first = keyframes[0];
  const last = keyframes[keyframes.length - 1];
  if (first === undefined || last === undefined) return 0;
  const span = last.speed - first.speed;
  if (span <= 0) return 0;
  return clamp01((speed - first.speed) / span);
}

/**
 * 自动前进：角色以速度曲线的当前值持续向 +Z 推进。
 * 没有停止 / 倒退入口——玩法层只提供 advance()，速度永不为负。
 */
export class RunManager {
  /** 已跑距离（m）；起点为 0，玩家 z 与它同值 */
  private traveled = 0;
  private currentSpeed: number = speedAtDistance(0);

  get distance(): number {
    return this.traveled;
  }

  get z(): number {
    return this.traveled;
  }

  get speed(): number {
    return this.currentSpeed;
  }

  advance(dt: number): void {
    this.currentSpeed = speedAtDistance(this.traveled);
    this.traveled += this.currentSpeed * Math.max(dt, 0);
  }

  reset(): void {
    this.traveled = 0;
    this.currentSpeed = speedAtDistance(0);
  }
}

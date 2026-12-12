import { clamp01 } from './math';

/** ease-in-out（三次）：t ∈ [0,1] → [0,1] */
export function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

/** ease-out（三次）：起步快、收尾缓 */
export function easeOutCubic(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

/** SmoothStep：t ∈ [0,1] → 3t² − 2t³，首尾导数为 0（维度相机的 yaw / pitch 过渡用它） */
export function smoothStep(t: number): number {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
}

/**
 * 「两端 1、中段 low」的速度比例曲线：rampIn / rampOut 为 t ∈ [0,1] 内的过渡占比。
 * 两端导数为 0，使缓拍登场与转镜 / 稳定前进的速度连续（无急刹、无猛加速）。
 */
export function speedDipRatio(t: number, low: number, rampIn: number, rampOut: number): number {
  const x = clamp01(t);
  const dip = clamp01(low);
  const inRatio = Math.max(0, rampIn);
  const outRatio = Math.max(0, rampOut);
  if (x <= 0 || x >= 1) return 1;
  if (inRatio > 0 && x < inRatio) {
    return 1 - (1 - dip) * smoothStep(x / inRatio);
  }
  const outStart = 1 - outRatio;
  if (outRatio > 0 && x > outStart) {
    return dip + (1 - dip) * smoothStep((x - outStart) / outRatio);
  }
  return dip;
}

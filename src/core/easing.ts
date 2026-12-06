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

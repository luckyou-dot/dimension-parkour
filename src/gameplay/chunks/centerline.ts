import type { ChunkCurve } from './ChunkTypes';

/** 相对 chunk 起点的横向偏移（m）；t ∈ [0,1] 为 chunk 内的归一化进度 */
export function hermiteOffset(t: number, length: number, curve: ChunkCurve): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    curve.dx * (3 * t2 - 2 * t3) +
    length * (curve.entrySlope * (t3 - 2 * t2 + t) + curve.exitSlope * (t3 - t2))
  );
}

/** 中心线斜率 dx/dz */
export function hermiteSlope(t: number, length: number, curve: ChunkCurve): number {
  const t2 = t * t;
  return (
    (curve.dx * (6 * t - 6 * t2)) / length +
    curve.entrySlope * (3 * t2 - 4 * t + 1) +
    curve.exitSlope * (3 * t2 - 2 * t)
  );
}

export function isStraightCurve(curve: ChunkCurve | null): boolean {
  return (
    curve === null ||
    (curve.dx === 0 && curve.entrySlope === 0 && curve.exitSlope === 0)
  );
}

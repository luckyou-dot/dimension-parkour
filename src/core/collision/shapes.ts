import { clamp, clamp01 } from '../math';

/**
 * 轴对齐包围盒（世界坐标，单位 m）。
 * `obstacleId` 是来源障碍的稳定标识：同一个障碍在连续逻辑步里可能生成位置不同的盒
 * （摆锤锯、移动块、周期激光），「同一障碍只触发一次」按它判断，而不是按盒对象引用。
 */
export interface Aabb {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly obstacleId?: number;
}

/** 竖直胶囊：水平中心 (x, z)、半径 radius、竖直范围 [bottomY, topY] */
export interface CapsuleBounds {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly bottomY: number;
  readonly topY: number;
}

/** 以中心 x / z 与底边 y 创建 AABB */
export function createAabb(
  centerX: number,
  centerZ: number,
  width: number,
  height: number,
  depth: number,
  bottomY: number,
): Aabb {
  const halfWidth = width / 2;
  const halfDepth = depth / 2;
  return {
    minX: centerX - halfWidth,
    maxX: centerX + halfWidth,
    minY: bottomY,
    maxY: bottomY + height,
    minZ: centerZ - halfDepth,
    maxZ: centerZ + halfDepth,
  };
}

/** 圆（XZ 平面）与 AABB 的 XZ 投影是否相交 */
export function circleIntersectsRectXZ(x: number, z: number, radius: number, box: Aabb): boolean {
  const closestX = clamp(x, box.minX, box.maxX);
  const closestZ = clamp(z, box.minZ, box.maxZ);
  const dx = x - closestX;
  const dz = z - closestZ;
  return dx * dx + dz * dz <= radius * radius;
}

/** 竖直胶囊与 AABB 是否相交（XZ 圆形投影 + Y 区间重叠） */
export function capsuleIntersectsAabb(capsule: CapsuleBounds, box: Aabb): boolean {
  if (capsule.topY < box.minY || capsule.bottomY > box.maxY) return false;
  return circleIntersectsRectXZ(capsule.x, capsule.z, capsule.radius, box);
}

/** 点到 AABB 的最短距离（XZ 平面） */
function pointRectDistance2D(px: number, pz: number, box: Aabb): number {
  const dx = Math.max(box.minX - px, 0, px - box.maxX);
  const dz = Math.max(box.minZ - pz, 0, pz - box.maxZ);
  return Math.hypot(dx, dz);
}

/** 点到线段的最短距离（XZ 平面） */
function pointSegmentDistance2D(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const abx = bx - ax;
  const abz = bz - az;
  const lengthSq = abx * abx + abz * abz;
  const t = lengthSq <= 1e-12 ? 0 : clamp01(((px - ax) * abx + (pz - az) * abz) / lengthSq);
  const closestX = ax + abx * t;
  const closestZ = az + abz * t;
  return Math.hypot(px - closestX, pz - closestZ);
}

/** 线段与 AABB 的 XZ 投影是否相交（slab 法） */
function segmentIntersectsRect2D(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  box: Aabb,
): boolean {
  let tMin = 0;
  let tMax = 1;
  const dx = bx - ax;
  const dz = bz - az;

  if (Math.abs(dx) <= 1e-12) {
    if (ax < box.minX || ax > box.maxX) return false;
  } else {
    const t1 = (box.minX - ax) / dx;
    const t2 = (box.maxX - ax) / dx;
    tMin = Math.max(tMin, Math.min(t1, t2));
    tMax = Math.min(tMax, Math.max(t1, t2));
    if (tMin > tMax) return false;
  }

  if (Math.abs(dz) <= 1e-12) {
    if (az < box.minZ || az > box.maxZ) return false;
  } else {
    const t1 = (box.minZ - az) / dz;
    const t2 = (box.maxZ - az) / dz;
    tMin = Math.max(tMin, Math.min(t1, t2));
    tMax = Math.min(tMax, Math.max(t1, t2));
    if (tMin > tMax) return false;
  }

  return true;
}

/** 线段（XZ 平面）到 AABB 的最短距离；相交时为 0 */
export function segmentAabbDistance2D(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  box: Aabb,
): number {
  if (segmentIntersectsRect2D(ax, az, bx, bz, box)) return 0;

  let min = Math.min(pointRectDistance2D(ax, az, box), pointRectDistance2D(bx, bz, box));
  const corners: ReadonlyArray<readonly [number, number]> = [
    [box.minX, box.minZ],
    [box.minX, box.maxZ],
    [box.maxX, box.minZ],
    [box.maxX, box.maxZ],
  ];
  for (const [cornerX, cornerZ] of corners) {
    min = Math.min(min, pointSegmentDistance2D(cornerX, cornerZ, ax, az, bx, bz));
  }
  return min;
}

/** 接触容差：被实体挡住时胶囊表面与 hazard 表面刚好相切，扫掠检测应判定为命中 */
const CONTACT_EPSILON = 1e-4;

/**
 * 扫掠检测：半径为 radius 的竖直胶囊从 (fromX, fromZ) 移动到 (toX, toZ) 的过程中，
 * 是否与 AABB 相交（Y 区间取当前胶囊高度）。
 * 用「线段到 AABB 的距离 ≤ 半径」代替逐点采样，避免高速 / 低帧率下穿过薄障碍。
 */
export function capsuleSweepIntersectsAabb(
  capsule: CapsuleBounds,
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  box: Aabb,
): boolean {
  if (capsule.topY < box.minY || capsule.bottomY > box.maxY) return false;
  return segmentAabbDistance2D(fromX, fromZ, toX, toZ, box) <= capsule.radius + CONTACT_EPSILON;
}

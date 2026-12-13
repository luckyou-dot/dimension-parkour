import type { CollisionLayerBox } from '../../core/collision/layers';
import type { Aabb } from '../../core/collision/shapes';
import { clamp01 } from '../../core/math';
import { hermiteOffset, hermiteSlope } from './centerline';
import type { ChunkDefinition, ObstacleKind } from './ChunkTypes';
import {
  buildObstacleCollision,
  obstacleDepth,
  projectBox2d,
  splitByLayer,
  withLayer,
} from './obstacleGeometry';

/** 运行时障碍：z 为世界前进轴上的绝对位置 */
export interface ChunkObstacle {
  readonly kind: ObstacleKind;
  readonly lane: number | null;
  readonly z: number;
  readonly depth: number;
}

export interface GapRange {
  readonly start: number;
  readonly end: number;
}

/**
 * chunk 的运行时实例：世界摆放（startZ / startX）、中心线采样、预计算的碰撞盒。
 * 碰撞坐标一律是路径相对坐标：x 为相对中心线的车道偏移，z 为世界前进轴。
 */
export interface ChunkRuntime {
  readonly definition: ChunkDefinition;
  /** 生成序号：用于渲染槽位复用 */
  readonly index: number;
  readonly startZ: number;
  readonly endZ: number;
  readonly startX: number;
  readonly endX: number;
  readonly entrySlope: number;
  readonly exitSlope: number;
  readonly obstacles: readonly ChunkObstacle[];
  readonly gaps: readonly GapRange[];
  readonly solids3d: readonly Aabb[];
  readonly hazards3d: readonly Aabb[];
  readonly lethal3d: readonly Aabb[];
  readonly solids2d: readonly Aabb[];
  readonly hazards2d: readonly Aabb[];
  readonly lethal2d: readonly Aabb[];
  /** 中心线在世界 x 上的位置 */
  centerX(z: number): number;
  /** 中心线斜率 dx/dz */
  slopeAt(z: number): number;
}

export function createChunkRuntime(
  definition: ChunkDefinition,
  index: number,
  startZ: number,
  startX: number,
): ChunkRuntime {
  const length = definition.length;
  const curve = definition.curve;
  const centerX = (z: number): number =>
    startX + (curve === null ? 0 : hermiteOffset(clamp01((z - startZ) / length), length, curve));
  const slopeAt = (z: number): number =>
    curve === null ? 0 : hermiteSlope(clamp01((z - startZ) / length), length, curve);

  const obstacles: ChunkObstacle[] = [];
  const gaps: GapRange[] = [];
  const boxes3d: CollisionLayerBox[] = [];
  const lethal3d: Aabb[] = [];
  for (const def of definition.obstacles) {
    const z = startZ + def.z;
    const depth = obstacleDepth(def);
    obstacles.push({ kind: def.type, lane: def.lane, z, depth });
    if (def.type === 'gap') {
      gaps.push({ start: z - depth / 2, end: z + depth / 2 });
      continue;
    }
    const collision = buildObstacleCollision(def, z);
    boxes3d.push(...collision.boxes);
    lethal3d.push(...collision.lethal);
  }

  const split3d = splitByLayer(boxes3d);
  const projected = boxes3d.map((box) => projectBox2d(box));
  const split2d = splitByLayer(projected);

  return {
    definition,
    index,
    startZ,
    endZ: startZ + length,
    startX,
    endX: centerX(startZ + length),
    entrySlope: curve?.entrySlope ?? 0,
    exitSlope: curve?.exitSlope ?? 0,
    obstacles,
    gaps,
    solids3d: split3d.solids,
    hazards3d: split3d.hazards,
    lethal3d,
    solids2d: split2d.solids,
    hazards2d: split2d.hazards,
    lethal2d: lethal3d.map((box) => projectBox2d(withLayer(box, 'world'))),
    centerX,
    slopeAt,
  };
}

import { clamp01 } from '../../core/math';
import { hermiteOffset, hermiteSlope } from './centerline';
import type { ChunkDefinition } from './ChunkTypes';
import { createObstacleRuntime } from './obstacles/ObstacleRegistry';
import type { ObstacleRuntime } from './obstacles/ObstacleTypes';

/** 每个 chunk 的障碍数上限：障碍 id = chunk 序号 × 该值 + chunk 内序号 */
export const OBSTACLE_ID_STRIDE = 64;

/**
 * chunk 的运行时实例：世界摆放（startZ / startX）、中心线采样与障碍实例。
 * 碰撞坐标一律是路径相对坐标：x 为相对中心线的车道偏移，z 为世界前进轴。
 */
export interface ChunkRuntime {
  readonly definition: ChunkDefinition;
  /** 生成序号：用于渲染槽位复用与障碍 id */
  readonly index: number;
  readonly startZ: number;
  readonly endZ: number;
  readonly startX: number;
  readonly endX: number;
  readonly entrySlope: number;
  readonly exitSlope: number;
  readonly obstacles: readonly ObstacleRuntime[];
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

  const obstacles = definition.obstacles.map((def, i) =>
    createObstacleRuntime(def, index * OBSTACLE_ID_STRIDE + i, startZ + def.z),
  );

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
    centerX,
    slopeAt,
  };
}

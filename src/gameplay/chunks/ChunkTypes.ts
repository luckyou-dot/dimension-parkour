import type { DimensionMode } from '../../core/collision/layers';

/** chunk 所属池：3d / 2d；safe 为内置回退 chunk，不进随机池 */
export type ChunkDimension = DimensionMode | 'safe';

export const OBSTACLE_KINDS = ['low_bar', 'pillar', 'iron_frame', 'guardrail', 'gap'] as const;
export type ObstacleKind = (typeof OBSTACLE_KINDS)[number];

/**
 * 中心线：三次 Hermite 曲线。
 * dx 为整段横移；entrySlope / exitSlope 为入口 / 出口斜率（dx/dz）。
 * 生成时按「上一 chunk 的出口斜率 = 本 chunk 的入口斜率」衔接，保证 C1 连续。
 */
export interface ChunkCurve {
  readonly dx: number;
  readonly entrySlope: number;
  readonly exitSlope: number;
}

/** chunk 内的障碍；z 为相对 chunk 起点的中心位置，lane 为 null 表示横跨整条赛道 */
export interface ChunkObstacleDef {
  readonly type: ObstacleKind;
  readonly lane: number | null;
  readonly z: number;
  /** 沿 z 的厚度；缺省取 CONFIG.obstacle.depth[type] */
  readonly depth?: number;
}

export interface ChunkDefinition {
  readonly id: string;
  readonly dimension: ChunkDimension;
  readonly length: number;
  /** 直线段为 null */
  readonly curve: ChunkCurve | null;
  readonly obstacles: readonly ChunkObstacleDef[];
}

/** 原始 JSON 及其来源名：校验器用它定位具体字段错误 */
export interface RawChunk {
  readonly source: string;
  readonly data: unknown;
}

/** 按维度分池的 chunk 清单（JSON 打包进产物，由 ChunkSpawner 校验后使用） */
export interface ChunkManifest {
  readonly '3d': readonly RawChunk[];
  readonly '2d': readonly RawChunk[];
}

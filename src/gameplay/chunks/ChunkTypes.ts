import type { DimensionMode } from '../../core/collision/layers';

/** chunk 所属池：3d / 2d；safe 为内置回退 chunk，不进随机池 */
export type ChunkDimension = DimensionMode | 'safe';

/**
 * 固定障碍类型（P6）：
 * - 致命：low_bar（撞上障碍）、pillar / phase_wall / moving_block（实体，撞上即被甩出画面）；
 * - 轻障碍（碰到 Stumble，不阻挡）：iron_frame / guardrail / spike / laser_gate / saw；
 * - 地面：gap（坠落）、crumble（踩上后崩塌）；
 * - 辅助：jump_pad（弹跳板）、high_platform（两段跳高度平台，可落上去小跑一段，下方可直接跑过）。
 */
export const OBSTACLE_KINDS = [
  'low_bar',
  'pillar',
  'iron_frame',
  'guardrail',
  'gap',
  'spike',
  'laser_gate',
  'saw',
  'crumble',
  'phase_wall',
  'jump_pad',
  'moving_block',
  'high_platform',
] as const;
export type ObstacleKind = (typeof OBSTACLE_KINDS)[number];

/** 类型专属变体：pillar 矮 / 高；phase_wall 下带 / 上带；moving_block 地面块 / 悬空块 */
export type ObstacleVariant = 'short' | 'tall' | 'lower' | 'upper' | 'low' | 'high';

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

/**
 * chunk 内的障碍；z 为相对 chunk 起点的中心位置，lane 为 null 表示横跨整条赛道。
 * 类型专属字段都是可选的：缺省值由 `obstacles/ObstacleRegistry` 按类型解析，
 * 校验器只保留该类型认识的字段。
 */
export interface ChunkObstacleDef {
  readonly type: ObstacleKind;
  readonly lane: number | null;
  readonly z: number;
  /** 沿 z 的厚度；缺省取 `CONFIG.obstacle.depth[type]` */
  readonly depth?: number;
  /**
   * 最早出现的难度阶段（P6 第三段；缺省 0）：阶段 s 的变体只放出 `stage ≤ s` 的障碍。
   * 完整 chunk（全部障碍）就是最难的变体，只校验 / 求解一次，子集自动合法。
   */
  readonly stage?: number;
  /** pillar：short / tall（缺省 short）；phase_wall：lower / upper（缺省 lower）；moving_block：low / high（缺省 low） */
  readonly variant?: ObstacleVariant;
  /** phase_wall：实体所在维度（缺省 = chunk 维度） */
  readonly phase?: DimensionMode;
  /** 周期（s）：laser_gate（缺省 = 常亮）/ saw / moving_block */
  readonly period?: number;
  /** laser_gate：周期内点亮占比 0–1 */
  readonly onRatio?: number;
  /** 周期相位 0–1：laser_gate / saw / moving_block */
  readonly phaseOffset?: number;
  /** saw：支点高度（m） */
  readonly pivotHeight?: number;
  /** saw：摆臂长度（m） */
  readonly armLength?: number;
  /** saw：摆幅（度） */
  readonly amplitudeDeg?: number;
  /** saw：锯片半径（m） */
  readonly bladeRadius?: number;
  /** moving_block：横移到的另一条车道（缺省：往中道移；中道往 0 号道移） */
  readonly laneTo?: number;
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

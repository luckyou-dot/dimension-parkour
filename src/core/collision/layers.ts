/** 六个环境碰撞层（集中定义；新增层时必须同步 COLLISION_MATRIX） */
export const COLLISION_LAYER_NAMES = [
  'world',
  'hazard',
  'trigger',
  'pickup',
  'phase2d',
  'phase3d',
] as const;

export type CollisionLayerName = (typeof COLLISION_LAYER_NAMES)[number];
export type DimensionMode = '2d' | '3d';

export interface CollisionLayerRule {
  /** 在哪些维度生效：both = 2D / 3D 都参与 */
  readonly dimension: 'both' | DimensionMode;
  /** 作为实体阻挡（地面 / 天花板 / 相位墙） */
  readonly blocking: boolean;
  /** 命中后触发 Stumble */
  readonly hazard: boolean;
  /** 命中后作为拾取触发 */
  readonly pickup: boolean;
  /** 命中后作为触发区域（弹跳板） */
  readonly trigger: boolean;
}

/**
 * 碰撞矩阵：层 → 规则。
 * 本项目没有物理引擎，矩阵不是「层 × 层」互斥表，而是每个环境层在 2D / 3D 下是否激活、
 * 以及命中后的语义。维度切换时只需换一份激活掩码，避免玩法代码里到处写 if (2D)。
 */
export const COLLISION_MATRIX: Readonly<Record<CollisionLayerName, CollisionLayerRule>> = {
  world: { dimension: 'both', blocking: true, hazard: false, pickup: false, trigger: false },
  hazard: { dimension: 'both', blocking: false, hazard: true, pickup: false, trigger: false },
  trigger: { dimension: 'both', blocking: false, hazard: false, pickup: false, trigger: true },
  pickup: { dimension: 'both', blocking: false, hazard: false, pickup: true, trigger: false },
  phase2d: { dimension: '2d', blocking: true, hazard: false, pickup: false, trigger: false },
  phase3d: { dimension: '3d', blocking: true, hazard: false, pickup: false, trigger: false },
};

export function isLayerActiveInDimension(
  layer: CollisionLayerName,
  dimension: DimensionMode,
): boolean {
  const rule = COLLISION_MATRIX[layer];
  return rule.dimension === 'both' || rule.dimension === dimension;
}

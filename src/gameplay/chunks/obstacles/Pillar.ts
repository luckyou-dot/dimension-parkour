import { CONFIG } from '../../../app/config';
import type { ChunkObstacleDef } from '../ChunkTypes';
import { createStaticObstacle, obstacleBox, obstacleDepth, obstacleX } from '../obstacleGeometry';
import { readEnum } from './obstacleParams';
import type { ObstacleDefinition } from './ObstacleTypes';

export const PILLAR_VARIANTS = ['short', 'tall'] as const;
export type PillarVariant = (typeof PILLAR_VARIANTS)[number];

/** 立柱高度：short 可跳，tall 只能变道 */
export function pillarHeight(def: ChunkObstacleDef): number {
  return def.variant === 'tall'
    ? CONFIG.obstacle.pillarTallHeight
    : CONFIG.obstacle.pillarShortHeight;
}

/**
 * 立柱：world 实体 + hazard，接触即失败（「被甩出画面」）。
 * 接触前变道或跳过可避开；tall 高柱只能变道，因此禁止出现在 2d chunk（附录 A2）。
 */
export const Pillar: ObstacleDefinition = {
  type: 'pillar',
  laneMode: 'required',
  params: ['variant'],
  parseParams(entry, base, context) {
    const variant = readEnum(entry, 'variant', PILLAR_VARIANTS, context);
    if (!variant.ok) return null;
    if (variant.value === 'tall' && context.dimension === '2d') {
      context.errors.push(
        `${context.field}.variant 2D 投影后无法变道，高柱（tall）只能出现在 3d chunk`,
      );
      return null;
    }
    return variant.value === undefined ? { ...base } : { ...base, variant: variant.value };
  },
  halfSpan: (def) => obstacleDepth(def) / 2,
  passAction: () => 'jump',
  lanes: (def) => [def.lane],
  create(def, id, z) {
    const depth = obstacleDepth(def);
    const box = obstacleBox(
      obstacleX(def.lane),
      z,
      CONFIG.obstacle.pillarWidth,
      pillarHeight(def),
      depth,
      CONFIG.world.groundY,
    );
    return createStaticObstacle({
      id,
      def,
      kind: 'pillar',
      lane: def.lane,
      z,
      depth,
      boxes: [
        { layer: 'world', box },
        { layer: 'hazard', box },
      ],
    });
  },
};

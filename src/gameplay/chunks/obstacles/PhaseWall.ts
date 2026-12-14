import { CONFIG } from '../../../app/config';
import type { DimensionMode } from '../../../core/collision/layers';
import type { Aabb } from '../../../core/collision/shapes';
import type { ChunkObstacleDef, ObstacleVariant } from '../ChunkTypes';
import { obstacleBox, obstacleDepth, obstacleWidth, obstacleX } from '../obstacleGeometry';
import { readEnum } from './obstacleParams';
import type { CollisionSink, ObstacleDefinition, ObstacleRuntime } from './ObstacleTypes';

export const PHASE_WALL_VARIANTS = ['lower', 'upper'] as const;
export type PhaseWallVariant = (typeof PHASE_WALL_VARIANTS)[number];

export interface PhaseWallBand {
  readonly bottom: number;
  readonly top: number;
}

/** 下带 0–lowerTop（必须跳过），上带 upperBottom–upperTop（必须滑铲） */
export function phaseWallBand(variant: PhaseWallVariant): PhaseWallBand {
  const { lowerTop, upperBottom, upperTop } = CONFIG.obstacle.phaseWall;
  return variant === 'upper'
    ? { bottom: upperBottom, top: upperTop }
    : { bottom: CONFIG.world.groundY, top: lowerTop };
}

export function phaseWallVariant(def: ChunkObstacleDef): PhaseWallVariant {
  return def.variant === 'upper' ? 'upper' : 'lower';
}

/**
 * 相位墙（附录 A3）：只在自己的维度里是实体（phase2d / phase3d 层），撞上即失败。
 * 下带必须跳过、上带必须滑铲；3D 下只占 1–2 条车道时还可以变道绕开。
 * 墙的相位必须与所在 chunk 的维度一致：玩家在 chunk 里始终处于该维度，异相位的墙只会是永远穿得过的幻影。
 */
export const PhaseWall: ObstacleDefinition = {
  type: 'phase_wall',
  laneMode: 'optional',
  params: ['variant', 'phase'],
  parseParams(entry, base, context) {
    const variant = readEnum(entry, 'variant', PHASE_WALL_VARIANTS, context);
    const phase = readEnum<DimensionMode>(entry, 'phase', ['2d', '3d'], context);
    if (!variant.ok || !phase.ok) return null;
    if (phase.value === undefined) {
      context.errors.push(`${context.field}.phase 相位墙必须写明相位 "2d" / "3d"`);
      return null;
    }
    if (context.dimension !== 'safe' && phase.value !== context.dimension) {
      context.errors.push(
        `${context.field}.phase 相位墙的相位 "${phase.value}" 必须与 chunk 维度 "${context.dimension}" 一致`,
      );
      return null;
    }
    const result: { variant?: ObstacleVariant; phase: DimensionMode } = { phase: phase.value };
    if (variant.value !== undefined) result.variant = variant.value;
    return { ...base, ...result };
  },
  halfSpan: (def) => obstacleDepth(def) / 2,
  passAction: (def) => (phaseWallVariant(def) === 'upper' ? 'slide' : 'jump'),
  lanes: (def) => [def.lane],
  create(def, id, z): ObstacleRuntime {
    const depth = obstacleDepth(def);
    const band = phaseWallBand(phaseWallVariant(def));
    const box: Aabb = obstacleBox(
      obstacleX(def.lane),
      z,
      obstacleWidth(def.lane),
      band.top - band.bottom,
      depth,
      band.bottom,
    );
    const phase: DimensionMode = def.phase === '2d' ? '2d' : '3d';
    return {
      id,
      def,
      kind: 'phase_wall',
      lane: def.lane,
      z,
      depth,
      start: z - depth / 2,
      end: z + depth / 2,
      step(): void {},
      collect(sink: CollisionSink, mode: DimensionMode): void {
        if (mode !== phase) return;
        sink.push(phase === '2d' ? 'phase2d' : 'phase3d', box, id);
        sink.push('hazard', box, id);
      },
      isGroundMissing(): boolean {
        return false;
      },
    };
  },
};

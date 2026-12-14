import { CONFIG } from '../../../app/config';
import type { Aabb } from '../../../core/collision/shapes';
import { lerp } from '../../../core/math';
import { laneCenterAt } from '../../LaneSystem';
import type { ChunkObstacleDef } from '../ChunkTypes';
import { obstacleBox, obstacleDepth } from '../obstacleGeometry';
import { readEnum, readInteger, readNumber } from './obstacleParams';
import type { CollisionSink, ObstacleDefinition, ObstacleRuntime } from './ObstacleTypes';

export const MOVING_BLOCK_VARIANTS = ['low', 'high'] as const;
export type MovingBlockVariant = (typeof MOVING_BLOCK_VARIANTS)[number];

export function movingBlockVariant(def: ChunkObstacleDef): MovingBlockVariant {
  return def.variant === 'high' ? 'high' : 'low';
}

/** 横移到的另一条车道：缺省往中道移，中道往 0 号道移 */
export function movingBlockLaneTo(def: ChunkObstacleDef): number {
  if (def.laneTo !== undefined) return def.laneTo;
  return def.lane === 1 ? 0 : 1;
}

/** 移动块在 time 时刻的相对中心线 x：两条车道之间按余弦缓动来回；纯函数 */
export function movingBlockXAt(def: ChunkObstacleDef, time: number): number {
  const period = def.period ?? CONFIG.obstacle.movingBlock.period;
  const phaseOffset = def.phaseOffset ?? 0;
  const t = 0.5 - 0.5 * Math.cos(2 * Math.PI * (time / period + phaseOffset));
  return lerp(laneCenterAt(def.lane ?? 1), laneCenterAt(movingBlockLaneTo(def)), t);
}

/** low：贴地实体块（可跳）；high：下沿 highBottom 的悬空块（只能滑铲） */
function blockBox(def: ChunkObstacleDef, x: number, z: number): Aabb {
  const { width, height, highBottom } = CONFIG.obstacle.movingBlock;
  const bottom = movingBlockVariant(def) === 'high' ? highBottom : CONFIG.world.groundY;
  return obstacleBox(x, z, width, height, obstacleDepth(def), bottom);
}

/**
 * 移动块（附录 A5）：world 实体 + hazard，在两条车道之间来回横移，撞上即失败。
 * low 跳过、high 滑铲；3D 下还可以预判它当前所在的车道变道绕开。
 * 2D 投影后恒在中道、始终会撞上，只能跳 / 滑。
 */
export const MovingBlock: ObstacleDefinition = {
  type: 'moving_block',
  laneMode: 'required',
  params: ['variant', 'period', 'phaseOffset', 'laneTo'],
  parseParams(entry, base, context) {
    const variant = readEnum(entry, 'variant', MOVING_BLOCK_VARIANTS, context);
    const period = readNumber(entry, 'period', context, { min: 1, max: 6 });
    const phaseOffset = readNumber(entry, 'phaseOffset', context, { min: 0, max: 1 });
    const laneTo = readInteger(entry, 'laneTo', context, {
      min: 0,
      max: CONFIG.world.laneCenters.length - 1,
    });
    if (!variant.ok || !period.ok || !phaseOffset.ok || !laneTo.ok) return null;
    if (laneTo.value !== undefined && laneTo.value === base.lane) {
      context.errors.push(`${context.field}.laneTo 必须与 lane 不同`);
      return null;
    }
    return {
      ...base,
      ...(variant.value === undefined ? {} : { variant: variant.value }),
      ...(period.value === undefined ? {} : { period: period.value }),
      ...(phaseOffset.value === undefined ? {} : { phaseOffset: phaseOffset.value }),
      ...(laneTo.value === undefined ? {} : { laneTo: laneTo.value }),
    };
  },
  halfSpan: (def) => obstacleDepth(def) / 2,
  passAction: (def) => (movingBlockVariant(def) === 'high' ? 'slide' : 'jump'),
  lanes: (def) => [def.lane, movingBlockLaneTo(def)],
  create(def, id, z) {
    return new MovingBlockObstacle(def, id, z, def.lane);
  },
};

export class MovingBlockObstacle implements ObstacleRuntime {
  /** 当前相对中心线的 x（表现层读取） */
  public x: number;
  public readonly kind = 'moving_block';
  public readonly depth: number;
  public readonly start: number;
  public readonly end: number;

  constructor(
    public readonly def: ChunkObstacleDef,
    public readonly id: number,
    public readonly z: number,
    public readonly lane: number | null,
  ) {
    this.depth = obstacleDepth(def);
    this.start = z - this.depth / 2;
    this.end = z + this.depth / 2;
    this.x = movingBlockXAt(def, 0);
  }

  step(_dt: number, time: number): void {
    this.x = movingBlockXAt(this.def, time);
  }

  collect(sink: CollisionSink): void {
    const box = blockBox(this.def, this.x, this.z);
    sink.push('world', box, this.id);
    sink.push('hazard', box, this.id);
  }

  isGroundMissing(): boolean {
    return false;
  }
}

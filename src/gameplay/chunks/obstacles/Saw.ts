import { CONFIG } from '../../../app/config';
import type { Aabb } from '../../../core/collision/shapes';
import { maxJumpHeight } from '../../jumpMetrics';
import type { ChunkObstacleDef } from '../ChunkTypes';
import { obstacleDepth, obstacleX } from '../obstacleGeometry';
import { readNumber } from './obstacleParams';
import type { CollisionSink, ObstacleDefinition, ObstacleRuntime } from './ObstacleTypes';

export interface SawParams {
  readonly pivotHeight: number;
  readonly armLength: number;
  /** 摆幅（弧度） */
  readonly amplitude: number;
  readonly period: number;
  readonly bladeRadius: number;
  /** 锯片沿 x 的厚度（m） */
  readonly bladeThickness: number;
  readonly phaseOffset: number;
}

export function resolveSawParams(def: ChunkObstacleDef): SawParams {
  const { saw } = CONFIG.obstacle;
  return {
    pivotHeight: def.pivotHeight ?? saw.pivotHeight,
    armLength: def.armLength ?? saw.armLength,
    amplitude: ((def.amplitudeDeg ?? saw.amplitudeDeg) * Math.PI) / 180,
    period: def.period ?? saw.period,
    bladeRadius: def.bladeRadius ?? saw.bladeRadius,
    bladeThickness: saw.bladeThickness,
    phaseOffset: def.phaseOffset ?? 0,
  };
}

/** 摆角（弧度）：从竖直向下量起，正值朝 +Z；纯函数，碰撞 / 表现 / 求解共用 */
export function sawAngleAt(params: SawParams, time: number): number {
  return params.amplitude * Math.sin(2 * Math.PI * (time / params.period + params.phaseOffset));
}

/** 锯片中心相对「障碍中心 z、地面」的位置 */
export function sawBladeCenter(params: SawParams, angle: number): { y: number; z: number } {
  return {
    y: params.pivotHeight - params.armLength * Math.cos(angle),
    z: params.armLength * Math.sin(angle),
  };
}

/** 沿 z 的占位半长：摆臂水平投影 + 锯片半径 */
export function sawHalfSpan(params: SawParams): number {
  return params.armLength * Math.sin(params.amplitude) + params.bladeRadius;
}

/**
 * 锯片判定盒：圆盘在 Z-Y 平面上的内接正方形（z 半宽 = 半径 / √2，y 取圆盘全高）。
 * 与圆盘相比只在该半宽附近偏保守（≤ 2cm），避免外接正方形在圆盘四角产生「没碰到却受击」。
 */
export function sawBladeBox(params: SawParams, laneX: number, z: number, angle: number): Aabb {
  const center = sawBladeCenter(params, angle);
  const halfZ = params.bladeRadius / Math.SQRT2;
  const halfX = params.bladeThickness / 2;
  return {
    minX: laneX - halfX,
    maxX: laneX + halfX,
    minY: center.y - params.bladeRadius,
    maxY: center.y + params.bladeRadius,
    minZ: z + center.z - halfZ,
    maxZ: z + center.z + halfZ,
  };
}

/**
 * 摆锤锯（附录 A5）：摆动平面为沿前进方向的 Z-Y 平面，轻障碍，碰到触发 Stumble。
 * - 2D 解法：等锯片摆到左右高点时滑铲通过（站姿任何时刻都过不去）；
 * - 3D 解法：变道离开它所在的车道；与相位无关的兜底解法是二段跳越过（校验器保证锯片最高点低于二段跳高度）。
 */
export const Saw: ObstacleDefinition = {
  type: 'saw',
  laneMode: 'required',
  params: ['pivotHeight', 'armLength', 'amplitudeDeg', 'period', 'bladeRadius', 'phaseOffset'],
  parseParams(entry, base, context) {
    const pivotHeight = readNumber(entry, 'pivotHeight', context, { min: 2, max: 5.5 });
    const armLength = readNumber(entry, 'armLength', context, { min: 1, max: 6 });
    const amplitudeDeg = readNumber(entry, 'amplitudeDeg', context, { min: 10, max: 80 });
    const period = readNumber(entry, 'period', context, { min: 1, max: 6 });
    const bladeRadius = readNumber(entry, 'bladeRadius', context, { min: 0.15, max: 0.6 });
    const phaseOffset = readNumber(entry, 'phaseOffset', context, { min: 0, max: 1 });
    if (
      !pivotHeight.ok ||
      !armLength.ok ||
      !amplitudeDeg.ok ||
      !period.ok ||
      !bladeRadius.ok ||
      !phaseOffset.ok
    ) {
      return null;
    }

    const def: ChunkObstacleDef = {
      ...base,
      ...(pivotHeight.value === undefined ? {} : { pivotHeight: pivotHeight.value }),
      ...(armLength.value === undefined ? {} : { armLength: armLength.value }),
      ...(amplitudeDeg.value === undefined ? {} : { amplitudeDeg: amplitudeDeg.value }),
      ...(period.value === undefined ? {} : { period: period.value }),
      ...(bladeRadius.value === undefined ? {} : { bladeRadius: bladeRadius.value }),
      ...(phaseOffset.value === undefined ? {} : { phaseOffset: phaseOffset.value }),
    };
    const params = resolveSawParams(def);
    const lowest = params.pivotHeight - params.armLength - params.bladeRadius;
    const highBottom =
      params.pivotHeight - params.armLength * Math.cos(params.amplitude) - params.bladeRadius;
    const highTop = highBottom + 2 * params.bladeRadius;
    if (lowest < 0.3) {
      context.errors.push(
        `${context.field} 锯片最低点 ${lowest.toFixed(3)}m 会扫到地面（需 ≥ 0.3m）`,
      );
      return null;
    }
    if (highBottom > CONFIG.player.standHeight - 0.1) {
      context.errors.push(
        `${context.field} 锯片在高点时下沿 ${highBottom.toFixed(3)}m 过高，站立也能通过（需 ≤ ${(CONFIG.player.standHeight - 0.1).toFixed(2)}m）`,
      );
      return null;
    }
    if (highBottom < CONFIG.player.slideHeight + 0.3) {
      context.errors.push(
        `${context.field} 锯片在高点时下沿 ${highBottom.toFixed(3)}m 过低，滑铲也过不去（需 ≥ ${(CONFIG.player.slideHeight + 0.3).toFixed(2)}m）`,
      );
      return null;
    }
    if (highTop > maxJumpHeight() - 0.5) {
      context.errors.push(
        `${context.field} 锯片最高点 ${highTop.toFixed(3)}m 超过二段跳可越过的高度 ${(maxJumpHeight() - 0.5).toFixed(2)}m`,
      );
      return null;
    }
    return def;
  },
  halfSpan: (def) => sawHalfSpan(resolveSawParams(def)),
  passAction: () => 'slide',
  lanes: (def) => [def.lane],
  create(def, id, z) {
    return new SawObstacle(def, id, z, def.lane);
  },
};

export class SawObstacle implements ObstacleRuntime {
  /** 当前摆角（弧度，表现层读取） */
  public angle = 0;
  public readonly kind = 'saw';
  public readonly depth: number;
  public readonly start: number;
  public readonly end: number;
  public readonly params: SawParams;
  private readonly laneX: number;

  constructor(
    public readonly def: ChunkObstacleDef,
    public readonly id: number,
    public readonly z: number,
    public readonly lane: number | null,
  ) {
    this.depth = obstacleDepth(def);
    this.params = resolveSawParams(def);
    this.laneX = obstacleX(def.lane);
    const half = sawHalfSpan(this.params);
    this.start = z - half;
    this.end = z + half;
  }

  step(_dt: number, time: number): void {
    this.angle = sawAngleAt(this.params, time);
  }

  collect(sink: CollisionSink): void {
    sink.push('hazard', sawBladeBox(this.params, this.laneX, this.z, this.angle), this.id);
  }

  isGroundMissing(): boolean {
    return false;
  }
}

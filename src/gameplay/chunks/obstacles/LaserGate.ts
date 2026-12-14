import { CONFIG } from '../../../app/config';
import type { Aabb } from '../../../core/collision/shapes';
import type { ChunkObstacleDef } from '../ChunkTypes';
import { obstacleBox, obstacleDepth, obstacleWidth, obstacleX } from '../obstacleGeometry';
import { readNumber } from './obstacleParams';
import type { CollisionSink, ObstacleDefinition, ObstacleRuntime } from './ObstacleTypes';

export interface LaserGateParams {
  /** 周期（s）；null = 常亮 */
  readonly period: number | null;
  /** 周期内点亮占比 0–1 */
  readonly onRatio: number;
  /** 周期相位 0–1 */
  readonly phaseOffset: number;
}

export function resolveLaserGateParams(def: ChunkObstacleDef): LaserGateParams {
  return {
    period: def.period ?? null,
    onRatio: def.onRatio ?? CONFIG.obstacle.laser.onRatio,
    phaseOffset: def.phaseOffset ?? 0,
  };
}

export interface LaserGateState {
  readonly on: boolean;
  /** 即将点亮（点亮前 warnLead 秒内闪烁预警） */
  readonly warn: boolean;
}

/** 激光门在 time 时刻的状态：纯函数，碰撞、表现与求解共用 */
export function laserGateStateAt(params: LaserGateParams, time: number): LaserGateState {
  if (params.period === null) return { on: true, warn: false };
  const cycle = (((time / params.period + params.phaseOffset) % 1) + 1) % 1;
  const on = cycle < params.onRatio;
  const warnLead = CONFIG.obstacle.laser.warnLead / params.period;
  return { on, warn: !on && cycle >= 1 - warnLead };
}

/**
 * 激光门：光束位于 y ∈ [laser.bottom, laser.bottom + laser.height]，轻障碍，碰到触发 Stumble。
 * 滑铲（0.9m）可通过；周期激光熄灭时可以直接跑过。lane 为 null 时横跨整条赛道。
 */
export const LaserGate: ObstacleDefinition = {
  type: 'laser_gate',
  laneMode: 'optional',
  params: ['period', 'onRatio', 'phaseOffset'],
  parseParams(entry, base, context) {
    const period = readNumber(entry, 'period', context, { min: 1, max: 6 });
    const onRatio = readNumber(entry, 'onRatio', context, { min: 0.1, max: 0.9 });
    const phaseOffset = readNumber(entry, 'phaseOffset', context, { min: 0, max: 1 });
    if (!period.ok || !onRatio.ok || !phaseOffset.ok) return null;
    return {
      ...base,
      ...(period.value === undefined ? {} : { period: period.value }),
      ...(onRatio.value === undefined ? {} : { onRatio: onRatio.value }),
      ...(phaseOffset.value === undefined ? {} : { phaseOffset: phaseOffset.value }),
    };
  },
  halfSpan: (def) => obstacleDepth(def) / 2,
  passAction: () => 'slide',
  lanes: (def) => [def.lane],
  create(def, id, z) {
    return new LaserGateObstacle(def, id, z);
  },
};

export class LaserGateObstacle implements ObstacleRuntime {
  /** 光束当前是否点亮（表现层读取） */
  public on = true;
  /** 即将点亮：表现层闪烁预警 */
  public warn = false;
  public readonly kind = 'laser_gate';
  public readonly lane: number | null;
  public readonly depth: number;
  public readonly start: number;
  public readonly end: number;
  private readonly params: LaserGateParams;
  private readonly box: Aabb;

  constructor(
    public readonly def: ChunkObstacleDef,
    public readonly id: number,
    public readonly z: number,
  ) {
    const depth = obstacleDepth(def);
    this.lane = def.lane;
    this.depth = depth;
    this.start = z - depth / 2;
    this.end = z + depth / 2;
    this.params = resolveLaserGateParams(def);
    this.box = obstacleBox(
      obstacleX(def.lane),
      z,
      obstacleWidth(def.lane),
      CONFIG.obstacle.laser.height,
      depth,
      CONFIG.obstacle.laser.bottom,
    );
  }

  step(_dt: number, time: number): void {
    const state = laserGateStateAt(this.params, time);
    this.on = state.on;
    this.warn = state.warn;
  }

  collect(sink: CollisionSink): void {
    if (this.on) sink.push('hazard', this.box, this.id);
  }

  isGroundMissing(): boolean {
    return false;
  }
}

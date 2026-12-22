import { CONFIG } from '../../app/config';
import type { CollisionLayerName } from '../../core/collision/layers';
import { createAabb, type Aabb } from '../../core/collision/shapes';
import { laneCenterAt } from '../LaneSystem';
import type { ChunkObstacleDef, ObstacleKind } from './ChunkTypes';
import type { CollisionSink, ObstacleRuntime } from './obstacles/ObstacleTypes';

/**
 * 障碍几何的公共部分：厚度、宽度、2D 投影与静态障碍实例。
 * 坐标是路径相对坐标：x 是相对中心线的车道偏移，z 是世界前进轴。
 */

/** 障碍沿 z 的厚度（m）；缺省取配置默认值 */
export function obstacleDepth(obstacle: ChunkObstacleDef): number {
  return obstacle.depth ?? CONFIG.obstacle.depth[obstacle.type];
}

/** 车道序号 → 相对中心线的 x；null（横跨整条赛道）为 0 */
export function obstacleX(lane: number | null): number {
  return lane === null ? 0 : laneCenterAt(lane);
}

/** 障碍宽度：全宽取赛道宽，占道取车道宽 */
export function obstacleWidth(lane: number | null): number {
  return lane === null ? CONFIG.world.trackWidth : CONFIG.world.laneWidth;
}

/** 2D 投影：全宽障碍保持原样；车道障碍把 x 收到中央车道宽（碰撞与显示共用） */
export function projectBox2d(box: Aabb): Aabb {
  const width = box.maxX - box.minX;
  if (width >= CONFIG.world.trackWidth - 0.01) return box;
  const half = CONFIG.world.laneWidth / 2;
  return { ...box, minX: -half, maxX: half };
}

/** 以中心 x / z、底边 y 创建障碍盒 */
export function obstacleBox(
  x: number,
  z: number,
  width: number,
  height: number,
  depth: number,
  bottomY: number,
): Aabb {
  return createAabb(x, z, width, height, depth, bottomY);
}

export interface StaticBox {
  readonly layer: CollisionLayerName;
  readonly box: Aabb;
}

export interface StaticObstacleInit {
  readonly id: number;
  readonly def: ChunkObstacleDef;
  readonly kind: ObstacleKind;
  readonly lane: number | null;
  readonly z: number;
  readonly depth: number;
  /** 沿 z 的占位半长（m）；缺省 = 厚度 / 2 */
  readonly halfSpan?: number;
  readonly boxes: readonly StaticBox[];
  readonly lethal?: readonly Aabb[];
  /** 高台顶面支撑盒（maxY = 可站立高度），由收集器单独存放 */
  readonly platformTops?: readonly Aabb[];
}

/** 静态障碍：盒在创建时算好，之后不再变化（2D 投影与相位层激活由收集器处理） */
export function createStaticObstacle(init: StaticObstacleInit): ObstacleRuntime {
  const half = init.halfSpan ?? init.depth / 2;
  const lethal = init.lethal ?? [];
  return {
    id: init.id,
    def: init.def,
    kind: init.kind,
    lane: init.lane,
    z: init.z,
    depth: init.depth,
    start: init.z - half,
    end: init.z + half,
    step(): void {},
    collect(sink: CollisionSink): void {
      for (const item of init.boxes) sink.push(item.layer, item.box, init.id);
      for (const box of lethal) sink.pushLethal(box, init.id);
      for (const box of init.platformTops ?? []) sink.pushPlatformTop?.(box, init.id);
    },
    isGroundMissing(): boolean {
      return false;
    },
  };
}

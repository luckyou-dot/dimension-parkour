import { CONFIG } from '../../app/config';
import {
  COLLISION_MATRIX,
  type CollisionLayerBox,
  type CollisionLayerName,
} from '../../core/collision/layers';
import { createAabb, type Aabb } from '../../core/collision/shapes';
import { laneCenterAt } from '../LaneSystem';
import type { ChunkObstacleDef } from './ChunkTypes';

/** 障碍的碰撞盒（带层标记）与致命盒；断崖没有盒，只有地面缺口 */
export interface ObstacleCollision {
  readonly boxes: readonly CollisionLayerBox[];
  readonly lethal: readonly Aabb[];
}

export function obstacleDepth(obstacle: ChunkObstacleDef): number {
  return obstacle.depth ?? CONFIG.obstacle.depth[obstacle.type];
}

/**
 * 障碍碰撞（坐标为路径相对坐标：x 是相对中心线的车道偏移，z 是世界前进轴）：
 * - 三车道低梁：world（实体 + 头顶阻挡）+ lethal，只能滑铲通过；
 * - 立柱：world（实体阻挡）+ hazard，接触即失败；
 * - 细铁架 / 护栏杆：hazard，接触触发 Stumble，不阻挡；
 * - 断崖：没有地面。
 */
export function buildObstacleCollision(obstacle: ChunkObstacleDef, z: number): ObstacleCollision {
  const depth = obstacleDepth(obstacle);
  if (obstacle.type === 'gap') {
    return { boxes: [], lethal: [] };
  }

  const laneX = obstacle.lane === null ? 0 : laneCenterAt(obstacle.lane);
  if (obstacle.type === 'low_bar') {
    const aabb = createAabb(
      0,
      z,
      CONFIG.world.trackWidth,
      CONFIG.obstacle.lowBarHeight,
      depth,
      CONFIG.obstacle.lowBarBottom,
    );
    return { boxes: [withLayer(aabb, 'world')], lethal: [aabb] };
  }
  if (obstacle.type === 'pillar') {
    const aabb = createAabb(
      laneX,
      z,
      CONFIG.obstacle.pillarWidth,
      CONFIG.obstacle.pillarHeight,
      depth,
      CONFIG.world.groundY,
    );
    return { boxes: [withLayer(aabb, 'world'), withLayer(aabb, 'hazard')], lethal: [] };
  }
  if (obstacle.type === 'iron_frame') {
    const aabb = createAabb(
      laneX,
      z,
      CONFIG.obstacle.ironFrameWidth,
      CONFIG.obstacle.ironFrameHeight,
      depth,
      CONFIG.world.groundY,
    );
    return { boxes: [withLayer(aabb, 'hazard')], lethal: [] };
  }
  const aabb = createAabb(
    laneX,
    z,
    CONFIG.obstacle.guardrailWidth,
    CONFIG.obstacle.guardrailHeight,
    depth,
    CONFIG.obstacle.guardrailBottom,
  );
  return { boxes: [withLayer(aabb, 'hazard')], lethal: [] };
}

/** 2D 投影：全宽障碍保持原样；车道障碍把 x 收到中央车道宽（碰撞与显示共用） */
export function projectBox2d(box: CollisionLayerBox): CollisionLayerBox {
  const width = box.maxX - box.minX;
  if (width >= CONFIG.world.trackWidth - 0.01) return box;
  const half = CONFIG.world.laneWidth / 2;
  return { ...box, minX: -half, maxX: half };
}

export function splitByLayer(boxes: readonly CollisionLayerBox[]): {
  solids: Aabb[];
  hazards: Aabb[];
} {
  return {
    solids: boxes.filter((box) => COLLISION_MATRIX[box.layer].blocking),
    hazards: boxes.filter((box) => COLLISION_MATRIX[box.layer].hazard),
  };
}

export function withLayer(aabb: Aabb, layer: CollisionLayerName): CollisionLayerBox {
  return { ...aabb, layer };
}

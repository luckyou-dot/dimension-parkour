import { CONFIG } from '../../../app/config';
import type { ChunkObstacleDef } from '../ChunkTypes';
import { createStaticObstacle, obstacleBox, obstacleDepth } from '../obstacleGeometry';
import type { ObstacleDefinition } from './ObstacleTypes';

/**
 * 三车道低梁：world 实体 + 致命盒。撞上即失败（「撞上障碍」），只能滑铲通过；
 * 跳跃中整体高于梁顶时算干净跳过。
 */
export const LowBar: ObstacleDefinition = {
  type: 'low_bar',
  laneMode: 'null',
  params: [],
  parseParams(_entry, base) {
    return { ...base };
  },
  halfSpan: (def) => obstacleDepth(def) / 2,
  passAction: () => 'slide',
  lanes: () => [null],
  create(def: ChunkObstacleDef, id, z) {
    const depth = obstacleDepth(def);
    const box = obstacleBox(
      0,
      z,
      CONFIG.world.trackWidth,
      CONFIG.obstacle.lowBarHeight,
      depth,
      CONFIG.obstacle.lowBarBottom,
    );
    return createStaticObstacle({
      id,
      def,
      kind: 'low_bar',
      lane: null,
      z,
      depth,
      boxes: [{ layer: 'world', box }],
      lethal: [box],
    });
  },
};

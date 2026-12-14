import { CONFIG } from '../../../app/config';
import {
  createStaticObstacle,
  obstacleBox,
  obstacleDepth,
  obstacleWidth,
  obstacleX,
} from '../obstacleGeometry';
import type { ObstacleDefinition } from './ObstacleTypes';

/** 地刺：贴地矮刺，轻障碍，碰到触发 Stumble，不阻挡；可跳过或变道。lane 为 null 时横跨整条赛道 */
export const Spike: ObstacleDefinition = {
  type: 'spike',
  laneMode: 'optional',
  params: [],
  parseParams(_entry, base) {
    return { ...base };
  },
  halfSpan: (def) => obstacleDepth(def) / 2,
  passAction: () => 'jump',
  lanes: (def) => [def.lane],
  create(def, id, z) {
    const depth = obstacleDepth(def);
    const box = obstacleBox(
      obstacleX(def.lane),
      z,
      obstacleWidth(def.lane),
      CONFIG.obstacle.spikeHeight,
      depth,
      CONFIG.world.groundY,
    );
    return createStaticObstacle({
      id,
      def,
      kind: 'spike',
      lane: def.lane,
      z,
      depth,
      boxes: [{ layer: 'hazard', box }],
    });
  },
};

import { CONFIG } from '../../../app/config';
import { createStaticObstacle, obstacleBox, obstacleDepth, obstacleX } from '../obstacleGeometry';
import type { ObstacleDefinition } from './ObstacleTypes';

/** 细铁架：窄而高的轻障碍，碰到触发 Stumble，不阻挡前进；可跳过或变道 */
export const IronFrame: ObstacleDefinition = {
  type: 'iron_frame',
  laneMode: 'required',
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
      CONFIG.obstacle.ironFrameWidth,
      CONFIG.obstacle.ironFrameHeight,
      depth,
      CONFIG.world.groundY,
    );
    return createStaticObstacle({
      id,
      def,
      kind: 'iron_frame',
      lane: def.lane,
      z,
      depth,
      boxes: [{ layer: 'hazard', box }],
    });
  },
};

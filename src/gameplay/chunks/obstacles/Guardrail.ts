import { CONFIG } from '../../../app/config';
import { createStaticObstacle, obstacleBox, obstacleDepth, obstacleX } from '../obstacleGeometry';
import type { ObstacleDefinition } from './ObstacleTypes';

/** 车道护栏杆：离地低横杆，轻障碍，碰到触发 Stumble，不阻挡前进；可跳过或变道 */
export const Guardrail: ObstacleDefinition = {
  type: 'guardrail',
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
      CONFIG.obstacle.guardrailWidth,
      CONFIG.obstacle.guardrailHeight,
      depth,
      CONFIG.obstacle.guardrailBottom,
    );
    return createStaticObstacle({
      id,
      def,
      kind: 'guardrail',
      lane: def.lane,
      z,
      depth,
      boxes: [{ layer: 'hazard', box }],
    });
  },
};

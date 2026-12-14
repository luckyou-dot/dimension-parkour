import { CONFIG } from '../../../app/config';
import {
  createStaticObstacle,
  obstacleBox,
  obstacleDepth,
  obstacleWidth,
  obstacleX,
} from '../obstacleGeometry';
import type { ObstacleDefinition } from './ObstacleTypes';

/** 弹跳板厚度（m）：只有贴地的薄触发区 */
const PAD_HEIGHT = 0.2;

/**
 * 弹跳板（附录 A17）：trigger 层，踩上后固定弹到 `jumpPad.height`（4m）。
 * 不是障碍：飞行约 11.4m，落地点之后 `jumpPad.landingClearance` 内不能有障碍（由校验器保证）。
 */
export const JumpPad: ObstacleDefinition = {
  type: 'jump_pad',
  laneMode: 'optional',
  params: [],
  parseParams(_entry, base) {
    return { ...base };
  },
  halfSpan: (def) => obstacleDepth(def) / 2,
  passAction: () => 'pad',
  lanes: (def) => [def.lane],
  create(def, id, z) {
    const depth = obstacleDepth(def);
    const box = obstacleBox(
      obstacleX(def.lane),
      z,
      obstacleWidth(def.lane),
      PAD_HEIGHT,
      depth,
      CONFIG.world.groundY,
    );
    return createStaticObstacle({
      id,
      def,
      kind: 'jump_pad',
      lane: def.lane,
      z,
      depth,
      boxes: [{ layer: 'trigger', box }],
    });
  },
};

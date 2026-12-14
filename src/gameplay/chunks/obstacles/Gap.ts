import { CONFIG } from '../../../app/config';
import { obstacleDepth } from '../obstacleGeometry';
import type { CollisionSink, ObstacleDefinition, ObstacleRuntime } from './ObstacleTypes';

/** 断崖：没有碰撞盒，只有地面缺口；掉下去即失败。长度受 `obstacle.maxGapLength` 限制 */
export const Gap: ObstacleDefinition = {
  type: 'gap',
  laneMode: 'null',
  params: [],
  parseParams(_entry, base, context) {
    const depth = base.depth ?? CONFIG.obstacle.depth.gap;
    if (depth > CONFIG.obstacle.maxGapLength) {
      context.errors.push(
        `${context.field}.depth 断崖长度 ${depth}m 超过单跳可越过上限 ${CONFIG.obstacle.maxGapLength}m`,
      );
      return null;
    }
    return { ...base };
  },
  halfSpan: (def) => obstacleDepth(def) / 2,
  passAction: () => 'jump',
  lanes: () => [null],
  create(def, id, z): ObstacleRuntime {
    const depth = obstacleDepth(def);
    const start = z - depth / 2;
    const end = z + depth / 2;
    return {
      id,
      def,
      kind: 'gap',
      lane: null,
      z,
      depth,
      start,
      end,
      step(): void {},
      collect(_sink: CollisionSink): void {},
      isGroundMissing(probeZ: number): boolean {
        return probeZ >= start && probeZ <= end;
      },
    };
  },
};

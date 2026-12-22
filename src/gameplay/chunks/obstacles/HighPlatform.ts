import { CONFIG } from '../../../app/config';
import { createAabb } from '../../../core/collision/shapes';
import { createStaticObstacle, obstacleDepth, obstacleWidth, obstacleX } from '../obstacleGeometry';
import type { ObstacleDefinition } from './ObstacleTypes';

/** 支撑面查询容差（m）：脚底在此容差内高于高台顶面时，视为可落在高台上 */
export const PLATFORM_FEET_TOLERANCE = 0.05;
/** 支撑盒的厚度（m）：只用它的 maxY 与 XZ 投影做地面查询 */
const SUPPORT_LAYER_THICKNESS = 0.02;

/**
 * 高台（2026-12-20 第二十三批；第二十五批改为单跳可登、长度加长）：跳跃平台，可落在上面小跑一段。
 * - 高度：顶面 `highPlatform.topY`（**2.0m**）——首跳脚底最高约 2.204m，**一次跳跃即可落上**；
 *   底面 1.8m 等于站立身高，可从下方直接跑过；
 * - **单向支撑**：台面只提供「从上方落下时接住」的支撑面（不产生实体墙 / 天花板），
 *   下方跑过、下方起跳（含二段跳穿过台面）都不会被挡住，也不会与台面下的地面障碍互相干扰；
 * - 长度：`depth ∈ [minLength, maxLength]`（**14–18m**，11 m/s 约 1.27–1.64s）；
 * - 3D 占用一条车道（lane 必填，只在指定车道上可落）；2D 投影到中道（2D 的随机投放由 `ChunkSpawner` 负责）；
 * - 不是必躲障碍：`passAction = 'none'`，不跳 / 不滑也能从下方通过；从末端跑出后落回地面（下方是断崖才坠落）。
 */
export const HighPlatform: ObstacleDefinition = {
  type: 'high_platform',
  laneMode: 'required',
  params: [],
  parseParams(_entry, base, context) {
    const depth = base.depth ?? CONFIG.obstacle.depth.high_platform;
    const { minLength, maxLength } = CONFIG.obstacle.highPlatform;
    if (depth < minLength || depth > maxLength) {
      context.errors.push(
        `${context.field}.depth 高台长度必须是 ${minLength}–${maxLength}m，当前为 ${depth}m`,
      );
      return null;
    }
    return { ...base };
  },
  halfSpan: (def) => obstacleDepth(def) / 2,
  passAction: () => 'none',
  lanes: (def) => [def.lane],
  create(def, id, z) {
    const depth = obstacleDepth(def);
    const width = obstacleWidth(def.lane);
    const x = obstacleX(def.lane);
    const { topY } = CONFIG.obstacle.highPlatform;
    // 单向支撑：只有支撑盒（maxY = 顶面高度、XZ 投影 = 可站立区域），不推入任何实体 / 危险层。
    // 收集器按当前维度做 2D 投影后保存，供地面查询按脚底高度取多层支撑面。
    const support = createAabb(
      x,
      z,
      width,
      SUPPORT_LAYER_THICKNESS,
      depth,
      topY - SUPPORT_LAYER_THICKNESS,
    );
    return createStaticObstacle({
      id,
      def,
      kind: 'high_platform',
      lane: def.lane,
      z,
      depth,
      boxes: [],
      platformTops: [support],
    });
  },
};

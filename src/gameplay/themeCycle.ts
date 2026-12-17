import { CONFIG } from '../app/config';
import { clamp } from '../core/math';
import type { ChunkDefinition } from './chunks/ChunkTypes';

/** 主题数量：霓虹折纸 / 纸雕白昼 / 水墨宣纸，按距离循环 */
export const THEME_COUNT = 3;

/**
 * 某个前进距离所在的主题序号（0 = 霓虹折纸，1 = 纸雕白昼，2 = 水墨宣纸）：
 * 每 `CONFIG.theme.segmentLength`（800m）换一种，循环；负距离（生成器兜底）按 0 处理。
 * 纯函数、不依赖 three / DOM：玩法侧（chunk 的主题变体参数）与表现侧（ThemeManager / ChunkView）共用。
 */
export function themeIndexAt(distance: number): number {
  if (!Number.isFinite(distance) || distance <= 0) return 0;
  return Math.floor(distance / CONFIG.theme.segmentLength) % THEME_COUNT;
}

/**
 * 主题过渡进度 0..1：进入新主题后经过的时间 / `CONFIG.theme.transitionDuration`（0.5s），
 * 线性推进并钳制；纯函数，过渡状态由 ThemeManager 持有。
 */
export function themeBlendAt(elapsed: number): number {
  if (!Number.isFinite(elapsed) || elapsed <= 0) return 0;
  const blend = elapsed / CONFIG.theme.transitionDuration;
  return blend >= 1 ? 1 : blend;
}

/**
 * 主题变体（P6 第三段）：按 chunk 所属主题改写两个障碍参数，不新增判定类型。
 * - 周期激光：周期按「主题周期 ÷ `obstacle.laser.period`」等比缩放（2.4s → 霓虹 2.4s / 纸雕 3.0s / 水墨 2.0s）；
 *   常亮激光（JSON 没有 `period`）保持常亮。
 * - 崩塌平台：长度按「主题长度 ÷ 默认长度」等比缩放并钳制在 `[crumble.minLength, crumble.maxLength]`
 *   （7.5m → 7.5m / 7.2m / 7.8m），保证不会长到跳不过去。
 *
 * 返回新的 chunk 定义（参数没变时原样返回）；生成器在创建运行时实例之前调用，
 * 所以碰撞、表现、拾取物与无头求解用的是同一份参数。
 */
export function applyThemeVariant(
  definition: ChunkDefinition,
  themeIndex: number,
): ChunkDefinition {
  const variant = CONFIG.theme.variants[themeIndex] ?? CONFIG.theme.variants[0];
  const laserScale = variant.laserPeriod / CONFIG.obstacle.laser.period;
  const crumbleDefault = CONFIG.obstacle.depth.crumble;
  const crumbleScale = variant.crumbleLength / crumbleDefault;
  const { minLength, maxLength } = CONFIG.obstacle.crumble;

  let changed = false;
  const obstacles = definition.obstacles.map((obstacle) => {
    if (obstacle.type === 'laser_gate' && obstacle.period !== undefined) {
      changed = true;
      return { ...obstacle, period: obstacle.period * laserScale };
    }
    if (obstacle.type === 'crumble') {
      changed = true;
      const depth = clamp((obstacle.depth ?? crumbleDefault) * crumbleScale, minLength, maxLength);
      return { ...obstacle, depth };
    }
    return obstacle;
  });
  return changed ? { ...definition, obstacles } : definition;
}

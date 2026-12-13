import { CONFIG } from '../../app/config';

/** 主题数量：霓虹折纸 / 纸雕白昼 / 水墨宣纸，按距离循环 */
export const THEME_COUNT = 3;

/**
 * 某个前进距离所在的主题序号（0 = 霓虹折纸，1 = 纸雕白昼，2 = 水墨宣纸）：
 * 每 `CONFIG.theme.segmentLength`（800m）换一种，循环；负距离（生成器兜底）按 0 处理。
 * 纯函数、不依赖 three / DOM，供 ThemeManager 与 ChunkView 共用。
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

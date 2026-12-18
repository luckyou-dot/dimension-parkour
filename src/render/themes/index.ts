import { PAPER_DAYLIGHT } from './PaperDaylight';
import type { ThemeDefinition } from './types';

/**
 * 主题表：2026-12-17 起只保留「纸雕白昼」（霓虹折纸 / 水墨宣纸两套主题已删除）。
 * `THEMES` 仍保留数组形态，表现层按 `themeAt(0)` 取主题定义。
 */
export const THEMES: readonly [ThemeDefinition] = [PAPER_DAYLIGHT];

/** 取当前（唯一）主题定义 */
export function themeAt(_index = 0): ThemeDefinition {
  return PAPER_DAYLIGHT;
}

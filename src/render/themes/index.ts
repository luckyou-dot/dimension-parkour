import { INK_WASH } from './InkWash';
import { NEON_ORIGAMI } from './NeonOrigami';
import { PAPER_DAYLIGHT } from './PaperDaylight';
import type { ThemeDefinition } from './types';

/** 主题顺序即 `themeIndexAt` 的序号：0 霓虹折纸 → 1 纸雕白昼 → 2 水墨宣纸，循环 */
export const THEMES: readonly [ThemeDefinition, ThemeDefinition, ThemeDefinition] = [
  NEON_ORIGAMI,
  PAPER_DAYLIGHT,
  INK_WASH,
];

/** 按 `themeIndexAt` 的序号取主题定义（序号恒在 0..2；越界时回落首个主题） */
export function themeAt(index: number): ThemeDefinition {
  return THEMES[index] ?? THEMES[0];
}

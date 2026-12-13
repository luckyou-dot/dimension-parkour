import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/app/config';
import { THEMES } from '../../src/render/themes';
import { THEME_COUNT, themeBlendAt, themeIndexAt } from '../../src/render/themes/themeCycle';

/** 相对亮度（sRGB 近似权重），只用于比较两种颜色谁更亮 */
function luminance(hex: number): number {
  const r = ((hex >> 16) & 0xff) / 255;
  const g = ((hex >> 8) & 0xff) / 255;
  const b = (hex & 0xff) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

describe('themeCycle', () => {
  it('三种主题按 800m 分段并循环', () => {
    const L = CONFIG.theme.segmentLength;
    expect(THEME_COUNT).toBe(3);
    expect(L).toBe(800);
    expect(themeIndexAt(0)).toBe(0);
    expect(themeIndexAt(1)).toBe(0);
    expect(themeIndexAt(L - 1)).toBe(0);
    expect(themeIndexAt(L)).toBe(1);
    expect(themeIndexAt(L + 399)).toBe(1);
    expect(themeIndexAt(2 * L)).toBe(2);
    expect(themeIndexAt(3 * L - 1)).toBe(2);
    expect(themeIndexAt(3 * L)).toBe(0);
    expect(themeIndexAt(4 * L)).toBe(1);
    expect(themeIndexAt(5 * L)).toBe(2);
    expect(themeIndexAt(30 * L)).toBe(0);
  });

  it('非法与负距离按起点主题处理', () => {
    expect(themeIndexAt(-1)).toBe(0);
    expect(themeIndexAt(-800)).toBe(0);
    expect(themeIndexAt(Number.NaN)).toBe(0);
    expect(themeIndexAt(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('主题段内的每个 chunk 边界都归属同一主题（边界吸附 chunk 边界）', () => {
    // chunk 长度是 20–40m 的整数倍边界：themeIndexAt(startZ) 在同一段内恒定
    for (let segment = 0; segment < 6; segment += 1) {
      const from = segment * CONFIG.theme.segmentLength;
      for (let startZ = from; startZ < from + CONFIG.theme.segmentLength; startZ += 20) {
        expect(themeIndexAt(startZ)).toBe(segment % THEME_COUNT);
      }
    }
  });

  it('过渡进度在 0.5s 内线性推进到 1 并钳制', () => {
    const duration = CONFIG.theme.transitionDuration;
    expect(duration).toBe(0.5);
    expect(themeBlendAt(0)).toBe(0);
    expect(themeBlendAt(-1)).toBe(0);
    expect(themeBlendAt(Number.NaN)).toBe(0);
    expect(themeBlendAt(duration / 2)).toBeCloseTo(0.5, 9);
    expect(themeBlendAt(duration)).toBe(1);
    expect(themeBlendAt(duration * 10)).toBe(1);
  });

  it('每个主题的 2D 天空色都不比 3D 背景暗（2D 侧视不偏暗）', () => {
    expect(THEMES).toHaveLength(THEME_COUNT);
    for (const theme of THEMES) {
      expect(luminance(theme.palette.sky2d)).toBeGreaterThanOrEqual(
        luminance(theme.palette.background),
      );
    }
  });
});

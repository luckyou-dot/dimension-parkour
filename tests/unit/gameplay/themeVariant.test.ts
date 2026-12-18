import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../../src/app/config';
import { validateChunk } from '../../../src/gameplay/chunks/ChunkValidator';
import { CHUNK_MANIFEST } from '../../../src/gameplay/chunks/data';
import type { ChunkDefinition } from '../../../src/gameplay/chunks/ChunkTypes';
import { applyThemeVariant } from '../../../src/gameplay/themeVariant';
import { THEMES } from '../../../src/render/themes';

/** 相对亮度（sRGB 近似权重），只用于比较颜色明暗 */
function luminance(hex: number): number {
  const r = ((hex >> 16) & 0xff) / 255;
  const g = ((hex >> 8) & 0xff) / 255;
  const b = (hex & 0xff) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

describe('单一主题（纸雕白昼）', () => {
  it('2026-12-17 起只保留纸雕白昼一个主题（霓虹折纸 / 水墨宣纸已删除）', () => {
    expect(THEMES).toHaveLength(1);
    expect(THEMES[0]?.id).toBe('paper');
    expect(THEMES[0]?.label).toBe('纸雕白昼');
    expect(CONFIG.theme.variant.laserPeriod).toBe(3.0);
    expect(CONFIG.theme.variant.crumbleLength).toBe(7.2);
  });

  it('2D 天空色不比 3D 背景暗（2D 侧视不偏暗）', () => {
    const theme = THEMES[0];
    expect(theme).toBeDefined();
    if (theme === undefined) return;
    expect(luminance(theme.palette.sky2d)).toBeGreaterThanOrEqual(
      luminance(theme.palette.background),
    );
  });
});

describe('主题变体（纸雕白昼：激光周期 3.0s / 崩塌平台 7.2m）', () => {
  it('周期激光按纸雕缩放，常亮激光保持常亮，崩塌平台长度取纸雕值且不越界', () => {
    const chunk: ChunkDefinition = {
      id: 'variant-probe',
      dimension: '3d',
      length: 40,
      curve: null,
      obstacles: [
        { type: 'laser_gate', lane: null, z: 5, period: 2.4 },
        { type: 'laser_gate', lane: null, z: 14 },
        { type: 'crumble', lane: null, z: 26 },
      ],
    };
    const laser = (definition: ChunkDefinition): number | undefined =>
      definition.obstacles[0]?.period;
    const steady = (definition: ChunkDefinition): number | undefined =>
      definition.obstacles[1]?.period;
    const crumble = (definition: ChunkDefinition): number | undefined =>
      definition.obstacles[2]?.depth;

    const variant = applyThemeVariant(chunk);
    expect(laser(variant)).toBeCloseTo(3.0, 9);
    expect(steady(variant)).toBeUndefined();
    const depth = crumble(variant) ?? 0;
    expect(depth).toBeCloseTo(7.2, 9);
    expect(depth).toBeGreaterThanOrEqual(CONFIG.obstacle.crumble.minLength);
    expect(depth).toBeLessThanOrEqual(CONFIG.obstacle.crumble.maxLength);
    // 不改入参
    expect(chunk.obstacles[2]?.depth).toBeUndefined();
    expect(chunk.obstacles[0]?.period).toBe(2.4);
  });

  it('变体后的清单 chunk 仍通过规则校验', () => {
    for (const mode of ['3d', '2d'] as const) {
      for (const raw of CHUNK_MANIFEST[mode]) {
        const result = validateChunk(raw);
        if (!result.ok) throw new Error(result.errors.join('；'));
        const variant = applyThemeVariant(result.chunk);
        const revalidated = validateChunk({
          source: `${raw.source}#paper`,
          data: variant,
        });
        expect(revalidated.ok ? [] : revalidated.errors).toEqual([]);
      }
    }
  });
});

import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../../src/app/config';
import {
  hermiteOffset,
  hermiteSlope,
  isStraightCurve,
} from '../../../src/gameplay/chunks/centerline';
import { connectorDefinition } from '../../../src/gameplay/chunks/SafeChunks';

describe('中心线（三次 Hermite）', () => {
  it('端点：偏移 0 → dx，斜率等于入口 / 出口斜率', () => {
    const curve = { dx: 4, entrySlope: 0.1, exitSlope: -0.05 };
    const length = 30;
    expect(hermiteOffset(0, length, curve)).toBeCloseTo(0, 9);
    expect(hermiteOffset(1, length, curve)).toBeCloseTo(curve.dx, 9);
    expect(hermiteSlope(0, length, curve)).toBeCloseTo(curve.entrySlope, 9);
    expect(hermiteSlope(1, length, curve)).toBeCloseTo(curve.exitSlope, 9);
  });

  it('直线曲线：偏移恒为 0、斜率恒为 0', () => {
    const curve = { dx: 0, entrySlope: 0, exitSlope: 0 };
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      expect(hermiteOffset(t, 40, curve)).toBeCloseTo(0, 12);
      expect(hermiteSlope(t, 40, curve)).toBeCloseTo(0, 12);
    }
    expect(isStraightCurve(curve)).toBe(true);
    expect(isStraightCurve(null)).toBe(true);
    expect(isStraightCurve({ dx: 0.5, entrySlope: 0, exitSlope: 0 })).toBe(false);
  });

  it('衔接 chunk：斜率从入口线性降到 0，全程不超过入口斜率', () => {
    const entrySlope = 0.15;
    const definition = connectorDefinition(entrySlope);
    const curve = definition.curve!;
    const length = definition.length;

    expect(curve.exitSlope).toBe(0);
    expect(curve.dx).toBeCloseTo((entrySlope * length) / 2, 12);
    for (let i = 0; i <= 20; i += 1) {
      const t = i / 20;
      expect(hermiteSlope(t, length, curve)).toBeCloseTo(entrySlope * (1 - t), 9);
      expect(Math.abs(hermiteSlope(t, length, curve))).toBeLessThanOrEqual(
        CONFIG.chunk.maxSlope,
      );
    }
  });

  it('入口斜率为 0 时衔接 chunk 退化为安全直线', () => {
    const definition = connectorDefinition(0);
    expect(definition.curve).toBeNull();
    expect(definition.obstacles).toHaveLength(0);
    expect(definition.dimension).toBe('safe');
  });
});

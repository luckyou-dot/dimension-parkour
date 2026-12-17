import { describe, expect, it } from 'vitest';
import { speedDipRatio } from '../../../src/core/easing';

describe('speedDipRatio 缓拍速度曲线', () => {
  const LOW = 0.3;
  const IN = 0.22 / 0.9;
  const OUT = 0.28 / 0.9;

  it('两端速度为 1，中段为 low（缓拍平台）', () => {
    expect(speedDipRatio(0, LOW, IN, OUT)).toBe(1);
    expect(speedDipRatio(1, LOW, IN, OUT)).toBe(1);
    expect(speedDipRatio(0.5, LOW, IN, OUT)).toBeCloseTo(LOW, 12);
  });

  it('缓入段单调下降到平台，缓出段单调回升到 1', () => {
    let previous = 1;
    for (let i = 1; i <= 10; i += 1) {
      const value = speedDipRatio((IN * i) / 10, LOW, IN, OUT);
      expect(value).toBeLessThanOrEqual(previous + 1e-12);
      expect(value).toBeGreaterThanOrEqual(LOW - 1e-12);
      previous = value;
    }
    expect(previous).toBeCloseTo(LOW, 12);

    previous = LOW;
    const outStart = 1 - OUT;
    for (let i = 1; i <= 10; i += 1) {
      const value = speedDipRatio(outStart + (OUT * i) / 10, LOW, IN, OUT);
      expect(value).toBeGreaterThanOrEqual(previous - 1e-12);
      expect(value).toBeLessThanOrEqual(1 + 1e-12);
      previous = value;
    }
    expect(previous).toBeCloseTo(1, 12);
  });

  it('过渡边界连续：不会出现速度跳变', () => {
    expect(speedDipRatio(1e-6, LOW, IN, OUT)).toBeCloseTo(1, 5);
    expect(speedDipRatio(IN - 1e-6, LOW, IN, OUT)).toBeCloseTo(LOW, 5);
    expect(speedDipRatio(1 - OUT + 1e-6, LOW, IN, OUT)).toBeCloseTo(LOW, 5);
    expect(speedDipRatio(1 - 1e-6, LOW, IN, OUT)).toBeCloseTo(1, 5);
  });
});

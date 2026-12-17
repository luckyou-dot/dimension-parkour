import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../../src/app/config';
import { FixedStepAccumulator } from '../../../src/app/GameLoop';

describe('FixedStepAccumulator', () => {
  it('固定步长为 1/60s，单帧 delta 上限为 0.1s', () => {
    expect(CONFIG.loop.fixedDt).toBeCloseTo(1 / 60, 12);
    expect(CONFIG.loop.maxFrameDelta).toBe(0.1);
  });

  it('60fps 帧每帧推进 1 个逻辑步', () => {
    const accumulator = new FixedStepAccumulator();
    expect(accumulator.advance(1 / 60)).toBe(1);
  });

  it('不足一步时返回 0，并把余量累积到下一帧', () => {
    const accumulator = new FixedStepAccumulator();
    expect(accumulator.advance(0.01)).toBe(0);
    expect(accumulator.advance(0.01)).toBe(1);
  });

  it('连续 60 帧（每帧 1/60s）共推进 60 步', () => {
    const accumulator = new FixedStepAccumulator();
    let steps = 0;
    for (let i = 0; i < 60; i += 1) {
      steps += accumulator.advance(1 / 60);
    }
    expect(steps).toBe(60);
  });

  it('超大 delta 被钳制到 0.1s，最多推进 6 步', () => {
    const accumulator = new FixedStepAccumulator();
    expect(accumulator.advance(5)).toBe(6);
  });

  it('负 delta 视为 0', () => {
    const accumulator = new FixedStepAccumulator();
    expect(accumulator.advance(-1)).toBe(0);
    expect(accumulator.alpha).toBe(0);
  });

  it('alpha 是渲染插值系数，取值落在 [0, 1)', () => {
    const accumulator = new FixedStepAccumulator();
    accumulator.advance(0.01);
    expect(accumulator.alpha).toBeGreaterThanOrEqual(0);
    expect(accumulator.alpha).toBeLessThan(1);

    accumulator.advance(1 / 60);
    expect(accumulator.alpha).toBeGreaterThanOrEqual(0);
    expect(accumulator.alpha).toBeLessThan(1);
  });

  it('reset 后余量与 alpha 清零', () => {
    const accumulator = new FixedStepAccumulator();
    accumulator.advance(0.01);
    accumulator.reset();
    expect(accumulator.alpha).toBe(0);
    expect(accumulator.advance(0.01)).toBe(0);
  });
});

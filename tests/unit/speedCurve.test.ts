import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/app/config';
import { RunManager, speedAtDistance, speedRatioAt } from '../../src/gameplay/RunManager';

describe('恒定速度 speedAtDistance', () => {
  it('全程恒定速度（起点与 3000m 处一致）', () => {
    expect(CONFIG.run.speed).toBeGreaterThan(0);
    expect(speedAtDistance(0)).toBeCloseTo(CONFIG.run.speed, 12);
    expect(speedAtDistance(3000)).toBeCloseTo(CONFIG.run.speed, 12);
  });

  it('任意距离（含负距离 / 极远处）都返回同一恒定速度', () => {
    for (const distance of [-100, 0, 1, 250, 500, 1500, 2500, 3000, 100000]) {
      expect(speedAtDistance(distance)).toBeCloseTo(CONFIG.run.speed, 12);
    }
  });
});

describe('速度比例 speedRatioAt（仅用于速度感表现）', () => {
  it('固定参考区间：下界 0，上界 1，中间线性', () => {
    expect(speedRatioAt(CONFIG.run.speedFeelMin)).toBeCloseTo(0, 12);
    expect(speedRatioAt(CONFIG.run.speedFeelMax)).toBeCloseTo(1, 12);
    const mid = (CONFIG.run.speedFeelMin + CONFIG.run.speedFeelMax) / 2;
    expect(speedRatioAt(mid)).toBeCloseTo(0.5, 12);
  });

  it('恒定速度的速度感比例稳定且在 (0, 1) 之间，不会退化为 0', () => {
    const ratio = speedRatioAt(speedAtDistance(1234));
    expect(ratio).toBeGreaterThan(0);
    expect(ratio).toBeLessThan(1);
  });

  it('低于参考下界 / 高于参考上界时钳制到 [0, 1]', () => {
    expect(speedRatioAt(CONFIG.run.speedFeelMin - 10)).toBe(0);
    expect(speedRatioAt(CONFIG.run.speedFeelMax + 10)).toBe(1);
  });
});

describe('RunManager 自动前进', () => {
  it('起点速度等于恒定速度，前进后距离与 z 同步增加', () => {
    const run = new RunManager();
    expect(run.speed).toBeCloseTo(CONFIG.run.speed, 12);
    expect(run.distance).toBe(0);

    run.advance(1);
    expect(run.distance).toBeCloseTo(CONFIG.run.speed, 12);
    expect(run.z).toBeCloseTo(run.distance, 12);
  });

  it('只向前推进：负 dt 不会倒退', () => {
    const run = new RunManager();
    run.advance(2);
    const z = run.z;
    run.advance(-5);
    expect(run.z).toBeCloseTo(z, 12);
  });

  it('长跑 400s 后越过 2500m，速度仍为恒定值', () => {
    const run = new RunManager();
    const dt = CONFIG.loop.fixedDt;
    for (let step = 0; step < 60 * 400; step += 1) {
      run.advance(dt);
    }
    expect(run.distance).toBeGreaterThan(2500);
    expect(run.speed).toBeCloseTo(CONFIG.run.speed, 12);
  });

  it('reset 后回到起点', () => {
    const run = new RunManager();
    run.advance(10);
    run.reset();
    expect(run.distance).toBe(0);
    expect(run.speed).toBeCloseTo(CONFIG.run.speed, 12);
  });
});

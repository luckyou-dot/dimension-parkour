import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/app/config';
import { RunManager, speedAtDistance, speedRatioAt } from '../../src/gameplay/RunManager';

describe('速度曲线 speedAtDistance', () => {
  it('关键帧与需求一致：0m 8.5 → 500m 10 → 1500m 12.5 → 2500m 14', () => {
    expect(CONFIG.run.speedKeyframes).toEqual([
      { distance: 0, speed: 8.5 },
      { distance: 500, speed: 10 },
      { distance: 1500, speed: 12.5 },
      { distance: 2500, speed: 14 },
    ]);
  });

  it('关键距离处取到关键速度', () => {
    expect(speedAtDistance(0)).toBeCloseTo(8.5, 12);
    expect(speedAtDistance(500)).toBeCloseTo(10, 12);
    expect(speedAtDistance(1500)).toBeCloseTo(12.5, 12);
    expect(speedAtDistance(2500)).toBeCloseTo(14, 12);
  });

  it('关键帧之间为线性插值', () => {
    expect(speedAtDistance(250)).toBeCloseTo(9.25, 12);
    expect(speedAtDistance(1000)).toBeCloseTo(11.25, 12);
    expect(speedAtDistance(2000)).toBeCloseTo(13.25, 12);
  });

  it('2500m 之后固定 14 m/s', () => {
    expect(speedAtDistance(3000)).toBeCloseTo(14, 12);
    expect(speedAtDistance(100000)).toBeCloseTo(14, 12);
  });

  it('负距离按起点速度处理', () => {
    expect(speedAtDistance(-1)).toBeCloseTo(8.5, 12);
  });

  it('全程单调不减', () => {
    let previous = 0;
    for (let distance = 0; distance <= 3000; distance += 10) {
      const speed = speedAtDistance(distance);
      expect(speed).toBeGreaterThanOrEqual(previous);
      previous = speed;
    }
  });
});

describe('速度比例 speedRatioAt（仅用于速度感表现）', () => {
  it('起步速度 0，满速 1，中间线性', () => {
    expect(speedRatioAt(8.5)).toBeCloseTo(0, 12);
    expect(speedRatioAt(14)).toBeCloseTo(1, 12);
    expect(speedRatioAt(11.25)).toBeCloseTo(0.5, 12);
  });

  it('低于起步 / 高于满速时钳制到 [0, 1]', () => {
    expect(speedRatioAt(3)).toBe(0);
    expect(speedRatioAt(20)).toBe(1);
  });
});

describe('RunManager 自动前进', () => {
  it('起点速度 8.5 m/s，前进后距离与 z 同步增加', () => {
    const run = new RunManager();
    expect(run.speed).toBeCloseTo(8.5, 12);
    expect(run.distance).toBe(0);

    run.advance(1);
    expect(run.distance).toBeCloseTo(8.5, 12);
    expect(run.z).toBeCloseTo(run.distance, 12);
  });

  it('只向前推进：负 dt 不会倒退', () => {
    const run = new RunManager();
    run.advance(2);
    const z = run.z;
    run.advance(-5);
    expect(run.z).toBeCloseTo(z, 12);
  });

  it('长跑 400s 后越过 2500m，速度封顶 14 m/s', () => {
    const run = new RunManager();
    const dt = CONFIG.loop.fixedDt;
    for (let step = 0; step < 60 * 400; step += 1) {
      run.advance(dt);
    }
    expect(run.distance).toBeGreaterThan(2500);
    expect(run.speed).toBeCloseTo(14, 12);
  });

  it('reset 后回到起点', () => {
    const run = new RunManager();
    run.advance(10);
    run.reset();
    expect(run.distance).toBe(0);
    expect(run.speed).toBeCloseTo(8.5, 12);
  });
});

import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/app/config';
import { DimensionDirector } from '../../src/gameplay/DimensionDirector';

const BOUNDARY = CONFIG.dimension.virtualBoundaryLength;

describe('DimensionDirector 切换排期', () => {
  it('首次切换落在规划区间内并吸附到 20m 边界', () => {
    const director = new DimensionDirector(12345);
    const first = director.nextSwitchDistance;

    expect(first).toBeGreaterThanOrEqual(CONFIG.dimension.minInterval);
    // 吸附到「下一个」边界，最多多出不到一个边界
    expect(first).toBeLessThan(CONFIG.dimension.maxInterval + BOUNDARY);
    expect(first % BOUNDARY).toBe(0);
    expect(director.upcomingMode).toBe('2d');
  });

  it('连续切换的间隔仍在规划区间内，且每个切换点都在边界上', () => {
    const director = new DimensionDirector(777);
    let previous = 0;
    for (let i = 0; i < 6; i += 1) {
      const next = director.nextSwitchDistance;
      expect(next).toBeGreaterThanOrEqual(previous + CONFIG.dimension.minInterval);
      expect(next).toBeLessThan(previous + CONFIG.dimension.maxInterval + BOUNDARY);
      expect(next % BOUNDARY).toBe(0);

      director.consume(next);
      previous = next;
    }
  });

  it('到达切换点只触发一次，目标模式 2D / 3D 交替', () => {
    const director = new DimensionDirector(2024);
    const first = director.nextSwitchDistance;

    expect(director.consume(first - 0.5)).toBeNull();
    expect(director.consume(first)).toBe('2d');
    expect(director.consume(first)).toBeNull();

    const second = director.nextSwitchDistance;
    expect(second).toBeGreaterThan(first);
    expect(director.consume(second)).toBe('3d');

    const third = director.nextSwitchDistance;
    expect(director.consume(third)).toBe('2d');
  });

  it('提前 1.5s 预警：按当前速度换算剩余距离', () => {
    const director = new DimensionDirector(99);
    const target = director.nextSwitchDistance;
    const speed = 10;
    const warnDistance = CONFIG.dimension.warnLeadTime * speed;

    expect(director.secondsUntilSwitch(target - warnDistance, speed)).toBeCloseTo(1.5, 12);
    expect(director.shouldWarn(target - warnDistance, speed)).toBe(true);
    expect(director.shouldWarn(target - warnDistance - 0.01, speed)).toBe(false);
    expect(director.shouldWarn(target - 1, speed)).toBe(true);
    expect(director.shouldWarn(target - 100, speed)).toBe(false);
  });

  it('速度为 0 时无法换算预警时间', () => {
    const director = new DimensionDirector(5);
    expect(director.secondsUntilSwitch(0, 0)).toBe(Infinity);
    expect(director.shouldWarn(0, 0)).toBe(false);
  });

  it('固定种子可复现；reset 后按同一种子重新排第一次切换', () => {
    const a = new DimensionDirector(31415);
    const b = new DimensionDirector(31415);
    expect(a.nextSwitchDistance).toBe(b.nextSwitchDistance);

    const first = a.nextSwitchDistance;
    a.consume(first);
    a.reset();

    expect(a.nextSwitchDistance).toBe(first);
    expect(a.upcomingMode).toBe('2d');
    expect(a.consume(first)).toBe('2d');
  });

  it('从指定距离重排期：保持下一次切 2D，间隔落在 60–90m 内且吸附到边界', () => {
    const director = new DimensionDirector(2024);
    director.resetScheduleFrom(240);

    expect(director.upcomingMode).toBe('2d');
    expect(director.nextSwitchDistance).toBeGreaterThanOrEqual(
      240 + CONFIG.dimension.minInterval,
    );
    expect(director.nextSwitchDistance).toBeLessThan(
      240 + CONFIG.dimension.maxInterval + BOUNDARY,
    );
    expect(director.nextSwitchDistance % BOUNDARY).toBe(0);
  });

  it('缺省谓词恒真：排期与旧版完全一致（不触发扫描）', () => {
    const baseline = new DimensionDirector(12345);
    const explicitTrue = new DimensionDirector(12345, { isSafeSwitchPoint: () => true });
    expect(explicitTrue.nextSwitchDistance).toBe(baseline.nextSwitchDistance);
  });

  it('候选边界不安全时沿 20m 边界向前扫描到安全点', () => {
    // 候选边界本身不安全，从候选 +20 处才安全：沿 20m 边界扫描到该点
    const candidate = new DimensionDirector(12345).nextSwitchDistance;
    const director = new DimensionDirector(12345, {
      isSafeSwitchPoint: (d) => d >= candidate + 20,
    });
    expect(director.nextSwitchDistance).toBe(candidate + 20);
    expect(director.nextSwitchDistance % BOUNDARY).toBe(0);
  });

  it('扫描超过 maxSafetyScanDistance 仍不安全时强制使用候选点（避免无限推迟）', () => {
    const candidate = new DimensionDirector(12345).nextSwitchDistance;
    const director = new DimensionDirector(12345, { isSafeSwitchPoint: () => false });
    expect(director.nextSwitchDistance).toBe(
      candidate + CONFIG.dimension.maxSafetyScanDistance,
    );
  });

  it('安全谓词确定性：同种子 + 同谓词排期可复现', () => {
    const predicate = (d: number): boolean => d % 40 !== 20;
    const a = new DimensionDirector(2024, { isSafeSwitchPoint: predicate });
    const b = new DimensionDirector(2024, { isSafeSwitchPoint: predicate });
    expect(a.nextSwitchDistance).toBe(b.nextSwitchDistance);
  });
});

describe('DimensionDirector 安全优先与三态调整', () => {
  it('候选安全 → normal，未移动', () => {
    const baseline = new DimensionDirector(12345);
    const director = new DimensionDirector(12345, { isSafeSwitchPoint: () => true });
    expect(director.upcomingAdjustment).toBe('normal');
    expect(director.nextSwitchDistance).toBe(baseline.nextSwitchDistance);
  });

  it('候选不安全、后移到安全点 → deferred', () => {
    const candidate = new DimensionDirector(12345).nextSwitchDistance;
    const director = new DimensionDirector(12345, {
      isSafeSwitchPoint: (d) => d >= candidate + 20,
    });
    expect(director.upcomingAdjustment).toBe('deferred');
    expect(director.nextSwitchDistance).toBe(candidate + 20);
  });

  it('扫描内无安全点 → bestEffort，按净空最大选取（并列取最靠后）', () => {
    const candidate = new DimensionDirector(12345).nextSwitchDistance;
    const maxScan = CONFIG.dimension.maxSafetyScanDistance;

    // 净空随距离增大 → 选最靠后
    const byFar = new DimensionDirector(12345, {
      isSafeSwitchPoint: () => false,
      getSwitchClearance: (d) => d,
    });
    expect(byFar.upcomingAdjustment).toBe('bestEffort');
    expect(byFar.nextSwitchDistance).toBe(candidate + maxScan);

    // 净空随距离减小 → 选最靠前
    const byNear = new DimensionDirector(12345, {
      isSafeSwitchPoint: () => false,
      getSwitchClearance: (d) => -d,
    });
    expect(byNear.upcomingAdjustment).toBe('bestEffort');
    expect(byNear.nextSwitchDistance).toBe(candidate);
  });

  it('谓词收到目标模式：第一跳为 2d，第二跳为 3d', () => {
    const modes: string[] = [];
    const director = new DimensionDirector(2024, {
      isSafeSwitchPoint: (_d, mode) => {
        modes.push(mode);
        return true;
      },
    });
    const first = director.nextSwitchDistance;
    director.consume(first);
    expect(modes[0]).toBe('2d');
    expect(modes[modes.length - 1]).toBe('3d');
  });
});

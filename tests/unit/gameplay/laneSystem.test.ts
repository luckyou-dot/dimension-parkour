import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../../src/app/config';
import { CENTER_LANE, LANE_COUNT, LaneSystem, laneCenterAt } from '../../../src/gameplay/LaneSystem';

describe('车道坐标', () => {
  it('三条车道，宽 2.5m，中心间距 2.5m', () => {
    expect(LANE_COUNT).toBe(3);
    expect(CONFIG.world.laneWidth).toBe(2.5);
    expect(CONFIG.world.laneCenters).toEqual([2.5, 0, -2.5]);
  });

  it('车道数组按屏幕从左到右排列：左道 x 为正（相机朝 +Z 时屏幕右 = 世界 -X）', () => {
    expect(laneCenterAt(0)).toBeGreaterThan(0);
    expect(laneCenterAt(1)).toBe(0);
    expect(laneCenterAt(2)).toBeLessThan(0);
  });

  it('越界车道序号钳制到边缘车道', () => {
    expect(laneCenterAt(-1)).toBe(laneCenterAt(0));
    expect(laneCenterAt(9)).toBe(laneCenterAt(2));
  });
});

describe('LaneSystem 变道', () => {
  it('初始位于中道，无进行中的变道', () => {
    const lanes = new LaneSystem();
    expect(lanes.index).toBe(CENTER_LANE);
    expect(lanes.x).toBe(0);
    expect(lanes.isChanging).toBe(false);
  });

  it('A（左）向屏幕左道：x 增大；D（右）向屏幕右道：x 减小', () => {
    const left = new LaneSystem();
    expect(left.moveLeft()).toBe(true);
    expect(left.index).toBe(0);
    left.update(CONFIG.lane.changeDuration);
    expect(left.x).toBeCloseTo(laneCenterAt(0), 12);

    const right = new LaneSystem();
    expect(right.moveRight()).toBe(true);
    expect(right.index).toBe(2);
    right.update(CONFIG.lane.changeDuration);
    expect(right.x).toBeCloseTo(laneCenterAt(2), 12);
  });

  it('0.16s 内插值到相邻车道，中途位于两端之间', () => {
    const lanes = new LaneSystem();
    lanes.moveLeft();
    lanes.update(CONFIG.lane.changeDuration / 2);
    expect(lanes.isChanging).toBe(true);
    expect(lanes.x).toBeGreaterThan(0);
    expect(lanes.x).toBeLessThan(laneCenterAt(0));

    lanes.update(CONFIG.lane.changeDuration / 2);
    expect(lanes.isChanging).toBe(false);
    expect(lanes.x).toBeCloseTo(laneCenterAt(0), 12);
  });

  it('越界按键无效：最左再按左、最右再按右', () => {
    const lanes = new LaneSystem();
    lanes.moveLeft();
    lanes.update(1);
    expect(lanes.moveLeft()).toBe(false);
    expect(lanes.index).toBe(0);

    const right = new LaneSystem();
    right.moveRight();
    right.update(1);
    expect(right.moveRight()).toBe(false);
    expect(right.index).toBe(2);
  });

  it('变道中反向输入从当前位置重新插值，可连跨两道', () => {
    const lanes = new LaneSystem();
    lanes.moveLeft();
    lanes.update(CONFIG.lane.changeDuration / 2);
    expect(lanes.x).toBeGreaterThan(0);

    expect(lanes.moveRight()).toBe(true);
    expect(lanes.index).toBe(CENTER_LANE);
    lanes.update(CONFIG.lane.changeDuration);
    expect(lanes.x).toBeCloseTo(0, 12);

    expect(lanes.moveRight()).toBe(true);
    lanes.update(CONFIG.lane.changeDuration);
    expect(lanes.index).toBe(2);
    expect(lanes.x).toBeCloseTo(laneCenterAt(2), 12);
  });

  it('reset 回到中道', () => {
    const lanes = new LaneSystem();
    lanes.moveLeft();
    lanes.update(1);
    lanes.reset();
    expect(lanes.index).toBe(CENTER_LANE);
    expect(lanes.x).toBe(0);
    expect(lanes.isChanging).toBe(false);
  });
});

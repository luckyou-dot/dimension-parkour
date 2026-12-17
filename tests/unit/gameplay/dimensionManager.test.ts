import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../../src/app/config';
import { DimensionManager } from '../../../src/gameplay/DimensionManager';
import { LaneSystem } from '../../../src/gameplay/LaneSystem';
import { RunManager, speedAtDistance } from '../../../src/gameplay/RunManager';

const DT = CONFIG.loop.fixedDt;
const ROTATE_2D = CONFIG.dimension.rotateDurationTo2d;
const ENTRANCE_2D = CONFIG.dimension.entranceDurationTo2d;
const ROTATE_3D = CONFIG.dimension.rotateDurationTo3d;
const ENTRANCE_3D = CONFIG.dimension.entranceDurationTo3d;

/** 保护时长 = max(0.5, 转镜 + 登场 + 0.15s) */
function protectionOf(rotate: number, entrance: number): number {
  return Math.max(
    CONFIG.dimension.transitionInvincibleDuration,
    rotate + entrance + CONFIG.dimension.transitionProtectionMargin,
  );
}

describe('DimensionManager 模式与两段式阶段', () => {
  it('初始 stable：无过渡、A/D 可用、障碍判定开启、无切点', () => {
    const manager = new DimensionManager();

    expect(manager.mode).toBe('3d');
    expect(manager.phase).toBe('stable');
    expect(manager.isTransitioning).toBe(false);
    expect(manager.rotateProgress).toBe(1);
    expect(manager.entranceProgress).toBe(1);
    expect(manager.entranceTime).toBe(1);
    expect(manager.cutReached).toBe(false);
    expect(manager.consumeCut()).toBe(false);
    expect(manager.flash).toBe(0);
    expect(manager.laneInputEnabled).toBe(true);
    expect(manager.obstacleChecksEnabled).toBe(true);
  });

  it('切到 2D：0.85s rotate → 1.30s entrance，rotate 中点 blend≈0.5，切点只触发一次', () => {
    const manager = new DimensionManager();
    manager.beginSwitch('2d', 0);

    expect(manager.mode).toBe('2d');
    expect(manager.is2d).toBe(true);
    expect(manager.phase).toBe('rotate');
    expect(manager.isTransitioning).toBe(true);
    expect(manager.rotateProgress).toBe(0);
    expect(manager.entranceProgress).toBe(0);
    expect(manager.laneInputEnabled).toBe(false);

    manager.update(ROTATE_2D / 2);
    expect(manager.phase).toBe('rotate');
    expect(manager.rotateProgress).toBeCloseTo(0.5, 12);
    expect(manager.cutReached).toBe(false);
    expect(manager.consumeCut()).toBe(false);

    manager.update(ROTATE_2D / 2);
    expect(manager.phase).toBe('entrance');
    expect(manager.rotateProgress).toBe(1);
    expect(manager.entranceProgress).toBe(0);
    expect(manager.cutReached).toBe(true);
    expect(manager.consumeCut()).toBe(true);
    expect(manager.consumeCut()).toBe(false);

    manager.update(ENTRANCE_2D / 4);
    expect(manager.phase).toBe('entrance');
    expect(manager.entranceProgress).toBeCloseTo(0.15625, 12);
    // 缓拍锚点用线性时间：1/4 处为 0.25（SmoothStep 为 0.15625）
    expect(manager.entranceTime).toBeCloseTo(0.25, 12);
    expect(manager.isTransitioning).toBe(true);
    expect(manager.consumeCut()).toBe(false);

    manager.update(ENTRANCE_2D / 4);
    expect(manager.entranceProgress).toBeCloseTo(0.5, 12);
    expect(manager.entranceTime).toBeCloseTo(0.5, 12);

    manager.update(ENTRANCE_2D / 2);
    manager.update(1e-9);
    expect(manager.phase).toBe('stable');
    expect(manager.isTransitioning).toBe(false);
    expect(manager.rotateProgress).toBe(1);
    expect(manager.entranceProgress).toBe(1);
    expect(manager.entranceTime).toBeCloseTo(1, 12);
    expect(manager.cutReached).toBe(false);
    expect(manager.laneInputEnabled).toBe(false);
  });

  it('切回 3D：无转镜，直接进入 1.10s 登场，结束后开放 A/D', () => {
    const manager = new DimensionManager();
    manager.beginSwitch('2d', 0);
    manager.update(ROTATE_2D + ENTRANCE_2D);
    expect(manager.phase).toBe('stable');

    manager.beginSwitch('3d', 0);
    expect(manager.is2d).toBe(false);
    // 2D→3D rotateDurationTo3d = 0：切换瞬间即进入 entrance
    expect(manager.phase).toBe('entrance');
    expect(manager.rotateProgress).toBe(1);
    expect(manager.isTransitioning).toBe(true);
    expect(manager.laneInputEnabled).toBe(false);
    expect(manager.cutReached).toBe(true);
    expect(manager.consumeCut()).toBe(true);
    expect(manager.consumeCut()).toBe(false);

    manager.update(ENTRANCE_3D / 2);
    expect(manager.phase).toBe('entrance');
    expect(manager.entranceProgress).toBeCloseTo(0.5, 12);
    expect(manager.entranceTime).toBeCloseTo(0.5, 12);

    manager.update(ENTRANCE_3D / 2);
    manager.update(1e-9);
    expect(manager.phase).toBe('stable');
    expect(manager.entranceProgress).toBe(1);
    expect(manager.laneInputEnabled).toBe(true);
  });

  it('保护覆盖 rotate + entrance + 0.15s，稳定后仍需等余量才恢复判定', () => {
    const manager = new DimensionManager();
    manager.beginSwitch('2d', 0);
    expect(manager.isProtected).toBe(true);

    manager.update(ROTATE_2D + ENTRANCE_2D);
    expect(manager.isTransitioning).toBe(false);
    expect(manager.phase).toBe('stable');
    expect(manager.isProtected).toBe(true);

    const protection = protectionOf(ROTATE_2D, ENTRANCE_2D);
    expect(protection).toBeCloseTo(1.95, 12);
    manager.update(protection - (ROTATE_2D + ENTRANCE_2D));
    expect(manager.isProtected).toBe(false);
    expect(manager.obstacleChecksEnabled).toBe(true);

    // 2D→3D：0 + 1.10 + 0.15 = 1.25s
    manager.beginSwitch('3d', 0);
    expect(manager.isProtected).toBe(true);
    expect(protectionOf(ROTATE_3D, ENTRANCE_3D)).toBeCloseTo(1.25, 12);
    manager.update(protectionOf(ROTATE_3D, ENTRANCE_3D));
    expect(manager.isProtected).toBe(false);
  });

  it('切点闪光：前 0.10s 升到 1、后 0.15s 收到 0，其余为 0', () => {
    const manager = new DimensionManager();
    manager.beginSwitch('2d', 0);

    manager.update(ROTATE_2D - 0.1);
    expect(manager.flash).toBeCloseTo(0, 12);

    manager.update(0.1);
    expect(manager.flash).toBeCloseTo(1, 12);

    manager.update(0.075);
    expect(manager.flash).toBeCloseTo(0.5, 12);

    manager.update(0.075);
    expect(manager.flash).toBeCloseTo(0, 12);
  });
});

describe('DimensionManager 2D 锁中道', () => {
  it('切到 2D 时 x 在 0.15s 内 ease-in-out 收束到 0，之后一直锁 0', () => {
    const manager = new DimensionManager();
    manager.beginSwitch('2d', 2.5);

    expect(manager.is2d).toBe(true);
    expect(manager.constrainLaneX(2.5)).toBeCloseTo(2.5, 12);

    manager.update(CONFIG.dimension.convergeDuration / 2);
    expect(manager.convergeProgress).toBeLessThan(1);
    expect(manager.constrainLaneX(0)).toBeCloseTo(1.25, 9);

    manager.update(CONFIG.dimension.convergeDuration / 2);
    expect(manager.convergeProgress).toBe(1);
    expect(manager.constrainLaneX(2.5)).toBeCloseTo(0, 12);

    manager.update(1);
    expect(manager.constrainLaneX(-2.5)).toBeCloseTo(0, 12);
  });

  it('与 LaneSystem 联动：切到 2D 立即归中，收束从旧位置开始', () => {
    const lanes = new LaneSystem();
    lanes.moveLeft();
    lanes.update(1);
    expect(lanes.x).toBeCloseTo(2.5, 9);

    const manager = new DimensionManager();
    manager.beginSwitch('2d', lanes.x);
    lanes.snapToCenter();
    expect(lanes.x).toBe(0);

    manager.update(CONFIG.dimension.convergeDuration / 2);
    expect(manager.constrainLaneX(lanes.x)).toBeCloseTo(1.25, 9);

    manager.update(CONFIG.dimension.convergeDuration / 2);
    expect(manager.constrainLaneX(lanes.x)).toBeCloseTo(0, 12);
  });

  it('reset 回到 3D stable、解锁中道并恢复障碍判定', () => {
    const manager = new DimensionManager();
    manager.beginSwitch('2d', 2.5);
    manager.update(1);

    manager.reset();
    expect(manager.mode).toBe('3d');
    expect(manager.phase).toBe('stable');
    expect(manager.cutReached).toBe(false);
    expect(manager.consumeCut()).toBe(false);
    expect(manager.laneInputEnabled).toBe(true);
    expect(manager.obstacleChecksEnabled).toBe(true);
    expect(manager.constrainLaneX(2.5)).toBe(2.5);
  });
});

describe('维度切换期间速度连续', () => {
  it('切换不改速度：与不切换的对照组逐帧一致', () => {
    const withSwitch = new RunManager();
    const baseline = new RunManager();
    for (let i = 0; i < 600; i += 1) {
      withSwitch.advance(DT);
      baseline.advance(DT);
    }

    const manager = new DimensionManager();
    manager.beginSwitch('2d', 0);
    for (let i = 0; i < 60; i += 1) {
      manager.update(DT);
      withSwitch.advance(DT);
      baseline.advance(DT);
    }

    expect(withSwitch.speed).toBeCloseTo(baseline.speed, 12);
    expect(withSwitch.distance).toBeCloseTo(baseline.distance, 9);
    // 速度恒定为固定值，切换不会把它改回起步速度
    expect(withSwitch.speed).toBeCloseTo(speedAtDistance(0), 12);
  });
});

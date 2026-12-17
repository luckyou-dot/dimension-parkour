import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../../src/app/config';
import { createAabb } from '../../../src/core/collision/shapes';
import { PlayerController, type CollisionWorld } from '../../../src/gameplay/PlayerController';
import { RunManager, speedAtDistance } from '../../../src/gameplay/RunManager';

const DT = CONFIG.loop.fixedDt;

const FLAT_WORLD: CollisionWorld = {
  groundHeightAt: () => 0,
  solids: [],
  hazards: [],
  lethalHazards: [],
  triggers: [],
};

function tick(run: RunManager, player: PlayerController, world: CollisionWorld): void {
  run.advance(DT);
  player.update(DT, { laneX: 0, laneChanging: false, world });
}

describe('Stumble 速度曲线', () => {
  it('受击瞬间降到「当前阶段目标速度 × 0.35」', () => {
    const run = new RunManager();
    const target = speedAtDistance(run.distance);
    run.applyStumble();

    expect(run.isStumbling).toBe(true);
    expect(run.stumblePhase).toBe('hold');
    // 恒定速度下 speed × 0.35 仍高于最低 3 m/s，下限不生效
    expect(run.speed).toBeCloseTo(target * CONFIG.stumble.speedFactor, 9);
  });

  it('先保持 0.4s，再用 2.0s 线性恢复到当前距离的目标速度', () => {
    const run = new RunManager();
    run.applyStumble();
    const heldSpeed = run.speed;

    run.advance(CONFIG.stumble.holdDuration);
    expect(run.speed).toBeCloseTo(heldSpeed, 12);
    expect(run.stumblePhase).toBe('hold');

    const distanceBeforeRecover = run.distance;
    run.advance(1);
    expect(run.stumblePhase).toBe('recover');
    const target = speedAtDistance(distanceBeforeRecover);
    expect(run.speed).toBeCloseTo((heldSpeed + target) / 2, 6);

    run.advance(CONFIG.stumble.recoverDuration / 2 + 0.01);
    expect(run.isStumbling).toBe(false);
    // 该步的速度取「步进前的距离」对应的目标速度；用 advance(0) 对齐到当前距离
    run.advance(0);
    expect(run.speed).toBeCloseTo(speedAtDistance(run.distance), 9);
  });

  it('距离较远时按 35% 比例掉速（高于 3 m/s 下限）', () => {
    const run = new RunManager();
    for (let i = 0; i < 60 * 60; i += 1) {
      run.advance(DT);
    }
    const target = speedAtDistance(run.distance);
    expect(target).toBeGreaterThan(9.5);

    run.applyStumble();
    expect(run.speed).toBeCloseTo(target * CONFIG.stumble.speedFactor, 9);
    expect(run.speed).toBeGreaterThan(CONFIG.stumble.minSpeed);
  });

  it('恢复期间速度单调上升，结束后与速度曲线一致', () => {
    const run = new RunManager();
    run.applyStumble();

    let previous = run.speed;
    for (let i = 0; i < 60 * 3; i += 1) {
      run.advance(DT);
      expect(run.speed).toBeGreaterThanOrEqual(previous - 1e-9);
      previous = run.speed;
    }
    expect(run.isStumbling).toBe(false);
    run.advance(0);
    expect(run.speed).toBeCloseTo(speedAtDistance(run.distance), 9);
  });
});

describe('连续受击（无无敌窗口）', () => {
  it('同一轻障碍只触发一次 Stumble；速度未恢复时撞到下一个轻障碍直接失败', () => {
    const first = createAabb(0, 4, 20, 3, 2, 0);
    const second = createAabb(0, 9, 20, 3, 2, 0);
    const world: CollisionWorld = {
      groundHeightAt: () => 0,
      solids: [],
      hazards: [first, second],
      lethalHazards: [],
      triggers: [],
    };

    let stumbles = 0;
    let deaths = 0;
    const run = new RunManager();
    const player = new PlayerController(run, {
      onStumble: () => {
        stumbles += 1;
      },
      onDeath: () => {
        deaths += 1;
      },
    });

    for (let i = 0; i < 180 && !player.isDead; i += 1) {
      tick(run, player, world);
    }

    expect(stumbles).toBe(1);
    expect(player.isDead).toBe(true);
    expect(player.deadReason).toBe('secondHit');
    expect(deaths).toBe(1);
  });

  it('Stumble 不影响地面检测：角色不会因为受击被判定为坠落', () => {
    const shortHazard: CollisionWorld = {
      groundHeightAt: () => 0,
      solids: [],
      hazards: [createAabb(0, 4, 20, 3, 2, 0)],
      lethalHazards: [],
      triggers: [],
    };

    const run = new RunManager();
    const player = new PlayerController(run);
    for (let i = 0; i < 120; i += 1) tick(run, player, shortHazard);

    expect(player.isDead).toBe(false);
    expect(player.isGrounded).toBe(true);
    expect(player.y).toBeCloseTo(CONFIG.world.groundY, 6);
  });
});

describe('RunManager 失败后冻结', () => {
  it('markDead 后距离不再增长，reset 恢复', () => {
    const run = new RunManager();
    run.advance(1);
    const z = run.z;
    run.markDead();
    run.advance(5);
    expect(run.z).toBe(z);
    expect(run.isDead).toBe(true);

    run.reset();
    expect(run.isDead).toBe(false);
    expect(run.z).toBe(0);
    expect(run.isStumbling).toBe(false);
  });

  it('未知地面不影响平地奔跑', () => {
    const run = new RunManager();
    const player = new PlayerController(run);
    for (let i = 0; i < 300; i += 1) tick(run, player, FLAT_WORLD);
    expect(player.isDead).toBe(false);
    expect(run.distance).toBeGreaterThan(0);
  });
});

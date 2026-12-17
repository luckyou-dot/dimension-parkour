import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../../src/app/config';
import { createAabb } from '../../../src/core/collision/shapes';
import {
  PlayerController,
  type CollisionWorld,
  type PlayerDeathReason,
} from '../../../src/gameplay/PlayerController';
import { RunManager } from '../../../src/gameplay/RunManager';

const DT = CONFIG.loop.fixedDt;

const FLAT_WORLD: CollisionWorld = {
  groundHeightAt: () => 0,
  solids: [],
  hazards: [],
  lethalHazards: [],
  triggers: [],
};

const VOID_WORLD: CollisionWorld = {
  groundHeightAt: () => null,
  solids: [],
  hazards: [],
  lethalHazards: [],
  triggers: [],
};

function tick(run: RunManager, player: PlayerController, world: CollisionWorld): void {
  run.advance(DT);
  player.update(DT, { laneX: 0, laneChanging: false, world });
}

describe('坠落失败', () => {
  it('脚下无地面且 y < -1.5m 时判定坠落失败，只触发一次', () => {
    const run = new RunManager();
    let deaths = 0;
    let reason: PlayerDeathReason | null = null;
    const player = new PlayerController(run, {
      onDeath: (value) => {
        deaths += 1;
        reason = value;
      },
    });

    // 先站在地面，再让脚下变成断崖
    tick(run, player, FLAT_WORLD);
    expect(player.isGrounded).toBe(true);

    let elapsed = 0;
    let deadAt = -1;
    for (let i = 0; i < 120; i += 1) {
      tick(run, player, VOID_WORLD);
      elapsed += DT;
      if (deadAt < 0 && player.isDead) {
        deadAt = elapsed;
      }
    }

    // 自由落体 1.5m：sqrt(2 × 1.5 / 30) ≈ 0.316s
    expect(deadAt).toBeGreaterThan(0.15);
    expect(deadAt).toBeLessThan(0.4);
    expect(player.isDead).toBe(true);
    expect(player.deadReason).toBe('fall');
    expect(reason).toBe('fall');
    expect(player.state.has('Dead')).toBe(true);
    expect(deaths).toBe(1);
    expect(run.isDead).toBe(true);
  });

  it('失败后距离冻结，坠落继续下坠；deadElapsed 覆盖结算延时', () => {
    const run = new RunManager();
    const player = new PlayerController(run);
    tick(run, player, FLAT_WORLD);

    for (let i = 0; i < 60; i += 1) tick(run, player, VOID_WORLD);
    expect(player.isDead).toBe(true);

    const frozenWorldZ = run.z;
    const frozenPlayerZ = player.z;
    const yAtDeath = player.y;
    for (let i = 0; i < 60; i += 1) tick(run, player, VOID_WORLD);

    expect(run.z).toBe(frozenWorldZ);
    expect(player.z).toBe(frozenPlayerZ);
    expect(player.y).toBeLessThan(yAtDeath);
    expect(player.deadElapsed).toBeGreaterThanOrEqual(CONFIG.death.resultsDelay);
    expect(CONFIG.death.resultsDelay).toBeLessThan(1);
  });

  it('平地上持续奔跑不会失败', () => {
    const run = new RunManager();
    const player = new PlayerController(run);
    for (let i = 0; i < 3000; i += 1) tick(run, player, FLAT_WORLD);
    expect(player.isDead).toBe(false);
    expect(player.isGrounded).toBe(true);
    expect(run.distance).toBeGreaterThan(400);
  });

  it('重开重置失败状态、落后距离与速度', () => {
    const run = new RunManager();
    const player = new PlayerController(run);
    for (let i = 0; i < 60; i += 1) tick(run, player, VOID_WORLD);
    expect(player.isDead).toBe(true);

    run.reset();
    player.reset();
    expect(player.isDead).toBe(false);
    expect(player.deadReason).toBeNull();
    expect(player.z).toBe(0);
    expect(player.lead).toBe(0);
    expect(player.y).toBeCloseTo(0, 9);
    expect(player.state.has('Run')).toBe(true);
    expect(run.isDead).toBe(false);
    expect(run.speed).toBeCloseTo(CONFIG.run.speed, 9);
  });
});

describe('撞上致命横梁后的镜头', () => {
  // 三车道低梁：全宽、下沿 1.0m、高 0.35m、深 0.8m；站立撞上直接失败
  const BEAM = createAabb(0, 5, 20, 0.35, 0.8, 1.0);
  const BEAM_WORLD: CollisionWorld = {
    groundHeightAt: () => 0,
    solids: [BEAM],
    hazards: [],
    lethalHazards: [BEAM],
    triggers: [],
  };

  it('失败后角色停在原地，镜头按慢镜头前移到 maxLead，角色与横梁都落在镜头下方', () => {
    const run = new RunManager();
    let reason: PlayerDeathReason | null = null;
    const player = new PlayerController(run, {
      onDeath: (value) => {
        reason = value;
      },
    });

    for (let i = 0; i < 60 && !player.isDead; i += 1) tick(run, player, BEAM_WORLD);
    expect(player.isDead).toBe(true);
    expect(player.deadReason).toBe('hitObstacle');
    expect(reason).toBe('hitObstacle');

    const zAtDeath = player.z;
    const runZAtDeath = run.z;
    const leadAtDeath = player.lead;

    // 慢镜头：失败后 0.2s 镜头只前移不到 0.9m（全速会是 ~1.7m）
    for (let i = 0; i < 12; i += 1) tick(run, player, BEAM_WORLD);
    expect(player.lead - leadAtDeath).toBeLessThan(0.9);

    // 镜头走满 maxLead 并停留 resultsDelay 后才允许结算
    expect(player.resultsReady).toBe(false);
    for (let i = 0; i < 300 && !player.resultsReady; i += 1) {
      tick(run, player, BEAM_WORLD);
    }
    expect(player.resultsReady).toBe(true);

    // 角色与速度钟冻结；镜头停在 death.maxLead
    expect(player.z).toBeCloseTo(zAtDeath, 6);
    expect(run.z).toBeCloseTo(runZAtDeath, 6);
    expect(player.lead).toBeCloseTo(CONFIG.death.maxLead, 6);
    expect(player.lead).toBeGreaterThan(leadAtDeath);

    // 相机 pivot = playerZ + 失败 lead × 相机倍率：已越过角色与横梁（新正交视野下需放大才甩出画面）
    const cameraZ = player.z + player.lead * CONFIG.camera.deathLeadScale;
    expect(cameraZ - player.z).toBeGreaterThan(CONFIG.death.maxLead);
    expect(cameraZ).toBeGreaterThan(BEAM.minZ);
  });
});

describe('撞上立柱即失败', () => {
  // 立柱：1.2m 宽、1.4m 高、1m 深；实体阻挡 + hazard，接触即失败（被甩出画面）
  const PILLAR = createAabb(0, 5, 1.2, 1.4, 1, 0);
  const PILLAR_WORLD: CollisionWorld = {
    groundHeightAt: () => 0,
    solids: [PILLAR],
    hazards: [PILLAR],
    lethalHazards: [],
    triggers: [],
  };

  it('接触立柱立即失败（被甩出画面），镜头按同样的慢镜头继续前移', () => {
    const run = new RunManager();
    let reason: PlayerDeathReason | null = null;
    const player = new PlayerController(run, {
      onDeath: (value) => {
        reason = value;
      },
    });

    for (let i = 0; i < 60 && !player.isDead; i += 1) tick(run, player, PILLAR_WORLD);
    expect(player.isDead).toBe(true);
    expect(player.deadReason).toBe('leftBehind');
    expect(reason).toBe('leftBehind');
    expect(player.blockedBySolid).toBe(true);
    expect(player.forwardSpeed).toBe(0);

    const zAtDeath = player.z;
    const leadAtDeath = player.lead;
    // 慢镜头：失败后 0.2s 镜头只前移不到 0.9m
    for (let i = 0; i < 12; i += 1) tick(run, player, PILLAR_WORLD);
    expect(player.lead - leadAtDeath).toBeLessThan(0.9);

    for (let i = 0; i < 300 && !player.resultsReady; i += 1) {
      tick(run, player, PILLAR_WORLD);
    }
    expect(player.resultsReady).toBe(true);
    expect(player.lead).toBeCloseTo(CONFIG.death.maxLead, 6);
    expect(player.z).toBeCloseTo(zAtDeath, 6);
  });

  it('受击减速途中撞上立柱，失败镜头仍按目标速度恢复，不会一直保持低速', () => {
    const run = new RunManager();
    const player = new PlayerController(run);

    // 先挨一次 Stumble，再撞上立柱（游玩里最常见的「护栏杆 → 立柱」路径）
    run.applyStumble();
    for (let i = 0; i < 240 && !player.isDead; i += 1) tick(run, player, PILLAR_WORLD);
    expect(player.isDead).toBe(true);
    expect(player.deadReason).toBe('leftBehind');

    // 镜头按当前距离目标速度（≈8.5）恢复：走满 7.5m 约 1.7s；
    // 若错用受击后的低速（≈4）做目标，需要 ~2.2s。
    let deathCameraTime = 0;
    while (player.lead < CONFIG.death.maxLead && deathCameraTime < 2.5) {
      tick(run, player, PILLAR_WORLD);
      deathCameraTime += DT;
    }
    expect(player.lead).toBeCloseTo(CONFIG.death.maxLead, 6);
    expect(deathCameraTime).toBeLessThan(2);
  });
});

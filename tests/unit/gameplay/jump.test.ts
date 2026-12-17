import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../../src/app/config';
import { PlayerController, type CollisionWorld } from '../../../src/gameplay/PlayerController';
import { RunManager } from '../../../src/gameplay/RunManager';

const DT = CONFIG.loop.fixedDt;

const FLAT_WORLD: CollisionWorld = {
  groundHeightAt: () => 0,
  solids: [],
  hazards: [],
  lethalHazards: [],
  triggers: [],
};

function createRig(): {
  run: RunManager;
  player: PlayerController;
  jumps: Array<'first' | 'double' | 'pad'>;
} {
  const jumps: Array<'first' | 'double' | 'pad'> = [];
  const run = new RunManager();
  const player = new PlayerController(run, {
    onJump: (kind) => jumps.push(kind),
  });
  return { run, player, jumps };
}

function step(player: PlayerController, run: RunManager, world: CollisionWorld = FLAT_WORLD): void {
  run.advance(DT);
  player.update(DT, { laneX: 0, laneChanging: false, world });
}

describe('跳跃', () => {
  it('首跳最高约 2.2m，滞空约 0.77s，落地后回到 Run', () => {
    const { run, player } = createRig();
    player.requestJump();
    expect(player.state.has('Jump')).toBe(false);

    let maxY = 0;
    let landedAt = -1;
    for (let i = 0; i < 120; i += 1) {
      step(player, run);
      maxY = Math.max(maxY, player.y);
      if (landedAt < 0 && i > 5 && player.isGrounded) {
        landedAt = (i + 1) * DT;
      }
    }

    expect(maxY).toBeGreaterThan(2.18);
    expect(maxY).toBeLessThan(2.23);
    expect(landedAt).toBeGreaterThan(0.72);
    expect(landedAt).toBeLessThan(0.82);
    expect(player.y).toBeCloseTo(CONFIG.world.groundY, 6);
    expect(player.state.has('Run')).toBe(true);
  });

  it('空中再按 W 触发二段跳（9.8 m/s），总最高约 3.8m，第三次无效', () => {
    const { run, player, jumps } = createRig();

    player.requestJump();
    step(player, run);
    expect(player.state.has('Jump')).toBe(true);
    for (let i = 0; i < 22; i += 1) step(player, run);
    expect(player.y).toBeCloseTo(2.204, 2);

    player.requestJump();
    step(player, run);
    expect(jumps).toEqual(['first', 'double']);
    expect(player.state.has('DoubleJump')).toBe(true);

    let maxY = player.y;
    for (let i = 0; i < 120; i += 1) {
      step(player, run);
      maxY = Math.max(maxY, player.y);
    }
    expect(maxY).toBeGreaterThan(3.75);
    expect(maxY).toBeLessThan(3.86);

    // 三次按键不应再改变垂直速度：只有重力在起作用
    const { run: run2, player: player2 } = createRig();
    player2.requestJump();
    for (let i = 0; i < 10; i += 1) step(player2, run2);
    player2.requestJump();
    step(player2, run2);
    const speedAfterDouble = player2.verticalSpeed;
    player2.requestJump();
    step(player2, run2);
    expect(player2.verticalSpeed).toBeCloseTo(speedAfterDouble - CONFIG.jump.gravity * DT, 6);
  });

  it('落地重置跳跃次数，可以再次使用首跳 + 二段跳', () => {
    const { run, player, jumps } = createRig();

    player.requestJump();
    for (let i = 0; i < 23; i += 1) step(player, run);
    player.requestJump();
    for (let i = 0; i < 90; i += 1) step(player, run);

    expect(player.isGrounded).toBe(true);
    expect(jumps).toEqual(['first', 'double']);

    player.requestJump();
    step(player, run);
    for (let i = 0; i < 22; i += 1) step(player, run);
    expect(player.state.has('DoubleJump')).toBe(false);
    player.requestJump();
    step(player, run);

    expect(jumps).toEqual(['first', 'double', 'first', 'double']);
  });

  it('土狼时间 0.12s：走出地面边缘后 0.1s 内按 W 仍是完整首跳', () => {
    const ledgeWorld: CollisionWorld = {
      groundHeightAt: (_x, z) => (z < 1 ? CONFIG.world.groundY : null),
      solids: [],
      hazards: [],
      lethalHazards: [],
      triggers: [],
    };
    const run = new RunManager();
    const player = new PlayerController(run);

    let waitSteps = 0;
    while (player.isGrounded && waitSteps < 30) {
      step(player, run, ledgeWorld);
      waitSteps += 1;
    }
    expect(player.isGrounded).toBe(false);
    expect(player.z).toBeGreaterThan(1);
    expect(player.state.has('Fall')).toBe(true);

    for (let i = 0; i < 5; i += 1) step(player, run, ledgeWorld);
    player.requestJump();
    step(player, run, ledgeWorld);
    expect(player.verticalSpeed).toBeGreaterThan(10);
    expect(player.state.has('Jump')).toBe(true);
  });

  it('土狼时间过期后按 W 只能使用二段跳（9.8 m/s）', () => {
    const ledgeWorld: CollisionWorld = {
      groundHeightAt: (_x, z) => (z < 1 ? CONFIG.world.groundY : null),
      solids: [],
      hazards: [],
      lethalHazards: [],
      triggers: [],
    };
    const run = new RunManager();
    const player = new PlayerController(run);

    while (player.isGrounded) {
      step(player, run, ledgeWorld);
    }
    for (let i = 0; i < 8; i += 1) step(player, run, ledgeWorld);
    expect(player.y).toBeGreaterThan(-0.5);

    player.requestJump();
    step(player, run, ledgeWorld);
    expect(player.verticalSpeed).toBeCloseTo(CONFIG.jump.doubleJumpSpeed - DT * 30, 1);
    expect(player.state.has('DoubleJump')).toBe(true);
  });

  it('跳跃缓冲 0.15s：落地前的 W 会在落地后自动起跳', () => {
    const { run, player, jumps } = createRig();

    player.requestJump();
    for (let i = 0; i < 23; i += 1) step(player, run);
    player.requestJump();
    for (let i = 0; i < 90; i += 1) step(player, run);
    expect(player.isGrounded).toBe(true);

    // 再次起跳并在下落接近地面时按 W（此时二段跳已用完）
    player.requestJump();
    for (let i = 0; i < 23; i += 1) step(player, run);
    player.requestJump();
    let guard = 0;
    while (!(player.y < 0.3 && player.verticalSpeed < 0) && guard < 200) {
      step(player, run);
      guard += 1;
    }
    expect(guard).toBeLessThan(200);

    player.requestJump();
    for (let i = 0; i < 40; i += 1) step(player, run);

    expect(jumps).toEqual(['first', 'double', 'first', 'double', 'first']);
    expect(player.isGrounded).toBe(false);
  });
});

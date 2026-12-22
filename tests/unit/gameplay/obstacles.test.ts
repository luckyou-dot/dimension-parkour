import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../../src/app/config';
import type { DimensionMode } from '../../../src/core/collision/layers';
import { replayPlan, solveChunk } from '../../../src/gameplay/chunks/ChunkSolver';
import type { ChunkDefinition } from '../../../src/gameplay/chunks/ChunkTypes';
import { createChunkRuntime } from '../../../src/gameplay/chunks/ChunkRuntime';
import { validateChunk } from '../../../src/gameplay/chunks/ChunkValidator';
import { ChunkWorld } from '../../../src/gameplay/chunks/ChunkWorld';
import { CrumbleObstacle } from '../../../src/gameplay/chunks/obstacles/Crumble';
import {
  laserGateStateAt,
  resolveLaserGateParams,
} from '../../../src/gameplay/chunks/obstacles/LaserGate';
import { movingBlockXAt } from '../../../src/gameplay/chunks/obstacles/MovingBlock';
import {
  resolveSawParams,
  sawAngleAt,
  sawBladeBox,
  sawBladeCenter,
} from '../../../src/gameplay/chunks/obstacles/Saw';
import { jumpPadLaunchSpeed } from '../../../src/gameplay/jumpMetrics';
import { PlayerController, type PlayerDeathReason } from '../../../src/gameplay/PlayerController';
import { RunManager } from '../../../src/gameplay/RunManager';

const DT = CONFIG.loop.fixedDt;

function chunkOf(
  dimension: DimensionMode,
  obstacles: readonly unknown[],
  length = 40,
): ChunkDefinition {
  const result = validateChunk({
    source: 'test',
    data: { id: 'test', dimension, length, curve: null, obstacles },
  });
  if (!result.ok) throw new Error(result.errors.join('；'));
  return result.chunk;
}

function errorsOf(dimension: DimensionMode, obstacles: readonly unknown[]): readonly string[] {
  const result = validateChunk({
    source: 'test',
    data: { id: 'test', dimension, length: 40, curve: null, obstacles },
  });
  return result.ok ? [] : result.errors;
}

function worldOf(
  chunk: ChunkDefinition,
  mode: DimensionMode = chunk.dimension === '2d' ? '2d' : '3d',
): ChunkWorld {
  const world = new ChunkWorld();
  world.sync([createChunkRuntime(chunk, 0, 0, 0)]);
  world.setMode(mode);
  return world;
}

interface RunResult {
  readonly stumbles: number;
  readonly reason: PlayerDeathReason | null;
  readonly maxY: number;
  readonly z: number;
}

/** 用真实的 PlayerController 在一个 chunk 世界里跑一段；act 在每个逻辑步开始时给输入 */
function run(
  world: ChunkWorld,
  options: {
    readonly laneX?: number;
    readonly steps?: number;
    readonly act?: (step: number, player: PlayerController) => void;
  } = {},
): RunResult {
  const laneX = options.laneX ?? 0;
  const runManager = new RunManager();
  let stumbles = 0;
  const player = new PlayerController(runManager, {
    onStumble: () => {
      stumbles += 1;
    },
  });
  let maxY = 0;
  for (let step = 0; step < (options.steps ?? 240); step++) {
    world.update(DT, { x: laneX, z: player.z, grounded: player.isGrounded, bottomY: player.y });
    options.act?.(step, player);
    runManager.advance(DT);
    player.update(DT, { laneX, laneChanging: false, world });
    maxY = Math.max(maxY, player.y);
    if (player.isDead) break;
  }
  return { stumbles, reason: player.deadReason, maxY, z: player.z };
}

/** 各个周期相位下都存在无伤路线，且真实控制器回放无受击、无失败 */
function expectClean(chunk: ChunkDefinition, lane = 1): void {
  for (const entryTime of [0, 0.4, 0.8, 1.2, 1.6, 2.0]) {
    const solved = solveChunk(chunk, { entry: { kind: 'grounded', lane }, entryTime });
    expect(solved.solvable, `t0=${entryTime}`).toBe(true);
    const replay = replayPlan(chunk, lane, solved.plan, entryTime);
    expect(replay.dead, `t0=${entryTime}`).toBe(false);
    expect(replay.stumbles, `t0=${entryTime}`).toBe(0);
  }
}

describe('类型表：每类障碍的 2D / 3D 解法', () => {
  const rows: ReadonlyArray<{ name: string; obstacle: Record<string, unknown>; only3d?: boolean }> =
    [
      { name: '低梁 low_bar', obstacle: { type: 'low_bar', lane: null } },
      { name: '矮柱 pillar', obstacle: { type: 'pillar', lane: 1 } },
      {
        name: '高柱 pillar tall',
        obstacle: { type: 'pillar', lane: 1, variant: 'tall' },
        only3d: true,
      },
      { name: '细铁架 iron_frame', obstacle: { type: 'iron_frame', lane: 1 } },
      { name: '护栏杆 guardrail', obstacle: { type: 'guardrail', lane: 1 } },
      { name: '断崖 gap', obstacle: { type: 'gap', lane: null } },
      { name: '地刺 spike', obstacle: { type: 'spike', lane: 1 } },
      { name: '全宽地刺 spike', obstacle: { type: 'spike', lane: null } },
      { name: '常亮激光门 laser_gate', obstacle: { type: 'laser_gate', lane: null } },
      { name: '周期激光门 laser_gate', obstacle: { type: 'laser_gate', lane: 1, period: 2.4 } },
      { name: '摆锤锯 saw', obstacle: { type: 'saw', lane: 1 } },
      { name: '崩塌平台 crumble', obstacle: { type: 'crumble', lane: null } },
      {
        name: '相位墙下带 phase_wall lower',
        obstacle: { type: 'phase_wall', lane: null, variant: 'lower' },
      },
      {
        name: '相位墙上带 phase_wall upper',
        obstacle: { type: 'phase_wall', lane: null, variant: 'upper' },
      },
      { name: '弹跳板 jump_pad', obstacle: { type: 'jump_pad', lane: 1 } },
      { name: '移动块 moving_block', obstacle: { type: 'moving_block', lane: 1 } },
      {
        name: '悬空移动块 moving_block high',
        obstacle: { type: 'moving_block', lane: 1, variant: 'high' },
      },
      { name: '高台 high_platform', obstacle: { type: 'high_platform', lane: 1, z: 15, depth: 16 } },
    ];

  for (const row of rows) {
    it(`${row.name}：3D 三条车道都有无伤解法`, () => {
      const obstacle = {
        ...row.obstacle,
        z: 15,
        ...(row.obstacle.type === 'phase_wall' ? { phase: '3d' } : {}),
      };
      for (const lane of [0, 1, 2]) expectClean(chunkOf('3d', [obstacle]), lane);
    });

    if (row.only3d) {
      it(`${row.name}：2D 禁止（投影后无法变道）`, () => {
        const errors = errorsOf('2d', [{ ...row.obstacle, z: 15 }]);
        expect(errors.some((message) => message.includes('高柱'))).toBe(true);
      });
    } else {
      it(`${row.name}：2D 投影到中道后有无伤解法`, () => {
        const obstacle = {
          ...row.obstacle,
          z: 15,
          ...(row.obstacle.type === 'phase_wall' ? { phase: '2d' } : {}),
        };
        expectClean(chunkOf('2d', [obstacle]));
      });
    }
  }
});

describe('崩塌平台 crumble', () => {
  it('踩上 0.6s 后坠落、3s 后恢复', () => {
    const crumble = new CrumbleObstacle({ type: 'crumble', lane: null, z: 10 }, 1, 10);
    const probe = { x: 0, z: 10, grounded: true, bottomY: 0 };

    crumble.step(DT, 0, { ...probe, grounded: false });
    expect(crumble.phase).toBe('idle');

    crumble.step(DT, 0, probe);
    expect(crumble.phase).toBe('shaking');
    for (let i = 0; i < 34; i++) crumble.step(DT, 0, probe);
    expect(crumble.phase).toBe('shaking');
    for (let i = 0; i < 3; i++) crumble.step(DT, 0, probe);
    expect(crumble.phase).toBe('fallen');
    expect(crumble.isGroundMissing(10)).toBe(true);

    for (let i = 0; i < 179; i++) crumble.step(DT, 0, probe);
    expect(crumble.phase).toBe('fallen');
    crumble.step(DT, 0, probe);
    expect(crumble.phase).toBe('idle');
    expect(crumble.isGroundMissing(10)).toBe(false);
  });

  it('长度必须落在 7.2–7.8m：短了跑过去也不塌，长了起跳也过不去', () => {
    expect(errorsOf('3d', [{ type: 'crumble', lane: null, z: 15, depth: 6 }])).toContain(
      'test: obstacles[0].depth 崩塌平台长度必须是 7.2–7.8m，当前为 6m',
    );
    expect(errorsOf('3d', [{ type: 'crumble', lane: null, z: 15, depth: 9 }])).toHaveLength(1);
  });

  it('不跳必坠；踩上后立刻起跳可以通过', () => {
    const chunk = chunkOf('3d', [{ type: 'crumble', lane: null, z: 10 }]);
    const falling = run(worldOf(chunk));
    expect(falling.reason).toBe('fall');

    let jumped = false;
    const jumping = run(worldOf(chunk), {
      act: (_step, player) => {
        if (!jumped && player.z >= 6.3) {
          jumped = true;
          player.requestJump();
        }
      },
    });
    expect(jumping.reason).toBeNull();
    expect(jumping.z).toBeGreaterThan(13.75);
  });
});

describe('激光门 laser_gate', () => {
  it('常亮缺省；周期激光按 onRatio 点亮，点亮前 0.4s 预警', () => {
    const always = resolveLaserGateParams({ type: 'laser_gate', lane: null, z: 0 });
    expect(always.period).toBeNull();
    expect(laserGateStateAt(always, 5)).toEqual({ on: true, warn: false });

    const periodic = { period: 2.4, onRatio: 0.5, phaseOffset: 0 };
    expect(laserGateStateAt(periodic, 0.6)).toEqual({ on: true, warn: false });
    expect(laserGateStateAt(periodic, 1.3)).toEqual({ on: false, warn: false });
    expect(laserGateStateAt(periodic, 2.1)).toEqual({ on: false, warn: true });
  });

  it('周期激光只在点亮时有碰撞盒', () => {
    const world = worldOf(chunkOf('2d', [{ type: 'laser_gate', lane: 1, z: 10, period: 2.4 }]));
    const probe = { x: 0, z: 0, grounded: true, bottomY: 0 };
    world.update(0.5, probe);
    expect(world.hazards).toHaveLength(1);
    world.update(0.8, probe);
    expect(world.hazards).toHaveLength(0);
    world.update(1.2, probe);
    expect(world.hazards).toHaveLength(1);
  });

  it('常亮激光：站立受击一次，滑铲无伤通过', () => {
    const chunk = chunkOf('2d', [{ type: 'laser_gate', lane: null, z: 10 }]);
    const standing = run(worldOf(chunk));
    expect(standing.stumbles).toBe(1);
    expect(standing.reason).toBeNull();

    const sliding = run(worldOf(chunk), {
      act: (step, player) => {
        if (step === 30) player.requestSlide();
      },
    });
    expect(sliding.stumbles).toBe(0);
    expect(sliding.z).toBeGreaterThan(11);
  });
});

describe('摆锤锯 saw', () => {
  const def = { type: 'saw', lane: 1, z: 0 } as const;
  const params = resolveSawParams(def);

  it('摆幅 ±45°、周期 2.4s：0.6s 到一侧高点，1.8s 到另一侧', () => {
    expect(params.amplitude).toBeCloseTo(Math.PI / 4, 9);
    expect(sawAngleAt(params, 0.6)).toBeCloseTo(Math.PI / 4, 9);
    expect(sawAngleAt(params, 1.8)).toBeCloseTo(-Math.PI / 4, 9);
    expect(sawBladeCenter(params, 0).y).toBeCloseTo(1.0, 9);
  });

  it('高点时下沿高于滑铲、低于站立：站姿过不去，滑铲过得去', () => {
    const box = sawBladeBox(params, 0, 10, Math.PI / 4);
    expect(box.minY).toBeGreaterThan(CONFIG.player.slideHeight + 0.3);
    expect(box.minY).toBeLessThan(CONFIG.player.standHeight - 0.1);
    expect(box.maxY).toBeLessThan(2.3);
    expect(box.minX).toBeCloseTo(-CONFIG.obstacle.saw.bladeThickness / 2, 9);
  });

  it('站姿在任何相位都会被锯到', () => {
    for (const entryTime of [0, 0.3, 0.6, 0.9]) {
      const world = worldOf(chunkOf('2d', [{ type: 'saw', lane: 1, z: 12 }]));
      world.reset(entryTime);
      const result = run(world, { steps: 90 });
      const hits = result.stumbles + (result.reason === 'secondHit' ? 1 : 0);
      expect(hits, `t0=${entryTime}`).toBeGreaterThanOrEqual(1);
    }
  });

  it('同一锯片只触发一次：命中后离开判定范围不再重复受击', () => {
    // 相位取成「玩家在锯片摆到远侧高点时穿过它」：命中后两者随即分开
    const world = worldOf(chunkOf('2d', [{ type: 'saw', lane: 1, z: 12 }]));
    world.reset(1.704);
    const result = run(world, { steps: 120 });
    expect(result.stumbles).toBe(1);
    expect(result.reason).toBeNull();
    expect(result.z).toBeGreaterThan(16);
  });

  it('校验器拒绝「站立也能过」的几何：摆幅 ±50°、支点过低', () => {
    expect(
      errorsOf('3d', [{ type: 'saw', lane: 1, z: 10, amplitudeDeg: 50 }]).some((message) =>
        message.includes('站立也能通过'),
      ),
    ).toBe(true);
    expect(
      errorsOf('3d', [{ type: 'saw', lane: 1, z: 10, pivotHeight: 2 }]).some((message) =>
        message.includes('扫到地面'),
      ),
    ).toBe(true);
  });
});

describe('移动块 moving_block', () => {
  it('在 lane 与 laneTo 两条车道之间按余弦来回', () => {
    const block = { type: 'moving_block', lane: 1, z: 0, laneTo: 0 } as const;
    expect(movingBlockXAt(block, 0)).toBeCloseTo(0, 9);
    expect(movingBlockXAt(block, 1.2)).toBeCloseTo(2.5, 9);
    expect(movingBlockXAt(block, 2.4)).toBeCloseTo(0, 9);
  });

  it('low 是贴地实体块（可跳），high 下沿 1.1m（只能滑铲）', () => {
    const low = worldOf(chunkOf('3d', [{ type: 'moving_block', lane: 1, z: 10 }]));
    expect(low.solids[0]?.minY).toBe(0);
    expect(low.solids[0]?.maxY).toBe(CONFIG.obstacle.movingBlock.height);

    const high = worldOf(
      chunkOf('3d', [{ type: 'moving_block', lane: 1, z: 10, variant: 'high' }]),
    );
    expect(high.solids[0]?.minY).toBe(CONFIG.obstacle.movingBlock.highBottom);
  });

  it('撞上即失败；3D 换到它不去的车道可以避开', () => {
    const chunk = chunkOf('3d', [{ type: 'moving_block', lane: 1, z: 10, laneTo: 0 }]);
    // 相位取成「玩家到达时移动块正好回到 lane 1」
    const world = worldOf(chunk);
    world.reset(2.4 - 9.15 / CONFIG.run.speed);
    const hitAtLane = run(world, { laneX: 0 });
    expect(hitAtLane.reason).toBe('leftBehind');

    const dodged = run(worldOf(chunk), { laneX: -2.5 });
    expect(dodged.reason).toBeNull();
    expect(dodged.z).toBeGreaterThan(12);
  });

  it('laneTo 必须与 lane 不同', () => {
    expect(
      errorsOf('3d', [{ type: 'moving_block', lane: 1, z: 10, laneTo: 1 }]).some((message) =>
        message.includes('laneTo 必须与 lane 不同'),
      ),
    ).toBe(true);
  });
});

describe('相位墙 phase_wall', () => {
  const wall = { type: 'phase_wall', lane: null, z: 10, variant: 'upper', phase: '2d' } as const;

  it('只在自己的维度里是实体：另一个维度下既不阻挡也不受击', () => {
    const world = worldOf(chunkOf('2d', [wall]), '3d');
    expect(world.solids).toHaveLength(0);
    expect(world.hazards).toHaveLength(0);

    world.setMode('2d');
    expect(world.solids).toHaveLength(1);
    expect(world.hazards).toHaveLength(1);
    expect(world.solids[0]?.minY).toBe(CONFIG.obstacle.phaseWall.upperBottom);
    expect(world.solids[0]?.maxY).toBe(CONFIG.obstacle.phaseWall.upperTop);
  });

  it('下带 0–1.1m、上带 1.1–3.5m；站立撞上即失败', () => {
    const lower = worldOf(chunkOf('2d', [{ ...wall, variant: 'lower' }]));
    expect(lower.solids[0]?.minY).toBe(0);
    expect(lower.solids[0]?.maxY).toBe(CONFIG.obstacle.phaseWall.lowerTop);

    const upper = run(worldOf(chunkOf('2d', [wall])));
    expect(upper.reason).toBe('leftBehind');
    const lowerHit = run(worldOf(chunkOf('2d', [{ ...wall, variant: 'lower' }])));
    expect(lowerHit.reason).toBe('leftBehind');
  });

  it('相位必须写明且与 chunk 维度一致', () => {
    expect(errorsOf('2d', [{ type: 'phase_wall', lane: null, z: 10 }])).toContain(
      'test: obstacles[0].phase 相位墙必须写明相位 "2d" / "3d"',
    );
    expect(errorsOf('2d', [{ ...wall, phase: '3d' }])).toContain(
      'test: obstacles[0].phase 相位墙的相位 "3d" 必须与 chunk 维度 "2d" 一致',
    );
  });
});

describe('弹跳板 jump_pad', () => {
  it('踩上后固定弹到 4m 高', () => {
    expect(jumpPadLaunchSpeed()).toBeCloseTo(Math.sqrt(2 * CONFIG.jump.gravity * 4), 9);
    const result = run(worldOf(chunkOf('3d', [{ type: 'jump_pad', lane: 1, z: 10 }])), {
      steps: 120,
    });
    expect(result.maxY).toBeCloseTo(CONFIG.obstacle.jumpPad.height, 2);
    expect(result.reason).toBeNull();
    expect(result.stumbles).toBe(0);
  });

  it('落地点之后的反应区内有障碍会被校验器拒绝', () => {
    const errors = errorsOf('2d', [
      { type: 'jump_pad', lane: 1, z: 5 },
      { type: 'pillar', lane: 1, z: 18 },
    ]);
    expect(errors).toContain('test: 2D 中道没有可通过的跳 / 滑路线（投影后必死）');
  });
});

describe('轻障碍与连续受击', () => {
  it('地刺：站立受击一次，恢复期再撞另一个轻障碍 → 连续受击失败', () => {
    const result = run(
      worldOf(
        chunkOf('2d', [
          { type: 'spike', lane: 1, z: 8 },
          { type: 'spike', lane: 1, z: 20 },
        ]),
      ),
    );
    expect(result.stumbles).toBe(1);
    expect(result.reason).toBe('secondHit');
  });

  it('校验器：未知字段、lane 约束、断崖长度', () => {
    expect(errorsOf('3d', [{ type: 'pillar', lane: 1, z: 10, period: 2 }])).toContain(
      'test: obstacles[0].period 不是 pillar 的字段',
    );
    expect(errorsOf('3d', [{ type: 'saw', lane: null, z: 10 }])).toContain(
      'test: obstacles[0].lane saw 必须指定车道 0–2',
    );
    expect(errorsOf('3d', [{ type: 'gap', lane: null, z: 10, depth: 9 }])).toContain(
      'test: obstacles[0].depth 断崖长度 9m 超过单跳可越过上限 7.5m',
    );
  });
});

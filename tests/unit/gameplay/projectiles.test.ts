import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../../src/app/config';
import type { DimensionMode } from '../../../src/core/collision/layers';
import { createRng, randomInt, randomRange } from '../../../src/core/rng';
import { createChunkRuntime, type ChunkRuntime } from '../../../src/gameplay/chunks/ChunkRuntime';
import { ChunkSpawner, type SwitchPlan } from '../../../src/gameplay/chunks/ChunkSpawner';
import type { ChunkDefinition, ChunkObstacleDef } from '../../../src/gameplay/chunks/ChunkTypes';
import { CHUNK_MANIFEST } from '../../../src/gameplay/chunks/data';
import { ChunkWorld } from '../../../src/gameplay/chunks/ChunkWorld';
import { obstacleLanes } from '../../../src/gameplay/chunks/obstacles/ObstacleRegistry';
import { jumpPadFlightDistance } from '../../../src/gameplay/jumpMetrics';
import { laneCenterAt } from '../../../src/gameplay/LaneSystem';
import { PlayerController, type PlayerDeathReason } from '../../../src/gameplay/PlayerController';
import { missileBand } from '../../../src/gameplay/projectiles/Missile';
import {
  ProjectileSpawner,
  resolveLaunch,
  type Projectile,
  type ProjectileKind,
  type ProjectileLaunch,
  type ProjectileSpawnContext,
} from '../../../src/gameplay/projectiles/ProjectileSpawner';
import { RunManager } from '../../../src/gameplay/RunManager';
import { computeSwitchSafetyWindowLength } from '../../../src/gameplay/switchSafety';

const DT = CONFIG.loop.fixedDt;
const SPEED = CONFIG.run.speed;
const CENTER_X = laneCenterAt(1);

/** 直接构造 chunk（不经校验器）：测试需要摆放校验器会拒绝的密集障碍 */
function runtimeOf(
  dimension: DimensionMode,
  obstacles: readonly ChunkObstacleDef[],
  startZ = 0,
  index = 0,
  length = 40,
): ChunkRuntime {
  const definition: ChunkDefinition = {
    id: `test-${dimension}-${index}`,
    dimension,
    length,
    curve: null,
    obstacles,
  };
  return createChunkRuntime(definition, index, startZ, 0);
}

function contextOf(
  playerZ: number,
  playerSpeed: number,
  mode: DimensionMode,
  chunks: readonly ChunkRuntime[] = [],
  overrides: Partial<ProjectileSpawnContext> = {},
): ProjectileSpawnContext {
  return {
    playerZ,
    playerSpeed,
    mode,
    chunks,
    stable: true,
    stumbling: false,
    playerLane: 1,
    upcomingSwitch: null,
    ...overrides,
  };
}

interface SimResult {
  readonly stumbles: number;
  readonly reason: PlayerDeathReason | null;
  readonly z: number;
  readonly maxY: number;
}

/**
 * 真实控制器 + ChunkWorld + 飞行物生成器跑一段；act 在每个逻辑步开始时给输入。
 * 生成器只推进测试里手动摆放的飞行物（stable = false 关闭自动生成）。
 */
function simulate(options: {
  readonly mode?: DimensionMode;
  readonly laneX?: number;
  readonly chunks?: readonly ChunkRuntime[];
  readonly steps?: number;
  readonly spawner?: ProjectileSpawner;
  readonly act?: (step: number, player: PlayerController, stumbles: number) => void;
}): SimResult {
  const mode = options.mode ?? '3d';
  const laneX = options.laneX ?? CENTER_X;
  const world = new ChunkWorld();
  world.sync(options.chunks ?? []);
  world.setMode(mode);
  if (options.spawner !== undefined) world.attach(options.spawner);

  const run = new RunManager();
  let stumbles = 0;
  const player = new PlayerController(run, {
    onStumble: () => {
      stumbles += 1;
    },
  });
  let maxY = 0;
  for (let step = 0; step < (options.steps ?? 240); step += 1) {
    options.spawner?.update(
      DT,
      contextOf(player.z, player.forwardSpeed, mode, options.chunks, { stable: false }),
    );
    world.update(DT, { x: laneX, z: player.z, grounded: player.isGrounded, bottomY: player.y });
    options.act?.(step, player, stumbles);
    run.advance(DT);
    player.update(DT, { laneX, laneChanging: false, world });
    maxY = Math.max(maxY, player.y);
    if (player.isDead) break;
  }
  return { stumbles, reason: player.deadReason, z: player.z, maxY };
}

const LAUNCH: ProjectileLaunch = resolveLaunch(SPEED, 0.5) as ProjectileLaunch;
/** 玩家从 z = 0 起跑时的会合点 */
const MEET_Z = SPEED * LAUNCH.leadTime;

/** 摆一个指定类型 / 车道的飞行物，并让真实控制器从 z = 0 跑过去 */
function runAt(
  kind: ProjectileKind,
  lane: number,
  options: {
    readonly mode?: DimensionMode;
    readonly laneX?: number;
    readonly steps?: number;
    readonly chunks?: readonly ChunkRuntime[];
    readonly act?: (step: number, player: PlayerController, stumbles: number) => void;
  } = {},
): SimResult {
  const spawner = new ProjectileSpawner();
  expect(spawner.spawn(kind, lane, LAUNCH, 0, MEET_Z)).not.toBeNull();
  return simulate({
    spawner,
    mode: options.mode,
    laneX: options.laneX,
    chunks: options.chunks,
    steps: options.steps,
    act: options.act,
  });
}

describe('飞行物：生成距离、弹速与预警', () => {
  it('弹速自适应：距离 ∈ [35, 50]m、弹速 ∈ [20, 28] m/s、预警 ≥ 1.4s', () => {
    const { spawnMinDistance, spawnMaxDistance, speedMin, speedMax, warnLeadTime } =
      CONFIG.projectiles;
    for (const fraction of [0, 0.25, 0.5, 0.75, 1]) {
      const launch = resolveLaunch(SPEED, fraction);
      expect(launch).not.toBeNull();
      if (launch === null) continue;
      expect(launch.distance).toBeGreaterThanOrEqual(spawnMinDistance);
      expect(launch.distance).toBeLessThanOrEqual(spawnMaxDistance);
      expect(launch.speed).toBeGreaterThanOrEqual(speedMin);
      expect(launch.speed).toBeLessThanOrEqual(speedMax);
      expect(launch.leadTime).toBeGreaterThanOrEqual(warnLeadTime - 1e-9);
      // 距离 = (弹速 + 玩家速度) × 预警时长
      expect(launch.distance).toBeCloseTo((launch.speed + SPEED) * launch.leadTime, 9);
    }
  });

  it('玩家速度异常（过渡脚本速度）时区间为空，不生成', () => {
    // 速度 30：下限 max(20, 35 / 1.4 − 30) = 20、上限 min(28, 50 / 1.4 − 30) = 5.71 → 空
    expect(resolveLaunch(30, 0.5)).toBeNull();
    // 速度 40：上限 50 / 1.4 − 40 = −4.29 < 20 → 空
    expect(resolveLaunch(40, 0.5)).toBeNull();
  });

  it('空旷世界里按间隔生成：起跑 60m 内不生成，三种高度导弹都会出现（无陨石），池不溢出', () => {
    const spawned: Projectile[] = [];
    const spawner = new ProjectileSpawner({
      onSpawn: (projectile) => spawned.push({ ...projectile, warning: { ...projectile.warning } }),
    });
    let z = 0;
    for (let step = 0; step < 120 * 60; step += 1) {
      spawner.update(DT, contextOf(z, SPEED, '3d'));
      z += SPEED * DT;
      expect(spawner.activeCount).toBeLessThanOrEqual(CONFIG.projectiles.poolSize);
    }
    expect(spawned.length).toBeGreaterThanOrEqual(8);
    expect(new Set(spawned.map((projectile) => projectile.kind))).toEqual(
      new Set(['missile_slide', 'missile_run', 'missile_jump']),
    );
    for (const projectile of spawned) {
      expect(projectile.leadTime).toBeGreaterThanOrEqual(CONFIG.projectiles.warnLeadTime);
      expect(projectile.speed).toBeGreaterThanOrEqual(CONFIG.projectiles.speedMin);
      expect(projectile.speed).toBeLessThanOrEqual(CONFIG.projectiles.speedMax);
      // 起跑保护：生成时玩家已跑过 60m
      const playerZ = projectile.spawnZ - (projectile.speed + SPEED) * projectile.leadTime;
      expect(playerZ).toBeGreaterThanOrEqual(CONFIG.projectiles.startGraceDistance);
      // 预警标在会合点
      expect(projectile.warning.meetZ).toBeCloseTo(playerZ + SPEED * projectile.leadTime, 6);
    }
  });

  it('生成的飞行物在预警时长内与玩家会合', () => {
    const spawner = new ProjectileSpawner();
    const projectile = spawner.spawn('missile_run', 1, LAUNCH, 0, MEET_Z);
    expect(projectile).not.toBeNull();
    if (projectile === null) return;
    let z = 0;
    let metAt: number | null = null;
    for (let step = 0; step < 200 && metAt === null; step += 1) {
      spawner.update(DT, contextOf(z, SPEED, '3d'));
      z += SPEED * DT;
      if (projectile.z <= z) metAt = z;
    }
    expect(metAt).not.toBeNull();
    // 会合发生在生成后 leadTime（≥ warnLeadTime），会合点与预警标的位置一致
    expect(metAt ?? 0).toBeCloseTo(MEET_Z, 0);
    expect(projectile.elapsed).toBeGreaterThanOrEqual(CONFIG.projectiles.warnLeadTime - DT);
  });
});

describe('飞行物：会合区安全（不与固定障碍重叠成必死组合）', () => {
  /** 把生成器直接推进到「冷却结束」并尝试一次，返回这次生成的飞行物（没有则 null） */
  function attempt(
    chunks: readonly ChunkRuntime[],
    overrides: Partial<ProjectileSpawnContext> = {},
  ): Projectile | null {
    const spawned: Projectile[] = [];
    const spawner = new ProjectileSpawner({ onSpawn: (projectile) => spawned.push(projectile) });
    spawner.update(
      CONFIG.projectiles.intervalMin + 0.1,
      contextOf(100, SPEED, '3d', chunks, overrides),
    );
    return spawned[0] ?? null;
  }

  const MEET = 100 + SPEED * CONFIG.projectiles.warnLeadTime;
  /** 从 100m 起的一段 chunk：z 写相对 chunk 起点的值 */
  const around = (dimension: DimensionMode, obstacles: readonly ChunkObstacleDef[]): ChunkRuntime =>
    runtimeOf(dimension, obstacles, 100);

  it('会合区（前 before / 后 after）内同车道有固定障碍时不在该车道生成', () => {
    // 障碍落在所有类型的最小区间 [MEET − 4.3, MEET + 4.7] 内：任何类型都不会选这条车道
    const blocked = attempt([around('3d', [{ type: 'guardrail', lane: 0, z: MEET - 100 }])]);
    expect(blocked).not.toBeNull();
    expect(blocked?.lane).not.toBe(0);

    // 障碍在会合区之外：三条车道都可以被选中（2026-12-16 起任意车道出导弹），玩家车道权重更高
    const counts = [0, 0, 0];
    for (let seed = 1; seed <= 60; seed += 1) {
      const spawner = new ProjectileSpawner({}, seed);
      spawner.update(
        CONFIG.projectiles.intervalMin + 0.1,
        contextOf(100, SPEED, '3d', [around('3d', [{ type: 'guardrail', lane: 1, z: MEET - 100 - 8 }])]),
      );
      const lane = spawner.slots.find((slot) => slot.active)?.lane;
      if (lane !== undefined) counts[lane] = (counts[lane] ?? 0) + 1;
    }
    // 三车道都能出（玩家车道 1 权重 2，其余各 1 → 约 50% / 25% / 25%）
    expect(counts.every((count) => count > 0)).toBe(true);
    expect(counts[1] ?? 0).toBeGreaterThan(counts[0] ?? 0);
    expect(counts[1] ?? 0).toBeGreaterThan(counts[2] ?? 0);
  });

  it('随机摆放障碍：每次生成的会合区里，同车道都没有固定障碍', () => {
    for (let seed = 1; seed <= 30; seed += 1) {
      const rng = createRng(seed);
      const defs: ChunkObstacleDef[] = Array.from({ length: 8 }, () => ({
        type: 'guardrail',
        lane: randomInt(rng, 0, 2),
        z: randomRange(rng, 4, 36),
      }));
      const chunks = [runtimeOf('3d', defs, 100, 0), runtimeOf('3d', defs, 140, 1)];
      const spawned: Projectile[] = [];
      const spawner = new ProjectileSpawner(
        { onSpawn: (projectile) => spawned.push({ ...projectile }) },
        seed,
      );
      let z = 100;
      for (let step = 0; step < 6 * 60; step += 1) {
        spawner.update(DT, contextOf(z, SPEED, '3d', chunks));
        z += SPEED * DT;
      }
      expect(spawned.length, `seed ${seed}`).toBeGreaterThan(0);
      for (const projectile of spawned) {
        const { before, after } = CONFIG.projectiles.clearance[projectile.kind];
        for (const chunk of chunks) {
          for (const obstacle of chunk.obstacles) {
            if (obstacle.lane !== projectile.lane) continue;
            const overlaps =
              obstacle.end + CONFIG.player.radius > projectile.meetZ - before &&
              obstacle.start - CONFIG.player.radius < projectile.meetZ + after;
            expect(overlaps, `seed ${seed} ${projectile.kind} lane ${projectile.lane}`).toBe(false);
          }
        }
      }
    }
  });

  it('全宽障碍让所有车道都不生成', () => {
    expect(attempt([around('3d', [{ type: 'low_bar', lane: null, z: MEET - 100 }])])).toBeNull();
  });

  it('弹跳板的飞行区也算占位：会合点落在落地点之前不生成', () => {
    const pad = around('3d', [{ type: 'jump_pad', lane: 1, z: MEET - 100 - 12 }]);
    expect(attempt([pad])?.lane).not.toBe(1);
  });

  it('2D 下所有车道的障碍都投影到中道：任何车道的障碍都会阻止生成', () => {
    const spawned = attempt([around('2d', [{ type: 'guardrail', lane: 0, z: MEET - 100 }])], {
      mode: '2d',
    });
    expect(spawned).toBeNull();
  });

  it('密集障碍的 2D 轨道上始终不生成', () => {
    let spawned = 0;
    const spawner = new ProjectileSpawner({ onSpawn: () => (spawned += 1) });
    const chunks: ChunkRuntime[] = [];
    for (let i = 0; i < 20; i += 1) {
      chunks.push(
        runtimeOf(
          '2d',
          [3, 8, 13, 18, 23, 28, 33, 38].map((z) => ({ type: 'guardrail', lane: 1, z })),
          i * 40,
          i,
        ),
      );
    }
    let z = 0;
    for (let step = 0; step < 60 * 60; step += 1) {
      spawner.update(DT, contextOf(z, SPEED, '2d', chunks));
      z += SPEED * DT;
    }
    expect(spawned).toBe(0);
  });

  it('换维切点到落地安全窗之间不生成', () => {
    const plan: SwitchPlan = { distance: MEET - 8, mode: '2d', adjustment: 'normal' };
    expect(attempt([], { upcomingSwitch: plan })).toBeNull();
    const far: SwitchPlan = { distance: MEET + 60, mode: '2d', adjustment: 'normal' };
    expect(attempt([], { upcomingSwitch: far })).not.toBeNull();
  });

  it('维度过渡中 / 受击恢复中不生成', () => {
    expect(attempt([], { stable: false })).toBeNull();
    expect(attempt([], { stumbling: true })).toBeNull();
  });

  it('对象池：池满不再生成，飞行物结束后槽位复用', () => {
    const spawner = new ProjectileSpawner();
    for (let i = 0; i < CONFIG.projectiles.poolSize; i += 1) {
      expect(spawner.spawn('missile_slide', 1, LAUNCH, 0, MEET_Z)).not.toBeNull();
    }
    expect(spawner.spawn('missile_slide', 1, LAUNCH, 0, MEET_Z)).toBeNull();
    expect(spawner.activeCount).toBe(CONFIG.projectiles.poolSize);

    let z = 0;
    for (let step = 0; step < 10 * 60; step += 1) {
      spawner.update(DT, contextOf(z, SPEED, '3d', [], { stable: false }));
      z += SPEED * DT;
    }
    expect(spawner.activeCount).toBe(0);
    expect(spawner.spawn('missile_jump', 0, LAUNCH, z, z + MEET_Z)).not.toBeNull();
  });

  it('正式轨道（清单 + 换维排期）上生成的每个飞行物，会合区里同车道都没有固定障碍，也不落在切点禁区', () => {
    for (const seed of [1, 2, 3]) {
      const spawner = new ChunkSpawner({ manifest: CHUNK_MANIFEST, seed });
      const violations: string[] = [];
      let spawned = 0;
      let mode: DimensionMode = '3d';
      const radius = CONFIG.player.radius;
      const projectiles = new ProjectileSpawner(
        {
          onSpawn: (projectile) => {
            spawned += 1;
            const { before, after } = CONFIG.projectiles.clearance[projectile.kind];
            const zoneStart = projectile.meetZ - before;
            const zoneEnd = projectile.meetZ + after;
            for (const chunk of spawner.chunks) {
              for (const obstacle of chunk.obstacles) {
                const lanes = obstacleLanes(obstacle.def);
                const inLane =
                  mode === '2d' || lanes.includes(null) || lanes.includes(projectile.lane);
                if (!inLane) continue;
                const end =
                  obstacle.kind === 'jump_pad'
                    ? obstacle.end + radius + jumpPadFlightDistance()
                    : obstacle.end;
                if (end + radius > zoneStart && obstacle.start - radius < zoneEnd) {
                  violations.push(
                    `${projectile.kind}@${projectile.lane} 会合 ${projectile.meetZ.toFixed(1)} 与 ${chunk.definition.id} 的 ${obstacle.kind}@${obstacle.z.toFixed(1)} 重叠`,
                  );
                }
              }
            }
            const plan = spawner.upcomingSwitch;
            if (plan !== null) {
              const windowEnd = plan.distance + computeSwitchSafetyWindowLength(SPEED, plan.mode);
              if (
                zoneEnd > plan.distance - CONFIG.projectiles.switchMargin &&
                zoneStart < windowEnd
              ) {
                violations.push(
                  `${projectile.kind} 会合 ${projectile.meetZ.toFixed(1)} 落在切点 ${plan.distance} 禁区`,
                );
              }
            }
          },
        },
        seed,
      );

      let z = 0;
      for (let step = 0; step < 6000; step += 1) {
        spawner.update(z);
        const plan = spawner.upcomingSwitch;
        const switched = spawner.consumeSwitch(z);
        if (switched !== null) mode = switched;
        projectiles.update(DT, contextOf(z, SPEED, mode, spawner.chunks, { upcomingSwitch: plan }));
        z += SPEED * DT;
      }
      expect(spawned, `seed ${seed}`).toBeGreaterThan(5);
      expect(violations, `seed ${seed}`).toEqual([]);
    }
  });
});

describe('飞行物：躲法', () => {
  /** 会合点前 distance 米起跳 */
  const jumpAt = (distance: number) => ({
    act: (_step: number, player: PlayerController) => {
      if (player.z >= MEET_Z - distance && player.isGrounded) player.requestJump();
    },
  });
  /** 会合点前 distance 米按一次滑铲（0.6s ≈ 6.6m） */
  const slideAt = (distance: number) => {
    let pressed = false;
    return {
      act: (_step: number, player: PlayerController) => {
        if (!pressed && player.z >= MEET_Z - distance) {
          player.requestSlide();
          pressed = true;
        }
      },
    };
  };

  it('导弹三种高度各有唯一躲法：滑铲高度只能跳、奔跑高度滑铲/跳都行、跳跃高度不要起跳（碰到即失败 hitProjectile）', () => {
    // 1) 滑铲高度 missile_slide：站立 / 滑铲都命中，必须跳跃越过
    expect(runAt('missile_slide', 1).reason, '滑铲高度·站立').toBe('hitProjectile');
    expect(runAt('missile_slide', 1, slideAt(3)).reason, '滑铲高度·滑铲').toBe('hitProjectile');
    const slideJumped = runAt('missile_slide', 1, jumpAt(4));
    expect(slideJumped.stumbles, '滑铲高度·跳跃').toBe(0);
    expect(slideJumped.reason, '滑铲高度·跳跃').toBeNull();

    // 2) 正常奔跑高度 missile_run：站立命中；滑铲从下方、跳跃从上方都能躲
    expect(runAt('missile_run', 1).reason, '奔跑高度·站立').toBe('hitProjectile');
    const runSlid = runAt('missile_run', 1, slideAt(3));
    expect(runSlid.stumbles, '奔跑高度·滑铲').toBe(0);
    expect(runSlid.reason, '奔跑高度·滑铲').toBeNull();
    const runJumped = runAt('missile_run', 1, jumpAt(4));
    expect(runJumped.stumbles, '奔跑高度·跳跃').toBe(0);
    expect(runJumped.reason, '奔跑高度·跳跃').toBeNull();

    // 3) 第一次跳跃高度 missile_jump：站立 / 滑铲从下方通过；起跳时身体穿过该高度带 → 命中
    const jumpStanding = runAt('missile_jump', 1);
    expect(jumpStanding.stumbles, '跳跃高度·站立').toBe(0);
    expect(jumpStanding.reason, '跳跃高度·站立').toBeNull();
    const jumpSlid = runAt('missile_jump', 1, slideAt(3));
    expect(jumpSlid.stumbles, '跳跃高度·滑铲').toBe(0);
    expect(jumpSlid.reason, '跳跃高度·滑铲').toBeNull();
    expect(runAt('missile_jump', 1, jumpAt(4)).reason, '跳跃高度·起跳').toBe('hitProjectile');
  });

  it('导弹判定盒：三个高度带分别对齐滑铲 / 正常奔跑 / 第一次跳跃，互不重叠', () => {
    const { standHeight, slideHeight } = CONFIG.player;
    const g = CONFIG.jump.gravity;
    const v = CONFIG.jump.firstJumpSpeed;
    const apex = (v * v) / (2 * g);
    const slide = missileBand('missile_slide');
    const run = missileBand('missile_run');
    const jump = missileBand('missile_jump');
    const slideTop = slide.bottom + slide.height;
    const runTop = run.bottom + run.height;
    const jumpTop = jump.bottom + jump.height;

    // 从低到高三个独立高度带，都在地面之上
    expect(slide.bottom).toBeGreaterThan(0);
    expect(slideTop).toBeLessThan(run.bottom);
    expect(runTop).toBeLessThan(jump.bottom);
    expect(jumpTop).toBeGreaterThan(jump.bottom);

    // 1) 滑铲高度：压在滑铲碰撞高度（0.9m）以内（站立 / 滑铲都会撞上），首跳脚底高于盒顶 ≥ 0.3s（跳得过）
    expect(slideTop).toBeLessThanOrEqual(slideHeight);
    const slideDisc = v * v - 2 * g * slideTop;
    expect(slideDisc).toBeGreaterThan(0);
    expect((2 * Math.sqrt(slideDisc)) / g).toBeGreaterThanOrEqual(0.3);

    // 2) 正常奔跑高度：高于滑铲（滑得过）、低于站立身高（站着必撞）；首跳脚底高于盒顶 ≥ 0.3s（跳得过）
    expect(run.bottom).toBeGreaterThan(slideHeight);
    expect(runTop).toBeLessThan(standHeight);
    const runDisc = v * v - 2 * g * runTop;
    expect(runDisc).toBeGreaterThan(0);
    expect((2 * Math.sqrt(runDisc)) / g).toBeGreaterThanOrEqual(0.3);

    // 3) 第一次跳跃高度：下沿高于站立身高（站着 / 滑铲从下方安全通过）；
    //    首跳最高点时脚底约 2.2m、身体顶约 4.0m，高度带落在起跳后的身体范围内 → 起跳会撞上
    expect(jump.bottom).toBeGreaterThan(standHeight);
    expect(jump.bottom).toBeGreaterThan(apex);
    expect(jumpTop).toBeLessThan(apex + standHeight);
  });

  it('删除的陨石不会再生成：配置与生成器里都没有 meteor', () => {
    expect('meteor' in CONFIG.projectiles).toBe(false);
    expect('meteor' in CONFIG.projectiles.clearance).toBe(false);
    const kinds: ProjectileKind[] = ['missile_slide', 'missile_run', 'missile_jump'];
    expect(kinds).not.toContain('meteor');
  });

  it('2D 投影：侧车道的导弹在 2D 下收拢到中道，碰到中道的玩家即失败', () => {
    const hit = runAt('missile_run', 0, { mode: '2d', laneX: CENTER_X });
    expect(hit.stumbles).toBe(0);
    expect(hit.reason).toBe('hitProjectile');
    // 3D 下侧车道的导弹碰不到中道的玩家
    const miss = runAt('missile_run', 0, { mode: '3d', laneX: CENTER_X });
    expect(miss.stumbles).toBe(0);
    expect(miss.reason).toBeNull();
  });

  it('导弹走致命层：不进入普通 hazard 列表；受击减速恢复期碰到导弹同样直接判被导弹击中死亡', () => {
    const spawner = new ProjectileSpawner();
    spawner.spawn('missile_run', 1, LAUNCH, 0, MEET_Z);
    const world = new ChunkWorld();
    world.setMode('3d');
    world.attach(spawner);
    expect(world.hazards.length).toBe(0);
    expect(world.projectileHazards.length).toBe(1);

    const once = runAt('missile_run', 1, { steps: 360 });
    expect(once.stumbles).toBe(0);
    expect(once.reason).toBe('hitProjectile');

    // 先在会合点前 4m 撞上轻障碍进入 Stumble（减速恢复期），再被导弹碰到：仍为「被导弹击中」
    const chunks = [
      runtimeOf(
        '3d',
        [{ type: 'guardrail', lane: 1, z: MEET_Z - 4 }],
        0,
        0,
        Math.ceil(MEET_Z + 12),
      ),
    ];
    const duringStumble = runAt('missile_run', 1, { chunks, steps: 480 });
    expect(duringStumble.stumbles).toBe(1);
    expect(duringStumble.reason).toBe('hitProjectile');
  });
});

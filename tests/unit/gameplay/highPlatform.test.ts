import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../../src/app/config';
import type { DimensionMode } from '../../../src/core/collision/layers';
import { createChunkRuntime, type ChunkRuntime } from '../../../src/gameplay/chunks/ChunkRuntime';
import { ChunkSpawner } from '../../../src/gameplay/chunks/ChunkSpawner';
import type { ChunkDefinition, ChunkObstacleDef } from '../../../src/gameplay/chunks/ChunkTypes';
import { validateChunk } from '../../../src/gameplay/chunks/ChunkValidator';
import { ChunkWorld } from '../../../src/gameplay/chunks/ChunkWorld';
import { CHUNK_MANIFEST } from '../../../src/gameplay/chunks/data';
import {
  obstacleHalfSpan,
  obstacleLanes,
} from '../../../src/gameplay/chunks/obstacles/ObstacleRegistry';
import { fallDistance, firstJumpHeight } from '../../../src/gameplay/jumpMetrics';
import { laneCenterAt } from '../../../src/gameplay/LaneSystem';
import { generatePickups } from '../../../src/gameplay/pickups/PickupManager';
import { PlayerController, type PlayerDeathReason } from '../../../src/gameplay/PlayerController';
import { RunManager } from '../../../src/gameplay/RunManager';

const DT = CONFIG.loop.fixedDt;
const TOP_Y = CONFIG.obstacle.highPlatform.topY;
const DEPTH = CONFIG.obstacle.depth.high_platform;
const PLATFORM_Z = 20;
/** 单跳落点约在起跳点前方 5.5m：提前 5m 起跳，落在台面起点后约 0.5m */
const JUMP_LEAD = 5;
const PLATFORM_SPAN: readonly [number, number] = [PLATFORM_Z - DEPTH / 2, PLATFORM_Z + DEPTH / 2];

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

interface Sample {
  readonly step: number;
  readonly z: number;
  readonly y: number;
  readonly grounded: boolean;
}

interface SimResult {
  readonly stumbles: number;
  readonly reason: PlayerDeathReason | null;
  readonly samples: readonly Sample[];
  readonly player: PlayerController;
}

/** 真实 PlayerController + ChunkWorld 跑一段；act 在每个逻辑步开始时给输入 */
function simulate(options: {
  readonly chunks: readonly ChunkRuntime[];
  readonly mode: DimensionMode;
  readonly laneX: number;
  readonly steps?: number;
  readonly act?: (step: number, player: PlayerController) => void;
}): SimResult {
  const world = new ChunkWorld();
  world.sync(options.chunks);
  world.setMode(options.mode);
  const run = new RunManager();
  let stumbles = 0;
  const player = new PlayerController(run, {
    onStumble: () => {
      stumbles += 1;
    },
  });
  const samples: Sample[] = [];
  for (let step = 0; step < (options.steps ?? 380); step += 1) {
    world.update(DT, { x: options.laneX, z: player.z, grounded: player.isGrounded, bottomY: player.y });
    options.act?.(step, player);
    run.advance(DT);
    player.update(DT, { laneX: options.laneX, laneChanging: false, world });
    samples.push({ step, z: player.z, y: player.y, grounded: player.isGrounded });
    if (player.isDead) break;
  }
  return { stumbles, reason: player.deadReason, samples, player };
}

/**
 * 在指定 z 处起跳，并在上升到接近首跳顶点时按二段跳。
 * 高台前缘起跳窗口约 6m：`jumpAtZ = start - 9.5m` 附近可落在台面上并留出一段小跑距离。
 */
function doubleJumpAct(jumpAtZ: number): (step: number, player: PlayerController) => void {
  let first = false;
  let second = false;
  return (_step, player) => {
    if (!first && player.z >= jumpAtZ) {
      first = true;
      player.requestJump();
    }
    if (first && !second && !player.isGrounded && player.y >= firstJumpHeight() - 0.02) {
      second = true;
      player.requestJump();
    }
  };
}

function singleJumpAct(jumpAtZ: number): (step: number, player: PlayerController) => void {
  let jumped = false;
  return (_step, player) => {
    if (!jumped && player.z >= jumpAtZ) {
      jumped = true;
      player.requestJump();
    }
  };
}

describe('高台 high_platform', () => {
  it('校验：长度必须 14–18m、必须指定车道、3D / 2D 都合法', () => {
    const short = errorsOf('3d', [{ type: 'high_platform', lane: 1, z: 15, depth: 13 }]);
    expect(short).toContain('test: obstacles[0].depth 高台长度必须是 14–18m，当前为 13m');
    expect(errorsOf('3d', [{ type: 'high_platform', lane: 1, z: 15, depth: 19 }])).toHaveLength(1);
    expect(errorsOf('3d', [{ type: 'high_platform', z: 15, depth: 16 }]).length).toBeGreaterThan(0);
    expect(errorsOf('3d', [{ type: 'high_platform', lane: 1, z: 15, depth: 14 }])).toEqual([]);
    expect(errorsOf('3d', [{ type: 'high_platform', lane: 2, z: 15, depth: 18 }])).toEqual([]);
    expect(errorsOf('2d', [{ type: 'high_platform', lane: 1, z: 15, depth: 16 }])).toEqual([]);
  });

  it('单跳即可落上台面小跑一段；从下方直接跑过不受阻；二段跳同样可落上', () => {
    const runtime = createChunkRuntime(
      chunkOf('3d', [{ type: 'high_platform', lane: 1, z: PLATFORM_Z, depth: DEPTH }]),
      0,
      0,
      0,
    );

    // 不跳：从台面下方直接跑过，高度始终为地面
    const under = simulate({ chunks: [runtime], mode: '3d', laneX: laneCenterAt(1) });
    expect(under.reason).toBeNull();
    expect(under.stumbles).toBe(0);
    expect(under.samples.every((sample) => sample.y === 0 && sample.grounded)).toBe(true);
    expect(under.player.z).toBeGreaterThan(PLATFORM_SPAN[1] + 10);

    // 单跳：脚底最高约 2.204m > 台面 2.0m，一次跳跃即可落上台面小跑一段后从末端落回地面
    expect(firstJumpHeight()).toBeGreaterThan(TOP_Y + 0.15);
    const single = simulate({
      chunks: [runtime],
      mode: '3d',
      laneX: laneCenterAt(1),
      act: singleJumpAct(PLATFORM_SPAN[0] - JUMP_LEAD),
    });
    expect(single.reason).toBeNull();
    expect(single.stumbles).toBe(0);
    const singleMaxY = Math.max(...single.samples.map((sample) => sample.y));
    expect(singleMaxY).toBeGreaterThan(TOP_Y + 0.15);
    expect(Math.abs(single.player.z - under.player.z)).toBeLessThan(0.05);
    const singleDeck = single.samples.filter(
      (sample) => sample.grounded && Math.abs(sample.y - TOP_Y) < 1e-6,
    );
    // 16m 台面 ≈ 1.45s ≈ 87 个逻辑步；单跳自然跑过整段台面
    expect(singleDeck.length).toBeGreaterThan(60);
    const overshoot = CONFIG.run.speed * DT + 0.01;
    expect(
      singleDeck.every(
        (sample) => sample.z >= PLATFORM_SPAN[0] && sample.z <= PLATFORM_SPAN[1] + overshoot,
      ),
    ).toBe(true);
    expect(singleDeck[0]?.z).toBeLessThanOrEqual(PLATFORM_SPAN[0] + 1.5);
    const after = single.samples.filter((sample) => sample.step > (singleDeck.at(-1)?.step ?? 0));
    const backOnGround = after.find((sample) => sample.grounded && sample.y === 0);
    expect(backOnGround).toBeDefined();
    expect(backOnGround?.z ?? 0).toBeGreaterThan(PLATFORM_SPAN[1]);
    expect(backOnGround?.z ?? 0).toBeLessThan(PLATFORM_SPAN[1] + fallDistance(TOP_Y) + 0.6);

    // 二段跳同样可落上台面并跑完台面
    const doubleJump = simulate({
      chunks: [runtime],
      mode: '3d',
      laneX: laneCenterAt(1),
      act: doubleJumpAct(PLATFORM_SPAN[0] - JUMP_LEAD),
    });
    expect(doubleJump.reason).toBeNull();
    const doubleDeck = doubleJump.samples.filter(
      (sample) => sample.grounded && Math.abs(sample.y - TOP_Y) < 1e-6,
    );
    expect(doubleDeck.length).toBeGreaterThan(24);
    expect(
      doubleDeck.every(
        (sample) => sample.z >= PLATFORM_SPAN[0] && sample.z <= PLATFORM_SPAN[1] + overshoot,
      ),
    ).toBe(true);
    // 二段跳会飞得更远才落回台面（仍落在台面范围内并跑完剩余段）
    expect(doubleDeck[0]?.z).toBeLessThanOrEqual(PLATFORM_SPAN[0] + 7.5);
  });

  it('3D 只落在指定车道：其它车道单跳不会落上台面', () => {
    const runtime = createChunkRuntime(
      chunkOf('3d', [{ type: 'high_platform', lane: 0, z: PLATFORM_Z, depth: DEPTH }]),
      0,
      0,
      0,
    );

    const own = simulate({
      chunks: [runtime],
      mode: '3d',
      laneX: laneCenterAt(0),
      act: singleJumpAct(PLATFORM_SPAN[0] - JUMP_LEAD),
    });
    expect(own.reason).toBeNull();
    expect(own.samples.some((sample) => sample.grounded && Math.abs(sample.y - TOP_Y) < 1e-6)).toBe(
      true,
    );

    const other = simulate({
      chunks: [runtime],
      mode: '3d',
      laneX: laneCenterAt(1),
      act: singleJumpAct(PLATFORM_SPAN[0] - JUMP_LEAD),
    });
    expect(other.reason).toBeNull();
    expect(other.samples.some((sample) => sample.grounded && sample.y > 1)).toBe(false);
    expect(Math.max(...other.samples.map((sample) => sample.y))).toBeGreaterThan(TOP_Y);
    expect(other.player.z).toBeGreaterThan(PLATFORM_SPAN[1] + 10);
  });

  it('2D 投影到中道：在台面下方时返回基础地面，台面只接住不高于脚底的支撑面', () => {
    const runtime = createChunkRuntime(
      chunkOf('2d', [{ type: 'high_platform', lane: 0, z: PLATFORM_Z, depth: DEPTH }]),
      0,
      0,
      0,
    );
    const world = new ChunkWorld();
    world.sync([runtime]);
    world.setMode('2d');
    world.update(DT, { x: 0, z: 0, grounded: true, bottomY: 0 });

    // 2D 投影后居中道：x = 0 可站，x = 2.5（原车道）不再有台面
    expect(world.groundHeightAt(0, PLATFORM_Z, TOP_Y)).toBeCloseTo(TOP_Y, 6);
    expect(world.groundHeightAt(0, PLATFORM_Z, 0)).toBe(0);
    expect(world.groundHeightAt(0, PLATFORM_SPAN[0] - 0.1, TOP_Y)).toBe(0);
    expect(world.groundHeightAt(2.5, PLATFORM_Z, TOP_Y)).toBe(0);
    expect(world.groundHeightAt(0, PLATFORM_Z)).toBe(0);

    const single = simulate({
      chunks: [runtime],
      mode: '2d',
      laneX: 0,
      act: singleJumpAct(PLATFORM_SPAN[0] - JUMP_LEAD),
    });
    expect(single.reason).toBeNull();
    const onDeck = single.samples.filter(
      (sample) => sample.grounded && Math.abs(sample.y - TOP_Y) < 1e-6,
    );
    expect(onDeck.length).toBeGreaterThan(60);
    const overshoot = CONFIG.run.speed * DT + 0.01;
    expect(
      onDeck.every((sample) => sample.z >= PLATFORM_SPAN[0] && sample.z <= PLATFORM_SPAN[1] + overshoot),
    ).toBe(true);
  });

  it('台面上沿前进方向排一列金币；站在台面上跑过即可吃到；稀有道具不混在台面金币里', () => {
    const runtime = createChunkRuntime(
      chunkOf('2d', [{ type: 'high_platform', lane: 1, z: PLATFORM_Z, depth: DEPTH }]),
      0,
      0,
      0,
    );
    const pickups = generatePickups(runtime);
    const coins = pickups.filter((pickup) => pickup.kind === 'coin' && pickup.y > TOP_Y);
    expect(coins.length).toBeGreaterThanOrEqual(5);
    for (const coin of coins) {
      expect(coin.z).toBeGreaterThan(PLATFORM_SPAN[0]);
      expect(coin.z).toBeLessThan(PLATFORM_SPAN[1]);
      expect(coin.x).toBeCloseTo(0, 6);
    }
    // 金币在台面上方一个站立身位（站在台面上可吃到，地面跑过吃不到）
    expect(coins.every((coin) => coin.y > TOP_Y + 0.5)).toBe(true);
    // 第二十五批：稀有道具不再替换台面金币
    const specialsAbove = pickups.filter(
      (pickup) =>
        (pickup.kind === 'gem' || pickup.kind === 'shield' || pickup.kind === 'magnet') &&
        pickup.y > TOP_Y,
    );
    expect(specialsAbove).toHaveLength(0);
  });
});

/** 障碍顶部高度（与 ChunkSpawner 的下落路径判定同口径） */
function obstacleTop(obstacle: ChunkObstacleDef): number {
  const o = CONFIG.obstacle;
  switch (obstacle.type) {
    case 'low_bar':
      return o.lowBarBottom + o.lowBarHeight;
    case 'pillar':
      return obstacle.variant === 'tall' ? o.pillarTallHeight : o.pillarShortHeight;
    case 'iron_frame':
      return o.ironFrameHeight;
    case 'guardrail':
      return o.guardrailBottom + o.guardrailHeight;
    case 'gap':
      return 0;
    case 'crumble':
      return 0.2;
    case 'spike':
      return o.spikeHeight;
    case 'laser_gate':
      return o.laser.bottom + o.laser.height;
    case 'saw':
      return o.saw.pivotHeight;
    case 'phase_wall':
      return obstacle.variant === 'upper' ? o.phaseWall.upperTop : o.phaseWall.lowerTop;
    case 'moving_block':
      return obstacle.variant === 'high'
        ? o.movingBlock.highBottom + o.movingBlock.height
        : o.movingBlock.height;
    case 'jump_pad':
      return o.jumpPad.height;
    case 'high_platform':
      return o.highPlatform.topY;
  }
}

/** 把生成器推进到 toZ，收集沿途出现过的全部 chunk */
function collectTrack(seed: number, toZ: number): ChunkRuntime[] {
  const spawner = new ChunkSpawner({ manifest: CHUNK_MANIFEST, seed });
  const seen = new Map<number, ChunkRuntime>();
  for (let z = 0; z <= toZ; z += 5) {
    spawner.update(z);
    for (const chunk of spawner.chunks) {
      if (!seen.has(chunk.index)) seen.set(chunk.index, chunk);
    }
  }
  return [...seen.values()].sort((a, b) => a.index - b.index);
}

describe('高台生成：3D 指定车道 + 2D 随机出现', () => {
  const { minLength, maxLength, landingClearance } = CONFIG.obstacle.highPlatform;
  const drop = fallDistance(TOP_Y);

  it('3D 清单：高台落在某一条车道上，长度合法', () => {
    const platforms = CHUNK_MANIFEST['3d'].flatMap((raw) => {
      const result = validateChunk(raw);
      if (!result.ok) throw new Error(result.errors.join('；'));
      return result.chunk.obstacles.filter((obstacle) => obstacle.type === 'high_platform');
    });
    expect(platforms.length).toBeGreaterThanOrEqual(2);
    const lanes = new Set<number>();
    for (const platform of platforms) {
      expect(platform.lane).not.toBeNull();
      lanes.add(platform.lane ?? -1);
      const depth = platform.depth ?? 0;
      expect(depth).toBeGreaterThanOrEqual(minLength);
      expect(depth).toBeLessThanOrEqual(maxLength);
    }
    // 不同 chunk 分别落在不同车道上
    expect(lanes.size).toBeGreaterThanOrEqual(2);
  });

  it('3D 随机投放：多种子下 3D chunk 出现高台，落在单条车道上且满足占位 / 落点约束', () => {
    let total3d = 0;
    let withPlatform = 0;
    const lanesSeen = new Set<number>();
    const drop = fallDistance(TOP_Y);
    const approach = CONFIG.run.speed * CONFIG.dimension.switchApproachLead;
    for (const seed of [20261220, 20261221, 20261222, 20261223]) {
      const chunks = collectTrack(seed, 1600).filter(
        (chunk) => chunk.definition.dimension === '3d' && chunk.definition.obstacles.length > 0,
      );
      let seedPlatforms = 0;
      for (const chunk of chunks) {
        total3d += 1;
        const platform = chunk.definition.obstacles.find(
          (obstacle) => obstacle.type === 'high_platform',
        );
        if (platform === undefined) continue;
        withPlatform += 1;
        seedPlatforms += 1;
        const def = chunk.definition;
        const depth = platform.depth ?? 0;
        expect(platform.lane).not.toBeNull();
        expect(platform.lane ?? -1).toBeGreaterThanOrEqual(0);
        expect(platform.lane ?? -1).toBeLessThan(CONFIG.world.laneCenters.length);
        expect(depth).toBeGreaterThanOrEqual(minLength);
        expect(depth).toBeLessThanOrEqual(maxLength);
        expect(Number.isInteger(depth)).toBe(true);
        lanesSeen.add(platform.lane ?? -1);
        // 投放后的 chunk 仍然通过校验器
        const check = validateChunk({
          source: 'test',
          data: { id: def.id, dimension: '3d', length: def.length, curve: null, obstacles: def.obstacles },
        });
        expect(check.ok, check.ok ? '' : check.errors.join('；')).toBe(true);

        const start = platform.z - depth / 2;
        const end = platform.z + depth / 2;
        const landing = end + drop;
        expect(landing).toBeLessThan(def.length);
        // 给 chunk 末端的换维进场区留出余量
        expect(end).toBeLessThanOrEqual(def.length - CONFIG.chunk.exitClearance - approach);
        // 程序化投放（stage 缺省）遵循统一安全约束；清单里手放的高台（带 stage）允许
        // 下方通过的低矮动态障碍与落到平台末端后空中越过的矮障碍（由校验器与求解器兜底）
        const procedural = platform.stage === undefined;
        if (!procedural) continue;
        for (const other of def.obstacles) {
          if (other === platform) continue;
          expect(other.type === 'jump_pad', `${def.id} 含 jump_pad 不应投放高台`).toBe(false);
          // 3D：全宽障碍或同一车道上的障碍都不能与平台占位 / 落点相交
          const lanes = obstacleLanes(other);
          const platformLane = platform.lane ?? -1;
          const sameLane = lanes.includes(null) || lanes.includes(platformLane);
          if (!sameLane) continue;
          const near = other.z - obstacleHalfSpan(other);
          const far = other.z + obstacleHalfSpan(other);
          expect(
            far > start - 0.3 && near < end + 0.3,
            `${def.id} z=${other.z} 压到高台 [${start}, ${end}]`,
          ).toBe(false);
          expect(
            far > landing - landingClearance && near < landing + landingClearance,
            `${def.id} z=${other.z} 压到落点 ${landing}`,
          ).toBe(false);
          // 落下途中（末端 → 落地窗前）障碍顶部不能高于当时脚底高度（避免高轻障碍被阴）
          if (far > end - 0.3 && near < landing - landingClearance) {
            const d = Math.max(0, far + CONFIG.player.radius - end);
            const t = d / CONFIG.run.speed;
            const feetY = TOP_Y - 0.5 * CONFIG.jump.gravity * t * t;
            expect(
              obstacleTop(other),
              `${def.id} ${other.type}@${other.z} 下落途中会撞到`,
            ).toBeLessThanOrEqual(feetY + 0.02);
          }
        }
      }
      // 首个可放置的 3D chunk 必定投放：任意种子在 1600m 内都一定见到 3D 高台
      expect(seedPlatforms, `seed ${seed}`).toBeGreaterThan(0);
    }
    expect(total3d).toBeGreaterThan(10);
    expect(withPlatform).toBeGreaterThan(0);
    expect(withPlatform).toBeLessThan(total3d);
    expect(lanesSeen.size).toBeGreaterThanOrEqual(2);

    // 同一种子重放：3D 高台位置完全一致
    const signature = (seed: number): string =>
      collectTrack(seed, 1000)
        .filter((chunk) => chunk.definition.dimension === '3d')
        .map(
          (chunk) =>
            `${chunk.definition.id}:${chunk.obstacles
              .filter((o) => o.kind === 'high_platform')
              .map((o) => `${o.lane}@${o.z}`)
              .join(',')}`,
        )
        .join('|');
    expect(signature(20261220)).toBe(signature(20261220));
  });

  it('2D 随机投放：多种子中有的 2D chunk 出现、有的没有；重复种子可重放', () => {
    let total2d = 0;
    let withPlatform = 0;
    const positions = new Set<string>();
    for (const seed of [20261220, 20261221, 20261222, 20261223]) {
      const chunks = collectTrack(seed, 1600).filter(
        (chunk) => chunk.definition.dimension === '2d' && chunk.definition.obstacles.length > 0,
      );
      for (const chunk of chunks) {
        total2d += 1;
        const platform = chunk.definition.obstacles.find(
          (obstacle) => obstacle.type === 'high_platform',
        );
        if (platform === undefined) continue;
        withPlatform += 1;
        positions.add(`${platform.z}:${platform.depth ?? 0}`);

        const def = chunk.definition;
        const depth = platform.depth ?? 0;
        expect(depth).toBeGreaterThanOrEqual(minLength);
        expect(depth).toBeLessThanOrEqual(maxLength);
        expect(Number.isInteger(depth)).toBe(true);
        expect(platform.lane).not.toBeNull();
        // 投放后的 chunk 仍然通过校验器（入口 / 出口净空、长度、车道）
        const check = validateChunk({
          source: 'test',
          data: { id: def.id, dimension: '2d', length: def.length, curve: null, obstacles: def.obstacles },
        });
        expect(check.ok, check.ok ? '' : check.errors.join('；')).toBe(true);

        const start = platform.z - depth / 2;
        const end = platform.z + depth / 2;
        const landing = end + drop;
        expect(landing).toBeLessThan(def.length);
        const roulette = chunk.definition.obstacles.filter((obstacle) => obstacle !== platform);
        expect(roulette.some((obstacle) => obstacle.type === 'jump_pad')).toBe(false);
        for (const other of roulette) {
          const otherNear = other.z - obstacleHalfSpan(other);
          const otherFar = other.z + obstacleHalfSpan(other);
          // 第三十一批：2D 随机高台所在占位内不再残留任何障碍（不再与障碍叠放）
          expect(
            otherFar > start - 0.3 && otherNear < end + 0.3,
            `${def.id} ${other.type}@${other.z} 仍压在高台占位上`,
          ).toBe(false);
          // 平台末端到落地后 landingClearance 的整段下落走廊也不能有障碍（避免落下被阴）
          expect(
            otherFar > end - 0.3 && otherNear < landing + landingClearance,
            `${def.id} ${other.type}@${other.z} 仍在落下走廊里`,
          ).toBe(false);
          // 给 chunk 末端的换维进场区留出余量
          expect(end).toBeLessThanOrEqual(def.length - CONFIG.chunk.exitClearance - 6.5);
        }
      }
    }
    expect(total2d).toBeGreaterThan(10);
    expect(withPlatform).toBeGreaterThan(0);
    expect(withPlatform).toBeLessThan(total2d);
    expect(positions.size).toBeGreaterThan(1);

    // 同一种子重放：2D chunk 内容完全一致
    const signature = (seed: number): string =>
      collectTrack(seed, 1600)
        .map(
          (chunk) =>
            `${chunk.definition.id}:${chunk.obstacles.map((o) => `${o.kind}@${o.z}`).join(',')}`,
        )
        .join('|');
    expect(signature(20261220)).toBe(signature(20261220));
  });
});



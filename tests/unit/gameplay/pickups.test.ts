import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../../src/app/config';
import type { DimensionMode } from '../../../src/core/collision/layers';
import type { Aabb, CapsuleBounds } from '../../../src/core/collision/shapes';
import { createChunkRuntime, type ChunkRuntime } from '../../../src/gameplay/chunks/ChunkRuntime';
import type { ChunkDefinition } from '../../../src/gameplay/chunks/ChunkTypes';
import { validateChunk } from '../../../src/gameplay/chunks/ChunkValidator';
import { CHUNK_MANIFEST } from '../../../src/gameplay/chunks/data';
import { ChunkWorld } from '../../../src/gameplay/chunks/ChunkWorld';
import {
  firstJumpHeight,
  jumpDistance,
  jumpPadFlightDistance,
} from '../../../src/gameplay/jumpMetrics';
import { laneCenterAt } from '../../../src/gameplay/LaneSystem';
import {
  generatePickups,
  PickupManager,
  pickupBox,
  type Pickup,
} from '../../../src/gameplay/pickups/PickupManager';
import { PlayerController } from '../../../src/gameplay/PlayerController';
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

/** 清单里的全部 chunk（3d + 2d），各占一个 40m 槽位 */
function manifestRuntimes(): ChunkRuntime[] {
  const runtimes: ChunkRuntime[] = [];
  for (const mode of ['3d', '2d'] as const) {
    for (const raw of CHUNK_MANIFEST[mode]) {
      const result = validateChunk(raw);
      if (!result.ok) throw new Error(result.errors.join('；'));
      const index = runtimes.length;
      runtimes.push(createChunkRuntime(result.chunk, index, index * 40, 0));
    }
  }
  return runtimes;
}

/** chunk 在 time 时刻的全部碰撞盒（实体 + 危险 + 致命 + 触发） */
function boxesAt(chunk: ChunkRuntime, time: number): Aabb[] {
  const world = new ChunkWorld();
  world.sync([chunk]);
  world.setMode(chunk.definition.dimension === '2d' ? '2d' : '3d');
  world.reset(time);
  world.update(0, { x: 0, z: 0, grounded: true, bottomY: 0 });
  return [...world.solids, ...world.hazards, ...world.lethalHazards, ...world.triggers];
}

function overlaps(a: Aabb, b: Aabb): boolean {
  return (
    a.minX < b.maxX &&
    a.maxX > b.minX &&
    a.minY < b.maxY &&
    a.maxY > b.minY &&
    a.minZ < b.maxZ &&
    a.maxZ > b.minZ
  );
}

function capsuleOf(x: number, z: number, bottomY: number, height: number): CapsuleBounds {
  return { x, z, radius: CONFIG.player.radius, bottomY, topY: bottomY + height };
}

describe('拾取物：程序化生成', () => {
  const runtimes = manifestRuntimes();

  it('清单里的每个 chunk 都有拾取物，且都在 chunk 范围内、id 唯一、彼此不挤在一起', () => {
    const ids = new Set<number>();
    for (const chunk of runtimes) {
      const pickups = generatePickups(chunk);
      expect(pickups.length, chunk.definition.id).toBeGreaterThan(0);
      for (const pickup of pickups) {
        expect(pickup.z, chunk.definition.id).toBeGreaterThanOrEqual(chunk.startZ + 0.5);
        expect(pickup.z, chunk.definition.id).toBeLessThanOrEqual(chunk.endZ - 0.5);
        expect(ids.has(pickup.id)).toBe(false);
        ids.add(pickup.id);
      }
      for (let i = 0; i < pickups.length; i += 1) {
        for (let j = i + 1; j < pickups.length; j += 1) {
          const a = pickups[i];
          const b = pickups[j];
          if (a === undefined || b === undefined) continue;
          const distance = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
          expect(distance, chunk.definition.id).toBeGreaterThanOrEqual(
            CONFIG.pickups.minSpacing - 1e-6,
          );
        }
      }
    }
  });

  it('同一 chunk 生成结果可复现（按 chunk 序号播种）', () => {
    for (const chunk of runtimes) {
      expect(generatePickups(chunk)).toEqual(generatePickups(chunk));
    }
  });

  it('运行种子参与拾取物生成：同种子可复现，不同种子会改变布局', () => {
    let differs = false;
    for (let index = 0; index < 20 && !differs; index += 1) {
      const runtime = createChunkRuntime(chunkOf('3d', []), index, index * 40, 0);
      const a = generatePickups(runtime, { seed: 11 });
      const b = generatePickups(runtime, { seed: 11 });
      const c = generatePickups(runtime, { seed: 22 });
      expect(a).toEqual(b);
      if (JSON.stringify(a) !== JSON.stringify(c)) differs = true;
    }
    expect(differs).toBe(true);
  });

  it('没有任何拾取物落在障碍的碰撞盒里（多个时刻采样，含动态障碍）', () => {
    for (const chunk of runtimes) {
      const pickups = generatePickups(chunk);
      for (const time of [0, 0.6, 1.2, 1.8]) {
        const boxes = boxesAt(chunk, time);
        for (const pickup of pickups) {
          const box = pickupBox(pickup, pickup.x);
          const hit = boxes.some((obstacleBox) => overlaps(box, obstacleBox));
          expect(hit, `${chunk.definition.id} t=${time} z=${pickup.z.toFixed(2)}`).toBe(false);
        }
      }
    }
  });

  it('3D 下不会出现三车道同时有拾取物（前后 2m 内最多两条车道）', () => {
    const reach = CONFIG.pickups.halfWidth + CONFIG.player.radius;
    const centers = CONFIG.world.laneCenters;
    const lanesOf = (x: number): number[] => {
      const lanes: number[] = [];
      for (let lane = 0; lane < centers.length; lane += 1) {
        if (Math.abs((centers[lane] ?? 0) - x) <= reach) lanes.push(lane);
      }
      if (lanes.length > 0) return lanes;
      let nearest = 0;
      for (let lane = 1; lane < centers.length; lane += 1) {
        if (Math.abs((centers[lane] ?? 0) - x) < Math.abs((centers[nearest] ?? 0) - x)) {
          nearest = lane;
        }
      }
      return [nearest];
    };

    const check = (chunk: ChunkRuntime, pickups: readonly Pickup[]): void => {
      for (const pickup of pickups) {
        const lanes = new Set(lanesOf(pickup.x));
        for (const other of pickups) {
          if (Math.abs(other.z - pickup.z) > CONFIG.pickups.laneWindow) continue;
          for (const lane of lanesOf(other.x)) lanes.add(lane);
        }
        expect(
          lanes.size,
          `${chunk.definition.id} z=${pickup.z.toFixed(1)} 三车道同时有拾取物`,
        ).toBeLessThanOrEqual(CONFIG.pickups.maxSimultaneousLanes);
      }
    };

    for (const chunk of runtimes) {
      if (chunk.definition.dimension !== '3d') continue;
      check(chunk, generatePickups(chunk));
    }

    // 三条车道同一位置都有障碍：只保留两条车道的弧线，第三条整组让位
    const triple = createChunkRuntime(
      chunkOf('3d', [
        { type: 'pillar', lane: 0, z: 20 },
        { type: 'pillar', lane: 1, z: 20 },
        { type: 'pillar', lane: 2, z: 20 },
      ]),
      0,
      0,
      0,
    );
    const pickups = generatePickups(triple);
    check(triple, pickups);
    const arcs = pickups.filter((pickup) => pickup.z > 15 && pickup.z < 25);
    expect(arcs).toHaveLength(CONFIG.pickups.arcFractions.length * 2);
    expect(new Set(arcs.map((pickup) => pickup.x)).size).toBe(2);
  });

  it('2D chunk 的拾取物一律在中道（与障碍的 2D 投影一致）', () => {
    for (const chunk of runtimes) {
      if (chunk.definition.dimension !== '2d') continue;
      for (const pickup of generatePickups(chunk)) {
        expect(pickup.x, chunk.definition.id).toBe(laneCenterAt(1));
      }
    }
  });

  it('贴地的拾取物不会悬在断崖 / 崩塌平台上', () => {
    for (const chunk of runtimes) {
      const pickups = generatePickups(chunk);
      for (const obstacle of chunk.obstacles) {
        if (obstacle.kind !== 'gap' && obstacle.kind !== 'crumble') continue;
        for (const pickup of pickups) {
          if (pickup.y > 1) continue;
          const over = pickup.z > obstacle.start && pickup.z < obstacle.end;
          expect(over, `${chunk.definition.id} ${obstacle.kind}`).toBe(false);
        }
      }
    }
  });

  it('三种排法与星星都出现在清单里', () => {
    const all = runtimes.flatMap((chunk) =>
      generatePickups(chunk).map((pickup) => ({ ...pickup, chunk: chunk.definition.id })),
    );
    const { lineHeight, slideLineHeight, lineSpacing, lineCount } = CONFIG.pickups;

    // 弧线：有金币在首跳最高点附近
    expect(all.some((pickup) => pickup.kind === 'coin' && pickup.y > firstJumpHeight() - 0.3)).toBe(
      true,
    );
    // 滑铲引导线：低梁下方贴地
    expect(all.some((pickup) => pickup.y === slideLineHeight)).toBe(true);
    // 变道引导线：高柱所在 chunk 里有不在车道中心上的金币
    const withTallPillar = runtimes.filter((chunk) =>
      chunk.obstacles.some(
        (obstacle) => obstacle.kind === 'pillar' && obstacle.def.variant === 'tall',
      ),
    );
    expect(withTallPillar.length).toBeGreaterThan(0);
    const laneCenters = CONFIG.world.laneCenters;
    expect(
      withTallPillar.some((chunk) =>
        generatePickups(chunk).some(
          (pickup) => !laneCenters.some((x) => Math.abs(x - pickup.x) < 1e-9),
        ),
      ),
    ).toBe(true);
    // 直线：同一车道上 5 枚等距、同一高度
    const hasLine = runtimes.some((chunk) => {
      const line = generatePickups(chunk).filter((pickup) => pickup.y === lineHeight);
      return line.some((pickup) => {
        const following = line.filter(
          (other) =>
            other.x === pickup.x &&
            other.z > pickup.z &&
            other.z <= pickup.z + lineSpacing * (lineCount - 1) + 1e-9,
        );
        return following.length === lineCount - 1;
      });
    });
    expect(hasLine).toBe(true);
    // 星星：只出现在首跳最高点或弹跳板最高点
    const stars = all.filter((pickup) => pickup.kind === 'star');
    expect(stars.length).toBeGreaterThan(0);
    for (const star of stars) {
      const atFirstJump = Math.abs(star.y - firstJumpHeight()) < 1e-6;
      const atPad = Math.abs(star.y - CONFIG.obstacle.jumpPad.height) < 1e-6;
      expect(atFirstJump || atPad, `${star.chunk} z=${star.z.toFixed(2)}`).toBe(true);
    }
  });

  it('弹跳板弧线：从触发点起沿弹射抛物线，飞行距离与派生量一致', () => {
    const chunk = createChunkRuntime(
      chunkOf('2d', [{ type: 'jump_pad', lane: 1, z: 10 }]),
      0,
      0,
      0,
    );
    const pickups = generatePickups(chunk);
    const star = pickups.find((pickup) => pickup.kind === 'star');
    expect(star).toBeDefined();
    if (star === undefined) return;
    const takeoff = 10 - CONFIG.obstacle.depth.jump_pad / 2 - CONFIG.player.radius;
    expect(star.z).toBeCloseTo(takeoff + jumpPadFlightDistance() / 2, 6);
    expect(star.y).toBeCloseTo(CONFIG.obstacle.jumpPad.height, 6);
  });

  it('无障碍 chunk 只有一条地面直线（最多有一枚稀有道具替换其中一枚金币）', () => {
    const chunk = createChunkRuntime(chunkOf('3d', []), 0, 0, 0);
    const pickups = generatePickups(chunk);
    expect(pickups).toHaveLength(CONFIG.pickups.lineCount);
    const specials = pickups.filter(
      (pickup) => pickup.kind === 'gem' || pickup.kind === 'shield' || pickup.kind === 'magnet',
    );
    expect(specials.length).toBeLessThanOrEqual(1);
    for (const pickup of pickups) {
      if (pickup.kind === 'gem' || pickup.kind === 'shield' || pickup.kind === 'magnet') continue;
      expect(pickup.kind).toBe('coin');
      expect(pickup.y).toBe(CONFIG.pickups.lineHeight);
    }
  });
});

describe('拾取物：收集', () => {
  it('胶囊碰到即收集，且只收一次；别的车道收不到；2D 下投影到中道', () => {
    const chunk = createChunkRuntime(chunkOf('3d', []), 0, 0, 0);
    const collected: Pickup[] = [];
    const manager = new PickupManager({ onCollect: (pickup) => collected.push(pickup) });
    manager.sync([chunk]);
    const pickups = manager.pickups;
    const coins = pickups.filter((pickup) => pickup.kind === 'coin');
    expect(coins).toHaveLength(CONFIG.pickups.lineCount);
    const first = coins[0];
    expect(first).toBeDefined();
    if (first === undefined) return;

    // 别的车道：收不到
    const otherX = first.x === laneCenterAt(0) ? laneCenterAt(2) : laneCenterAt(0);
    manager.update(capsuleOf(otherX, first.z, 0, CONFIG.player.standHeight), '3d');
    expect(first.collected).toBe(false);
    // 3D 下站在它所在的车道：收到
    manager.update(capsuleOf(first.x, first.z, 0, CONFIG.player.standHeight), '3d');
    expect(first.collected).toBe(true);
    // 再碰一次不会重复计
    manager.update(capsuleOf(first.x, first.z, 0, CONFIG.player.standHeight), '3d');
    expect(collected).toHaveLength(1);

    // 2D 下中道的胶囊能收到侧车道的拾取物（找一个落在侧车道的 chunk）
    const sideManager = new PickupManager();
    let sidePickup: Pickup | undefined;
    for (let index = 1; index <= 12 && sidePickup === undefined; index += 1) {
      sideManager.sync([createChunkRuntime(chunkOf('3d', []), index, index * 40, 0)]);
      sidePickup = sideManager.pickups.find((pickup) => Math.abs(pickup.x) > 0.1);
    }
    expect(sidePickup).toBeDefined();
    if (sidePickup === undefined) return;
    sideManager.update(capsuleOf(0, sidePickup.z, 0, CONFIG.player.standHeight), '3d');
    expect(sidePickup.collected).toBe(false);
    sideManager.update(capsuleOf(0, sidePickup.z, 0, CONFIG.player.standHeight), '2d');
    expect(sidePickup.collected).toBe(true);
  });

  it('chunk 回收后拾取物一起丢弃；重开清空', () => {
    const first = createChunkRuntime(chunkOf('3d', []), 0, 0, 0);
    const second = createChunkRuntime(chunkOf('3d', []), 1, 40, 0);
    const manager = new PickupManager();
    manager.sync([first, second]);
    expect(manager.pickups.every((pickup) => pickup.chunkIndex <= 1)).toBe(true);
    manager.sync([second]);
    expect(manager.pickups.every((pickup) => pickup.chunkIndex === 1)).toBe(true);
    manager.reset();
    expect(manager.pickups).toHaveLength(0);
  });

  it('按弧线起跳能吃到断崖上方的整条弧线（含最高点的星星）和后面的直线', () => {
    const chunk = createChunkRuntime(chunkOf('2d', [{ type: 'gap', lane: null, z: 20 }]), 0, 0, 0);
    const collected: Pickup[] = [];
    const manager = new PickupManager({ onCollect: (pickup) => collected.push(pickup) });
    manager.sync([chunk]);
    const star = manager.pickups.find((pickup) => pickup.kind === 'star');
    expect(star).toBeDefined();
    if (star === undefined) return;
    // 弧线最高点对准断崖中心：起跳点在它前面半个跳跃距离处
    const takeoff = star.z - jumpDistance(CONFIG.jump.firstJumpSpeed) / 2;

    const world = new ChunkWorld();
    world.sync([chunk]);
    world.setMode('2d');
    const run = new RunManager();
    const player = new PlayerController(run);
    let jumped = false;
    for (let step = 0; step < 400 && player.z < chunk.endZ && !player.isDead; step += 1) {
      world.update(DT, { x: 0, z: player.z, grounded: player.isGrounded, bottomY: player.y });
      if (!jumped && player.z >= takeoff) {
        player.requestJump();
        jumped = true;
      }
      run.advance(DT);
      player.update(DT, { laneX: 0, laneChanging: false, world });
      manager.update(capsuleOf(0, player.z, player.y, player.height), '2d');
    }
    expect(player.isDead).toBe(false);
    expect(manager.pickups.every((pickup) => pickup.collected)).toBe(true);
    expect(collected.filter((pickup) => pickup.kind === 'star')).toHaveLength(1);
  });

  it('滑铲才能吃到低梁下方的引导线', () => {
    const chunk = createChunkRuntime(
      chunkOf('2d', [{ type: 'low_bar', lane: null, z: 20 }]),
      0,
      0,
      0,
    );
    const manager = new PickupManager();
    manager.sync([chunk]);
    const slideLine = manager.pickups.filter(
      (pickup) => pickup.y === CONFIG.pickups.slideLineHeight,
    );
    expect(slideLine).toHaveLength(3);
    // 滑铲姿态（0.9m 高）依次经过三枚：都吃到
    for (const pickup of slideLine) {
      manager.update(capsuleOf(0, pickup.z, 0, CONFIG.player.slideHeight), '2d');
    }
    expect(slideLine.every((pickup) => pickup.collected)).toBe(true);
  });
});

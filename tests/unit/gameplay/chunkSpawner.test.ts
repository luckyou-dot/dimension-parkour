import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../../src/app/config';
import type { DimensionMode } from '../../../src/core/collision/layers';
import { ChunkSpawner, type SwitchPlan } from '../../../src/gameplay/chunks/ChunkSpawner';
import type { ChunkRuntime } from '../../../src/gameplay/chunks/ChunkRuntime';
import { validateChunk } from '../../../src/gameplay/chunks/ChunkValidator';
import { CHUNK_MANIFEST } from '../../../src/gameplay/chunks/data';
import { isStraightCurve } from '../../../src/gameplay/chunks/centerline';
import type { ChunkManifest } from '../../../src/gameplay/chunks/ChunkTypes';
import {
  computeSwitchApproachLength,
  computeSwitchSafetyWindowLength,
  hasObstacleInRange,
  type SwitchObstacle,
} from '../../../src/gameplay/switchSafety';

const SEED = 20261213;
const APPROACH = computeSwitchApproachLength();
const APPROACH_ID = 'switch-approach';

/** 记录到的切点及其上下文 */
interface ObservedPlan {
  readonly plan: SwitchPlan;
  readonly straightEntry: boolean;
  /** 落地安全窗内无障碍 */
  readonly landingClear: boolean;
  /** 切点前净空范围内无障碍 */
  readonly approachClear: boolean;
  /** 终点落在切点上的 chunk（定案时仍在激活列表里） */
  readonly boundaryChunk: {
    readonly id: string;
    readonly length: number;
    readonly obstacleCount: number;
    readonly entrySlope: number;
    readonly exitSlope: number;
    readonly straight: boolean;
  } | null;
  /** boundaryChunk 之前的那个 chunk 的 id */
  readonly previousChunkId: string | null;
  readonly afterBoundary: readonly { dimension: string; straight: boolean }[];
}

function chunkObstacles(chunks: readonly ChunkRuntime[]): SwitchObstacle[] {
  return chunks.flatMap((chunk) =>
    chunk.obstacles.map((obstacle) => ({ z: obstacle.z, depth: obstacle.end - obstacle.start })),
  );
}

/** 切点之后已生成的 chunk */
function chunksFrom(spawner: ChunkSpawner, boundary: number): ChunkRuntime[] {
  return spawner.chunks.filter((chunk) => chunk.startZ >= boundary - 1e-9);
}

/** 切点之前已生成的 chunk */
function chunksBefore(spawner: ChunkSpawner, boundary: number): ChunkRuntime[] {
  return spawner.chunks.filter((chunk) => chunk.startZ < boundary - 1e-9);
}

/** 切点之后、下一次切点（至少 minInterval 之后）之前的 chunk */
function chunksAfter(spawner: ChunkSpawner, boundary: number): ChunkRuntime[] {
  return chunksFrom(spawner, boundary).filter(
    (chunk) => chunk.startZ < boundary + CONFIG.dimension.minInterval - 1e-9,
  );
}

function observe(spawner: ChunkSpawner, plan: SwitchPlan): ObservedPlan {
  const chunks = chunksAfter(spawner, plan.distance);
  const first = chunks[0];
  const windowLength = computeSwitchSafetyWindowLength(CONFIG.run.speed, plan.mode);
  const boundaryChunk = spawner.chunks.find(
    (chunk) => Math.abs(chunk.endZ - plan.distance) < 1e-9,
  );
  const previousChunk =
    boundaryChunk === undefined
      ? undefined
      : spawner.chunks.find((chunk) => Math.abs(chunk.endZ - boundaryChunk.startZ) < 1e-9);
  return {
    plan,
    straightEntry:
      first !== undefined && Math.abs(first.startZ - plan.distance) < 1e-9 && first.entrySlope === 0,
    landingClear: !hasObstacleInRange(
      plan.distance,
      plan.distance + windowLength,
      chunkObstacles(chunksFrom(spawner, plan.distance)),
    ),
    approachClear: !hasObstacleInRange(
      plan.distance - APPROACH,
      plan.distance,
      chunkObstacles(chunksBefore(spawner, plan.distance)),
    ),
    boundaryChunk:
      boundaryChunk === undefined
        ? null
        : {
            id: boundaryChunk.definition.id,
            length: boundaryChunk.endZ - boundaryChunk.startZ,
            obstacleCount: boundaryChunk.definition.obstacles.length,
            entrySlope: boundaryChunk.entrySlope,
            exitSlope: boundaryChunk.exitSlope,
            straight: isStraightCurve(boundaryChunk.definition.curve),
          },
    previousChunkId: previousChunk?.definition.id ?? null,
    afterBoundary: chunks.map((chunk) => ({
      dimension: chunk.definition.dimension,
      straight: isStraightCurve(chunk.definition.curve),
    })),
  };
}

/** 模拟玩家前进：每步 update，并记录 / 消费沿途的切点 */
function advance(
  spawner: ChunkSpawner,
  fromZ: number,
  toZ: number,
  step: number,
): ObservedPlan[] {
  const observed: ObservedPlan[] = [];
  for (let z = fromZ + step; z <= toZ; z += step) {
    spawner.update(z);
    const plan = spawner.upcomingSwitch;
    if (plan !== null && !observed.some((item) => item.plan === plan)) {
      observed.push(observe(spawner, plan));
    }
    spawner.consumeSwitch(z);
  }
  return observed;
}

/** 两个池各只有一个直线 chunk 的清单：障碍固定在 chunk 内的 obstacleZ 处 */
function probeManifest(length: number, obstacleZ: number): ChunkManifest {
  const raw = (source: string, dimension: '3d' | '2d') => ({
    source,
    data: {
      id: `${dimension}-probe`,
      dimension,
      length,
      curve: null,
      obstacles: [{ type: 'pillar', lane: 0, z: obstacleZ }],
    },
  });
  return {
    '3d': [raw('test/3d-probe.json', '3d')],
    '2d': [raw('test/2d-probe.json', '2d')],
  };
}

describe('ChunkSpawner', () => {
  it('清单里的 chunk 全部通过校验，且两个池都有直线入口的 chunk', () => {
    for (const mode of ['3d', '2d'] as const) {
      const pool = CHUNK_MANIFEST[mode].map((raw) => validateChunk(raw));
      expect(pool.every((result) => result.ok)).toBe(true);
      const definitions = pool.map((result) => (result.ok ? result.chunk : null));
      expect(
        definitions.some((chunk) => chunk !== null && (chunk.curve?.entrySlope ?? 0) === 0),
      ).toBe(true);
    }
  });

  it('同一种子可重放：不同推进节奏下切点与内容一致', () => {
    const a = new ChunkSpawner({ manifest: CHUNK_MANIFEST, seed: SEED });
    const b = new ChunkSpawner({ manifest: CHUNK_MANIFEST, seed: SEED });
    const plansA = advance(a, 0, 800, 5);
    const plansB = advance(b, 0, 800, 1);

    expect(plansA.map((item) => [item.plan.distance, item.plan.mode, item.plan.adjustment])).toEqual(
      plansB.map((item) => [item.plan.distance, item.plan.mode, item.plan.adjustment]),
    );
    for (let z = 770; z <= 800; z += 5) {
      expect(a.chunkAt(z)?.definition.id).toBe(b.chunkAt(z)?.definition.id);
    }

    a.reset(0);
    const fresh = new ChunkSpawner({ manifest: CHUNK_MANIFEST, seed: SEED });
    expect(a.chunks.map((chunk) => chunk.definition.id)).toEqual(
      fresh.chunks.map((chunk) => chunk.definition.id),
    );
  });

  it('固定种子可复现：同 seed 两次 reset 的 chunk 序列与切点一致', () => {
    const spawner = new ChunkSpawner({ manifest: CHUNK_MANIFEST, seed: SEED });
    const first = advance(spawner, 0, 1200, 5);
    const firstChunks = spawner.chunks.map((chunk) => `${chunk.definition.id}@${chunk.startZ}`);

    spawner.reset(0);
    const second = advance(spawner, 0, 1200, 5);
    const secondChunks = spawner.chunks.map((chunk) => `${chunk.definition.id}@${chunk.startZ}`);

    expect(first.length).toBeGreaterThan(3);
    expect(second.map((item) => [item.plan.distance, item.plan.mode, item.plan.adjustment])).toEqual(
      first.map((item) => [item.plan.distance, item.plan.mode, item.plan.adjustment]),
    );
    expect(secondChunks).toEqual(firstChunks);
  });

  it('reset 可传入新种子换一条轨道（每局随机）；不传种子沿用原种子重放', () => {
    const spawner = new ChunkSpawner({ manifest: CHUNK_MANIFEST, seed: SEED });
    const trackSignature = (): string =>
      spawner.chunks.map((chunk) => `${chunk.definition.id}@${chunk.startZ}`).join('|');
    const runTo = (toZ: number): string => {
      for (let z = 0; z <= toZ; z += 5) spawner.update(z);
      return trackSignature();
    };
    const first = runTo(800);
    spawner.reset(0);
    expect(runTo(800)).toBe(first);

    spawner.reset(0, SEED + 1);
    expect(runTo(800)).not.toBe(first);
  });

  it('chunk 首尾相接、中心线 C1 连续', () => {
    const spawner = new ChunkSpawner({ manifest: CHUNK_MANIFEST, seed: SEED });
    advance(spawner, 0, 900, 7);
    const chunks = spawner.chunks;
    expect(chunks.length).toBeGreaterThan(3);
    for (let i = 1; i < chunks.length; i += 1) {
      const previous = chunks[i - 1]!;
      const current = chunks[i]!;
      expect(current.startZ).toBeCloseTo(previous.endZ, 9);
      expect(current.startX).toBeCloseTo(previous.endX, 9);
      expect(current.entrySlope).toBeCloseTo(previous.exitSlope, 9);
      expect(spawner.centerlineX(current.startZ)).toBeCloseTo(previous.endX, 6);
      expect(spawner.slopeAt(current.startZ)).toBeCloseTo(previous.exitSlope, 6);
    }
  });

  it('前瞻覆盖与身后回收', () => {
    const spawner = new ChunkSpawner({ manifest: CHUNK_MANIFEST, seed: SEED });
    for (const z of [0, 137, 512, 1200]) {
      spawner.update(z);
      const chunks = spawner.chunks;
      const last = chunks[chunks.length - 1]!;
      const first = chunks[0]!;
      expect(last.endZ).toBeGreaterThanOrEqual(z + CONFIG.chunk.lookAheadDistance - 1e-9);
      expect(first.startZ).toBeLessThanOrEqual(
        z - CONFIG.chunk.recycleBehindDistance + CONFIG.chunk.maxLength + 1e-9,
      );
      // 玩家脚下始终有 chunk 覆盖
      expect(spawner.chunkAt(z)).toBeDefined();
    }
    expect(spawner.chunks[0]!.startZ).toBeGreaterThan(0);
  });

  it('切点落在真实直线边界，模式交替，落地安全窗与切点前净空内无障碍', () => {
    const spawner = new ChunkSpawner({ manifest: CHUNK_MANIFEST, seed: SEED });
    const observed = advance(spawner, 0, 1500, 5);
    expect(observed.length).toBeGreaterThan(5);

    let previousMode: DimensionMode = '3d';
    let previousDistance = 0;
    for (const item of observed) {
      expect(item.plan.mode).not.toBe(previousMode);
      expect(item.plan.distance).toBeGreaterThan(previousDistance);
      expect(item.plan.distance - previousDistance).toBeGreaterThanOrEqual(
        CONFIG.dimension.minInterval - 1e-9,
      );
      expect(['normal', 'deferred']).toContain(item.plan.adjustment);
      expect(item.straightEntry).toBe(true);
      expect(item.landingClear).toBe(true);
      expect(item.approachClear).toBe(true);
      for (const chunk of item.afterBoundary) {
        expect(['safe', item.plan.mode]).toContain(chunk.dimension);
        if (item.plan.mode === '2d') expect(chunk.straight).toBe(true);
      }
      previousMode = item.plan.mode;
      previousDistance = item.plan.distance;
    }
  });

  it('切点前有障碍：追加等长无障碍进场段，切点落在其末端且记为 deferred（最多推迟一次）', () => {
    // 每个 chunk 的障碍都在出口前 3m：任何候选边界前净空都不足
    const spawner = new ChunkSpawner({ manifest: probeManifest(20, 17), seed: SEED });
    // 只看 500m 喘息段之前的切点：候选边界落在喘息段末端时前净空本来就够，不需要进场段
    const observed = advance(spawner, 0, 450, 5).filter((item) => item.plan.distance < 480);
    expect(observed.length).toBeGreaterThan(2);

    for (const item of observed) {
      expect(item.plan.adjustment).toBe('deferred');
      expect(item.landingClear).toBe(true);
      expect(item.approachClear).toBe(true);

      const approach = item.boundaryChunk;
      expect(approach).not.toBeNull();
      expect(approach?.id).toBe(APPROACH_ID);
      expect(approach?.length).toBeCloseTo(APPROACH, 9);
      expect(approach?.obstacleCount).toBe(0);
      expect(approach?.entrySlope).toBe(0);
      expect(approach?.exitSlope).toBe(0);
      expect(approach?.straight).toBe(true);

      // 进场段之前不能再接一段进场段：最多推迟一次
      expect(item.previousChunkId).not.toBe(APPROACH_ID);
    }
  });

  it('切点前已净空：直接定案，不追加进场段', () => {
    // 障碍都在 chunk 入口附近：候选边界前 APPROACH 范围内无障碍
    const spawner = new ChunkSpawner({ manifest: probeManifest(20, 6), seed: SEED });
    const observed = advance(spawner, 0, 600, 5);
    expect(observed.length).toBeGreaterThan(3);

    for (const item of observed) {
      expect(item.plan.adjustment).toBe('normal');
      expect(item.landingClear).toBe(true);
      expect(item.approachClear).toBe(true);
      expect(item.boundaryChunk?.id).not.toBe(APPROACH_ID);
    }
    expect(spawner.chunks.some((chunk) => chunk.definition.id === APPROACH_ID)).toBe(false);
  });

  it('多种子：每个已定案切点的落地窗与切点前净空内无障碍，adjustment 只有 normal / deferred', () => {
    for (let i = 0; i < 20; i += 1) {
      const spawner = new ChunkSpawner({ manifest: CHUNK_MANIFEST, seed: SEED + i });
      const observed = advance(spawner, 0, 3000, 25);
      expect(observed.length).toBeGreaterThan(10);
      for (const item of observed) {
        expect(['normal', 'deferred']).toContain(item.plan.adjustment);
        expect(item.landingClear).toBe(true);
        expect(item.approachClear).toBe(true);
        expect(item.straightEntry).toBe(true);
      }
    }
  });

  it('consumeSwitch 只在越过切点时返回一次', () => {
    const spawner = new ChunkSpawner({ manifest: CHUNK_MANIFEST, seed: SEED });
    const observed = advance(spawner, 0, 400, 5);
    const first = observed[0]!.plan;
    const spawner2 = new ChunkSpawner({ manifest: CHUNK_MANIFEST, seed: SEED });
    spawner2.update(first.distance - 1);
    expect(spawner2.consumeSwitch(first.distance - 1)).toBeNull();
    expect(spawner2.consumeSwitch(first.distance)).toBe(first.mode);
    expect(spawner2.consumeSwitch(first.distance + 1)).toBeNull();
  });

  it('碰撞世界随 chunk 同步：2D 投影把所有车道障碍收到中央道', () => {
    const spawner = new ChunkSpawner({ manifest: CHUNK_MANIFEST, seed: SEED });
    advance(spawner, 0, 300, 5);
    const half = CONFIG.world.laneWidth / 2;

    spawner.world.setMode('3d');
    expect(spawner.world.solids.length + spawner.world.hazards.length).toBeGreaterThan(0);
    expect(
      [...spawner.world.solids, ...spawner.world.hazards].some(
        (box) => box.minX !== -half || box.maxX !== half,
      ),
    ).toBe(true);

    spawner.world.setMode('2d');
    for (const box of [...spawner.world.solids, ...spawner.world.hazards]) {
      const fullWidth = box.maxX - box.minX >= CONFIG.world.trackWidth - 0.01;
      expect(fullWidth || (box.minX === -half && box.maxX === half)).toBe(true);
    }
  });
});

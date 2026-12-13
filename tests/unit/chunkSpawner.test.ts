import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/app/config';
import type { DimensionMode } from '../../src/core/collision/layers';
import { ChunkSpawner, type SwitchPlan } from '../../src/gameplay/chunks/ChunkSpawner';
import { validateChunk } from '../../src/gameplay/chunks/ChunkValidator';
import { CHUNK_MANIFEST } from '../../src/gameplay/chunks/data';
import { isStraightCurve } from '../../src/gameplay/chunks/centerline';
import { isSwitchLandingSafe, type SwitchObstacle } from '../../src/gameplay/switchSafety';

const SEED = 20261213;

/** 记录到的切点及其上下文 */
interface ObservedPlan {
  readonly plan: SwitchPlan;
  readonly straightEntry: boolean;
  readonly landingSafe: boolean;
  readonly afterBoundary: readonly { dimension: string; straight: boolean }[];
}

function obstaclesAfter(spawner: ChunkSpawner, boundary: number): SwitchObstacle[] {
  return chunksAfter(spawner, boundary).flatMap((chunk) =>
    chunk.obstacles.map((obstacle) => ({
      z: obstacle.z,
      depth: obstacle.depth,
      lane: obstacle.lane,
    })),
  );
}

/** 切点之后、下一次切点（至少 minInterval 之后）之前的 chunk */
function chunksAfter(spawner: ChunkSpawner, boundary: number) {
  return spawner.chunks.filter(
    (chunk) =>
      chunk.startZ >= boundary - 1e-9 &&
      chunk.startZ < boundary + CONFIG.dimension.minInterval - 1e-9,
  );
}

function observe(spawner: ChunkSpawner, plan: SwitchPlan): ObservedPlan {
  const chunks = chunksAfter(spawner, plan.distance);
  const first = chunks[0];
  return {
    plan,
    straightEntry:
      first !== undefined && Math.abs(first.startZ - plan.distance) < 1e-9 && first.entrySlope === 0,
    landingSafe: isSwitchLandingSafe(
      plan.distance,
      plan.mode,
      obstaclesAfter(spawner, plan.distance),
    ),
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

  it('切点落在真实直线边界，模式交替，落地安全窗内无相关障碍', () => {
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
      expect(item.straightEntry).toBe(true);
      if (item.plan.adjustment !== 'bestEffort') expect(item.landingSafe).toBe(true);
      for (const chunk of item.afterBoundary) {
        expect(['safe', item.plan.mode]).toContain(chunk.dimension);
        if (item.plan.mode === '2d') expect(chunk.straight).toBe(true);
      }
      previousMode = item.plan.mode;
      previousDistance = item.plan.distance;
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

  it('碰撞世界随 chunk 同步，2D 投影切换生效', () => {
    const spawner = new ChunkSpawner({ manifest: CHUNK_MANIFEST, seed: SEED });
    advance(spawner, 0, 300, 5);
    const sum = (pick: (chunk: (typeof spawner.chunks)[number]) => readonly unknown[]): number =>
      spawner.chunks.reduce((total, chunk) => total + pick(chunk).length, 0);

    spawner.world.setProjected2d(false);
    expect(spawner.world.solids.length).toBe(sum((chunk) => chunk.solids3d));
    expect(spawner.world.hazards.length).toBe(sum((chunk) => chunk.hazards3d));

    spawner.world.setProjected2d(true);
    expect(spawner.world.solids.length).toBe(sum((chunk) => chunk.solids2d));
    expect(spawner.world.hazards.length).toBe(sum((chunk) => chunk.hazards2d));
  });

  it('调试空轨：20m 无障碍直线 chunk，边界保持 20m 整数倍', () => {
    const spawner = new ChunkSpawner({ manifest: CHUNK_MANIFEST, seed: SEED, empty: true });
    advance(spawner, 0, 600, 10);
    expect(spawner.chunks.length).toBeGreaterThan(5);
    for (const chunk of spawner.chunks) {
      expect(chunk.definition.obstacles).toHaveLength(0);
      expect(chunk.endZ - chunk.startZ).toBe(CONFIG.chunk.minLength);
      expect(chunk.startZ % CONFIG.chunk.minLength).toBe(0);
      expect(chunk.centerX(chunk.startZ)).toBe(0);
    }
    expect(spawner.world.solids).toHaveLength(0);
    expect(spawner.world.hazards).toHaveLength(0);
    expect(spawner.upcomingSwitch).not.toBeNull();
  });
});

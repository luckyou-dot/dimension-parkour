import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../../src/app/config';
import { DifficultyDirector } from '../../../src/gameplay/DifficultyDirector';
import { ChunkSpawner } from '../../../src/gameplay/chunks/ChunkSpawner';
import type { ChunkRuntime } from '../../../src/gameplay/chunks/ChunkRuntime';
import { verifyChunk } from '../../../src/gameplay/chunks/ChunkSolver';
import {
  OBSTACLE_KINDS,
  type ChunkDefinition,
  type ObstacleKind,
} from '../../../src/gameplay/chunks/ChunkTypes';
import { validateChunk } from '../../../src/gameplay/chunks/ChunkValidator';
import { CHUNK_MANIFEST } from '../../../src/gameplay/chunks/data';

const SEED = 20261213;
const WINDOW = CONFIG.difficulty.densityWindow;
const STAGE_COUNT = CONFIG.difficulty.stages.length;

/** 阶段 0 只允许的简单类型（立柱 / 护栏杆 / 地刺 / 细铁架 / 低梁 / 断崖 + 可选高台） */
const SIMPLE_KINDS: readonly ObstacleKind[] = [
  'pillar',
  'guardrail',
  'spike',
  'iron_frame',
  'low_bar',
  'gap',
  'high_platform',
];

/** 把生成器推进到 toZ，收集沿途出现过的全部 chunk（按生成序号去重） */
function collectTrack(spawner: ChunkSpawner, toZ: number, step: number): ChunkRuntime[] {
  const seen = new Map<number, ChunkRuntime>();
  for (let z = 0; z <= toZ; z += step) {
    spawner.update(z);
    for (const chunk of spawner.chunks) {
      if (!seen.has(chunk.index)) seen.set(chunk.index, chunk);
    }
  }
  return [...seen.values()].sort((a, b) => a.index - b.index);
}

function track(toZ: number, seed = SEED, step = 5): ChunkRuntime[] {
  return collectTrack(new ChunkSpawner({ manifest: CHUNK_MANIFEST, seed }), toZ, step);
}

function manifestChunks(): ChunkDefinition[] {
  return [...CHUNK_MANIFEST['3d'], ...CHUNK_MANIFEST['2d']].map((raw) => {
    const result = validateChunk(raw);
    if (!result.ok) throw new Error(result.errors.join('；'));
    return result.chunk;
  });
}

/** 某个阶段变体里的障碍（stage 缺省 = 0） */
function variantOf(chunk: ChunkDefinition, stage: number): ChunkDefinition['obstacles'] {
  return chunk.obstacles.filter((obstacle) => (obstacle.stage ?? 0) <= stage);
}

describe('DifficultyDirector', () => {
  const director = new DifficultyDirector();

  it('阶段按距离分段：密度上限 6 / 9 / 12 / 13，2500m 后不再增加', () => {
    expect(director.stageAt(0).index).toBe(0);
    expect(director.stageAt(499.9).index).toBe(0);
    expect(director.stageAt(500).index).toBe(1);
    expect(director.stageAt(1499.9).index).toBe(1);
    expect(director.stageAt(1500).index).toBe(2);
    expect(director.stageAt(2499.9).index).toBe(2);
    expect(director.stageAt(2500).index).toBe(3);
    expect(director.stageAt(1_000_000).index).toBe(3);
    expect(
      [0, 499, 500, 1499, 1500, 2499, 2500, 99_999].map((z) => director.densityCapAt(z)),
    ).toEqual([6, 6, 9, 9, 12, 12, 13, 13]);
    expect(director.stageAt(-10).index).toBe(0);
    expect(director.stageAt(Number.NaN).index).toBe(0);
  });

  it('喘息段排期点：500m 的整数倍（起点段算第 0 段）', () => {
    expect(director.nextBreatherAt(0)).toBe(500);
    expect(director.nextBreatherAt(499)).toBe(500);
    expect(director.nextBreatherAt(500)).toBe(1000);
    expect(director.nextBreatherAt(999)).toBe(1000);
    expect(director.nextBreatherAt(3000)).toBe(3500);
  });

  it('内容阶梯：只放出 stage ≤ 当前阶段的障碍（缺省 0）', () => {
    const chunk: ChunkDefinition = {
      id: 'ladder-probe',
      dimension: '3d',
      length: 40,
      curve: null,
      obstacles: [
        { type: 'pillar', lane: 0, z: 10 },
        { type: 'guardrail', lane: 1, z: 14, stage: 1 },
        { type: 'spike', lane: 2, z: 18, stage: 2 },
        { type: 'iron_frame', lane: 0, z: 22, stage: 3 },
      ],
    };
    const kept = (startZ: number): string[] =>
      director
        .thin(chunk, startZ, [])
        .obstacles.map((obstacle) => `${obstacle.type}@${obstacle.z}`);
    expect(kept(0)).toEqual(['pillar@10']);
    expect(kept(500)).toEqual(['pillar@10', 'guardrail@14']);
    expect(kept(1500)).toEqual(['pillar@10', 'guardrail@14', 'spike@18']);
    expect(kept(2500)).toEqual(['pillar@10', 'guardrail@14', 'spike@18', 'iron_frame@22']);
  });

  it('滑窗兜底：窗口名额不够时先剔除本阶段新增的障碍，核心阶梯不动', () => {
    const chunk: ChunkDefinition = {
      id: 'window-probe',
      dimension: '3d',
      length: 40,
      curve: null,
      obstacles: [
        { type: 'pillar', lane: 0, z: 10 },
        { type: 'guardrail', lane: 1, z: 11, stage: 1 },
        { type: 'spike', lane: 2, z: 12, stage: 2 },
        { type: 'iron_frame', lane: 0, z: 13, stage: 3 },
      ],
    };
    // 阶段 3（上限 13）：窗口里先放 12 个障碍，只剩一个名额 → 只留 stage 0 的
    const history = (count: number): number[] =>
      Array.from({ length: count }, (_item, i) => 2500 + 9 - i);
    expect(director.thin(chunk, 2500, history(12)).obstacles.map((o) => o.type)).toEqual([
      'pillar',
    ]);
    // 剩两个名额 → 再留 stage 1 的；stage 2 / 3 的被剔除
    expect(director.thin(chunk, 2500, history(11)).obstacles.map((o) => o.type)).toEqual([
      'pillar',
      'guardrail',
    ]);
    // 窗口宽裕时全部保留
    expect(director.thin(chunk, 2500, [])).toBe(chunk);
  });
});

describe('内容阶梯（清单）', () => {
  const chunks = manifestChunks();

  it('阶段 0 只含简单类型；类型逐阶段放开', () => {
    const kindsAt = (stage: number): Set<ObstacleKind> =>
      new Set(chunks.flatMap((chunk) => variantOf(chunk, stage).map((obstacle) => obstacle.type)));
    const stage0 = kindsAt(0);
    expect([...stage0].sort()).toEqual([...SIMPLE_KINDS].sort());
    expect(stage0.size).toBe(SIMPLE_KINDS.length);
    for (const kind of [
      'laser_gate',
      'moving_block',
      'phase_wall',
      'jump_pad',
      'crumble',
    ] as const) {
      expect(kindsAt(0).has(kind), `阶段 0 不应出现 ${kind}`).toBe(false);
      expect(kindsAt(1).has(kind), `阶段 1 应出现 ${kind}`).toBe(true);
    }
    expect(kindsAt(1).has('saw')).toBe(false);
    expect(kindsAt(2).has('saw')).toBe(true);
    expect(kindsAt(STAGE_COUNT - 1).size).toBe(OBSTACLE_KINDS.length);
  });

  it('每个 chunk 的阶梯逐阶段不减：3D 平均约 3.07 / 5 / 7 / 8，2D 平均 3 / 4 / 4–5 / 5', () => {
    for (const mode of ['3d', '2d'] as const) {
      const pool = chunks.filter((chunk) => chunk.dimension === mode);
      for (const chunk of pool) {
        for (let stage = 1; stage < STAGE_COUNT; stage += 1) {
          expect(
            variantOf(chunk, stage).length,
            `${chunk.id} 阶段 ${stage}`,
          ).toBeGreaterThanOrEqual(variantOf(chunk, stage - 1).length);
        }
      }
      const averages = Array.from({ length: STAGE_COUNT }, (_item, stage) => {
        const total = pool.reduce((sum, chunk) => sum + variantOf(chunk, stage).length, 0);
        return total / pool.length;
      });
      if (mode === '3d') {
        // straight-weave 的高台是 stage 0（+1/15 个/ chunk），straight-slide 高台 stage 1，straight-moving 高台 stage 2
        expect(averages[0]).toBeCloseTo(3 + 1 / 15, 5);
        expect(averages[1]).toBeGreaterThanOrEqual(4.6);
        expect(averages[1]).toBeLessThanOrEqual(5.2);
        expect(averages[2]).toBeGreaterThanOrEqual(6.6);
        expect(averages[2]).toBeLessThanOrEqual(7.3);
        expect(averages[3]).toBeGreaterThanOrEqual(7.6);
        expect(averages[3]).toBeLessThanOrEqual(8.3);
      } else {
        expect(averages[0]).toBeCloseTo(3, 5);
        expect(averages[1]).toBeGreaterThanOrEqual(3.5);
        expect(averages[1]).toBeLessThanOrEqual(4);
        expect(averages[2]).toBeGreaterThanOrEqual(4);
        expect(averages[2]).toBeLessThanOrEqual(5);
        expect(averages[3]).toBeGreaterThanOrEqual(4);
        expect(averages[3]).toBeLessThanOrEqual(5);
      }
    }
  });
});

describe('难度导演驱动的正式轨道', () => {
  const director = new DifficultyDirector();
  // 第二十四批拉长换维间隔后同距离内 chunk 数变少，样本延长到 4500m 以覆盖全部类型
  const chunks = track(4500);
  // 密度统计只算必躲 / 必用障碍；高台是可选地形（不计入难度密度，见 DifficultyDirector）
  const obstacles = chunks.flatMap((chunk) =>
    chunk.obstacles
      .filter((obstacle) => obstacle.kind !== 'high_platform')
      .map((obstacle) => ({ z: obstacle.z, kind: obstacle.kind })),
  );

  /** 各距离段的实际密度（组 / 100m） */
  const density = (from: number, to: number): number =>
    (obstacles.filter((obstacle) => obstacle.z >= from && obstacle.z < to).length / (to - from)) *
    100;

  it('任意 100m 窗口内的障碍数不超过窗口终点所在阶段的上限（多种子）', () => {
    for (const seed of [SEED, SEED + 1, SEED + 2, SEED + 3, SEED + 4]) {
      const all = track(3500, seed).flatMap((chunk) =>
        chunk.obstacles
          .filter((obstacle) => obstacle.kind !== 'high_platform')
          .map((obstacle) => obstacle.z),
      );
      expect(all.length, `seed ${seed}`).toBeGreaterThan(200);
      for (const end of all) {
        const count = all.filter((z) => z > end - WINDOW && z <= end).length;
        expect(count, `seed ${seed} z=${end.toFixed(1)}`).toBeLessThanOrEqual(
          director.densityCapAt(end),
        );
      }
    }
    // 2500m 之后不再增加：最后一个阶段的上限就是最大值
    expect(director.densityCapAt(5000)).toBe(
      Math.max(...CONFIG.difficulty.stages.map((stage) => stage.maxGroups)),
    );
  });

  it('难度曲线逐阶段上升，且始终不超上限', () => {
    const stages = CONFIG.difficulty.stages;
    const densities = stages.map((stage, index) => {
      const to = stages[index + 1]?.fromDistance ?? 3500;
      return density(stage.fromDistance, to);
    });
    for (let index = 0; index < densities.length; index += 1) {
      const value = densities[index] ?? 0;
      const cap = stages[index]?.maxGroups ?? 0;
      expect(value, `阶段 ${index}`).toBeLessThanOrEqual(cap);
      // 至少用上上限的六成：阶梯确实把内容放出来了，而不是一条平线
      expect(value, `阶段 ${index}`).toBeGreaterThanOrEqual(cap * 0.6);
      if (index > 0) {
        expect(value, `阶段 ${index} 应高于阶段 ${index - 1}`).toBeGreaterThan(
          densities[index - 1] ?? 0,
        );
      }
    }
  });

  it('每 500m 一段 35m 无障碍的直线喘息段；起点段算第 0 段', () => {
    const interval = CONFIG.difficulty.breatherInterval;
    const breathers = chunks.filter((chunk) => chunk.definition.id === 'breather');
    const start = chunks.find((chunk) => chunk.definition.id === 'start');
    expect(start).toBeDefined();
    expect(start?.startZ).toBe(0);
    expect(start?.obstacles).toHaveLength(0);
    for (let lap = 1; lap < 7; lap += 1) {
      const inside = breathers.filter(
        (chunk) => chunk.startZ >= lap * interval && chunk.endZ <= (lap + 1) * interval,
      );
      expect(inside.length, `${lap * interval}–${(lap + 1) * interval}m`).toBe(1);
    }
    for (const chunk of breathers) {
      expect(chunk.endZ - chunk.startZ).toBeCloseTo(CONFIG.difficulty.breatherLength, 6);
      expect(chunk.obstacles).toHaveLength(0);
      expect(chunk.entrySlope).toBe(0);
      expect(chunk.exitSlope).toBe(0);
    }
  });

  it('0–500m 只出现简单类型；1500m 之后全部类型都出现过', () => {
    const early = new Set(
      chunks
        .flatMap((chunk) => chunk.obstacles)
        .filter((obstacle) => obstacle.z < 500)
        .map((obstacle) => obstacle.kind),
    );
    for (const kind of early) {
      expect(SIMPLE_KINDS, `0–500m 出现了 ${kind}`).toContain(kind);
    }
    const late = new Set(
      chunks
        .flatMap((chunk) => chunk.obstacles)
        .filter((obstacle) => obstacle.z >= 1500)
        .map((obstacle) => obstacle.kind),
    );
    expect(OBSTACLE_KINDS.filter((kind) => !late.has(kind))).toEqual([]);
  });

  it('抽稀与推进节奏无关：不同步长下 chunk 与障碍序列完全一致', () => {
    const fast = track(1500, SEED, 1);
    const slow = track(1500, SEED, 25);
    const signature = (list: readonly ChunkRuntime[]): string[] =>
      list.map(
        (chunk) =>
          `${chunk.definition.id}@${chunk.startZ}:${chunk.obstacles.map((o) => `${o.kind}@${o.z}`).join(',')}`,
      );
    expect(signature(fast)).toEqual(signature(slow));
  });

  it('抽稀后的 chunk 仍然存在无伤路线', { timeout: 120_000 }, () => {
    const unique = new Map<string, ChunkDefinition>();
    for (const chunk of track(1000)) {
      if (chunk.definition.dimension === 'safe') continue;
      const key = `${chunk.definition.id}:${chunk.obstacles.map((o) => `${o.kind}@${o.z}`).join(',')}`;
      unique.set(key, chunk.definition);
    }
    expect(unique.size).toBeGreaterThan(8);
    for (const [key, definition] of unique) {
      const verification = verifyChunk(definition);
      expect(verification.failures, key).toEqual([]);
    }
  });
});

import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../../src/app/config';
import { replayPlan, replaySolverPlan, solveChunk, verifyChunk } from '../../../src/gameplay/chunks/ChunkSolver';
import type { ChunkDefinition } from '../../../src/gameplay/chunks/ChunkTypes';
import { validateChunk } from '../../../src/gameplay/chunks/ChunkValidator';
import { CHUNK_MANIFEST } from '../../../src/gameplay/chunks/data';
import { applyThemeVariant } from '../../../src/gameplay/themeVariant';

/** 清单里通过规则校验的 chunk */
function manifestChunks(): ChunkDefinition[] {
  return [...CHUNK_MANIFEST['3d'], ...CHUNK_MANIFEST['2d']].map((raw) => {
    const result = validateChunk(raw);
    if (!result.ok) throw new Error(result.errors.join('；'));
    return result.chunk;
  });
}

describe('chunk 无头求解', () => {
  it('清单里的 chunk 全部通过规则校验', () => {
    for (const mode of ['3d', '2d'] as const) {
      for (const raw of CHUNK_MANIFEST[mode]) {
        const result = validateChunk(raw);
        expect(result.ok ? [] : result.errors, raw.source).toEqual([]);
      }
    }
  });

  it('每个 chunk 在所有进入车道、进入状态与周期相位下都存在无伤路线', { timeout: 120_000 }, () => {
    for (const chunk of manifestChunks()) {
      const verification = verifyChunk(chunk);
      expect(verification.failures, chunk.id).toEqual([]);
    }
  });

  it(
    '主题变体（纸雕白昼：激光周期 3.0s、崩塌平台 7.2m）下仍然存在无伤路线',
    { timeout: 120_000 },
    () => {
      for (const chunk of manifestChunks()) {
        const variant = applyThemeVariant(chunk);
        const verification = verifyChunk(variant);
        expect(verification.failures, `${chunk.id} 纸雕白昼变体`).toEqual([]);
      }
    },
  );

  it('live 入口（空中 / chunk 中段）从不同绝对 worldTime 求解：计划一致且可无伤回放', () => {
    // 2d-crumble 含崩塌平台（踩上 0.6s 后塌陷）：回归验证
    // ① 求解器 -1 未触发哨兵不被当成 triggeredAt；② 崩塌计时不因绝对时间 / 浮点边界差一帧。
    const source = manifestChunks().find((item) => item.id === '2d-crumble');
    expect(source).toBeDefined();
    if (source === undefined) return;
    const chunk = applyThemeVariant(source);
    const entry = {
      kind: 'live' as const,
      lane: 1,
      x: 0,
      z: 0.12,
      y: 0.41,
      vy: -13.7,
      grounded: false,
      jumpsUsed: 2,
      sliding: false,
      slideElapsed: 0,
      laneElapsed: 0.16,
      laneFromX: 0,
      laneToX: 0,
      coyote: 0,
    };
    const early = solveChunk(chunk, { entry, entryTime: 0, maxExpansions: 120_000 });
    const late = solveChunk(chunk, { entry, entryTime: 227.4, maxExpansions: 120_000 });
    expect(early.solvable).toBe(true);
    expect(late.solvable).toBe(true);
    expect(late.plan).toEqual(early.plan);
    const trace = replaySolverPlan(chunk, entry, 227.4, late.plan);
    expect(trace.some((line) => line.includes('FAIL')), trace.at(-1)).toBe(false);
    expect(trace.length).toBe(late.plan.length);
  });

  it('求解出的动作序列交给真实 PlayerController 回放：无受击、无失败', () => {
    for (const chunk of manifestChunks()) {
      const lanes = chunk.dimension === '2d' ? [1] : [0, 1, 2];
      const times = chunk.obstacles.some((obstacle) => obstacle.period !== undefined)
        ? [0, 0.8, 1.6]
        : [0];
      for (const lane of lanes) {
        for (const entryTime of times) {
          const solved = solveChunk(chunk, { entry: { kind: 'grounded', lane }, entryTime });
          expect(solved.solvable, `${chunk.id} 车道 ${lane} t0 ${entryTime}`).toBe(true);
          const replay = replayPlan(chunk, lane, solved.plan, entryTime);
          expect(replay.dead, `${chunk.id} 车道 ${lane} t0 ${entryTime}`).toBe(false);
          expect(replay.stumbles, `${chunk.id} 车道 ${lane} t0 ${entryTime}`).toBe(0);
          expect(replay.z).toBeGreaterThanOrEqual(
            chunk.length - CONFIG.run.speed * CONFIG.loop.fixedDt,
          );
        }
      }
    }
  });
});

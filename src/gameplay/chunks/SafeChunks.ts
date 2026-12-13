import { CONFIG } from '../../app/config';
import type { ChunkDefinition } from './ChunkTypes';

/**
 * 内置兜底 chunk：直线、无障碍。
 * 用于起点、清单校验全部失败时的回退，以及 `?track=debug` 的空轨。
 */
export function safeChunkDefinition(
  id = 'builtin-safe',
  length: number = CONFIG.chunk.maxLength,
): ChunkDefinition {
  return { id, dimension: 'safe', length, curve: null, obstacles: [] };
}

/**
 * 回到直线的衔接 chunk：入口斜率 = 上一段出口斜率，出口斜率 = 0。
 * `dx = 入口斜率 × 长度 / 2` 时 Hermite 的斜率从入口线性降到 0（`slope(t) = s × (1 − t)`），
 * 全程不超过入口斜率，因此不超上限；与上一段在边界处 C1 连续。
 */
export function connectorDefinition(entrySlope: number, id = 'builtin-connector'): ChunkDefinition {
  const length = CONFIG.chunk.maxLength;
  if (entrySlope === 0) return safeChunkDefinition(id, length);
  return {
    id,
    dimension: '3d',
    length,
    curve: { dx: (entrySlope * length) / 2, entrySlope, exitSlope: 0 },
    obstacles: [],
  };
}

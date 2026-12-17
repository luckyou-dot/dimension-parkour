import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../../src/app/config';
import type { ChunkObstacleDef } from '../../../src/gameplay/chunks/ChunkTypes';
import {
  computeSwitchApproachLength,
  computeSwitchSafetyWindowLength,
  cullObstaclesInWindow,
  hasObstacleInRange,
  switchProtectionDuration,
  type StagedChunk,
  type SwitchObstacle,
} from '../../../src/gameplay/switchSafety';

const R = CONFIG.player.radius;
const PILLAR_HALF = R + CONFIG.obstacle.depth.pillar / 2;
const GUARDRAIL_HALF = R + CONFIG.obstacle.depth.guardrail / 2;

function staged(id: string, startZ: number, obstacles: readonly ChunkObstacleDef[]): StagedChunk {
  return {
    startZ,
    definition: { id, dimension: '2d', length: 40, curve: null, obstacles },
  };
}

const obstacleList = (chunks: readonly StagedChunk[]): ChunkObstacleDef[] =>
  chunks.flatMap((chunk) => [...chunk.definition.obstacles]);

const WINDOW_START = 100;
const WINDOW_END = 132;

describe('换维落地安全窗', () => {
  it('保护时长：3D→2D≈1.95s，2D→3D≈1.25s', () => {
    expect(switchProtectionDuration('2d')).toBeCloseTo(1.95, 6);
    expect(switchProtectionDuration('3d')).toBeCloseTo(1.25, 6);
  });

  it('窗长由速度推导：保护行程 + 反应距离', () => {
    const speed = CONFIG.run.speed;
    expect(computeSwitchSafetyWindowLength(speed, '2d')).toBeCloseTo(
      speed * (switchProtectionDuration('2d') + CONFIG.dimension.switchReactionLead),
      6,
    );
    expect(computeSwitchSafetyWindowLength(speed, '3d')).toBeCloseTo(
      speed * (switchProtectionDuration('3d') + CONFIG.dimension.switchReactionLead),
      6,
    );
  });

  it('切点前净空长度由速度推导：速度 × switchApproachLead', () => {
    expect(computeSwitchApproachLength()).toBeCloseTo(
      CONFIG.run.speed * CONFIG.dimension.switchApproachLead,
      6,
    );
    expect(computeSwitchApproachLength(20)).toBeCloseTo(20 * CONFIG.dimension.switchApproachLead, 6);
  });

  it('窗内各类障碍（含 gap 与侧车道障碍）一律剔除', () => {
    const chunks = [
      staged('a', 100, [
        { type: 'gap', lane: null, z: 10 },
        { type: 'low_bar', lane: null, z: 20 },
        { type: 'pillar', lane: 0, z: 24 },
        { type: 'iron_frame', lane: 2, z: 27 },
        { type: 'guardrail', lane: 1, z: 30 },
      ]),
      staged('b', 140, [{ type: 'pillar', lane: 1, z: 5 }]),
    ];

    const culled = cullObstaclesInWindow(chunks, WINDOW_START, WINDOW_END);

    // 窗内 5 个障碍（不区分车道）全部剔除；窗外（140 + 5）保留
    expect(obstacleList(culled)).toEqual([{ type: 'pillar', lane: 1, z: 5 }]);
    expect(culled[0]?.startZ).toBe(100);
    expect(culled[1]?.startZ).toBe(140);
    // 不修改入参
    expect(chunks[0]?.definition.obstacles).toHaveLength(5);
  });

  it('窗外障碍原样保留（类型 / 车道 / 位置不变）', () => {
    const chunks = [
      staged('a', 100, [{ type: 'guardrail', lane: 1, z: 35 }]),
      staged('b', 140, [
        { type: 'gap', lane: null, z: 4 },
        { type: 'iron_frame', lane: 2, z: 20, depth: 0.5 },
      ]),
    ];

    expect(cullObstaclesInWindow(chunks, WINDOW_START, WINDOW_END)).toEqual(chunks);
  });

  it('跨窗边界的障碍按玩家半径余量剔除', () => {
    // 中心在窗前 / 窗后，但按「厚度 ± 玩家半径」伸进窗内 5cm → 剔除
    const pokingIn = [
      staged('before', 80, [
        { type: 'pillar', lane: 1, z: WINDOW_START - 80 - PILLAR_HALF + 0.05 },
      ]),
      staged('after', 100, [
        { type: 'guardrail', lane: 1, z: WINDOW_END - 100 + GUARDRAIL_HALF - 0.05 },
      ]),
    ];
    expect(obstacleList(cullObstaclesInWindow(pokingIn, WINDOW_START, WINDOW_END))).toEqual([]);

    // 余量没有伸进窗内（离窗口边缘还差 5cm）→ 保留
    const outside = [
      staged('before', 80, [
        { type: 'pillar', lane: 1, z: WINDOW_START - 80 - PILLAR_HALF - 0.05 },
      ]),
      staged('after', 100, [
        { type: 'guardrail', lane: 1, z: WINDOW_END - 100 + GUARDRAIL_HALF + 0.05 },
      ]),
    ];
    expect(cullObstaclesInWindow(outside, WINDOW_START, WINDOW_END)).toEqual(outside);
  });

  it('gap 缺省厚度取配置值：断崖长度同样计入余量', () => {
    const gapHalf = R + CONFIG.obstacle.depth.gap / 2;
    const chunks = [
      staged('a', 100, [{ type: 'gap', lane: null, z: WINDOW_END - 100 + gapHalf - 0.05 }]),
    ];
    // 断崖本体在窗后，但近边（扣掉半厚度与玩家半径）伸进窗内 → 剔除
    expect(obstacleList(cullObstaclesInWindow(chunks, WINDOW_START, WINDOW_END))).toEqual([]);
  });
});

describe('区间内障碍判定', () => {
  const OBSTACLES: readonly SwitchObstacle[] = [
    { z: 65, depth: 3 },
    { z: 85, depth: 1 },
    { z: 95, depth: 0.14 },
  ];

  it('区间内有 / 无障碍', () => {
    expect(hasObstacleInRange(60, 70, OBSTACLES)).toBe(true);
    expect(hasObstacleInRange(70, 84, OBSTACLES)).toBe(false);
    expect(hasObstacleInRange(300, 320, OBSTACLES)).toBe(false);
  });

  it('按厚度 ± 玩家半径判定，贴边不计入', () => {
    // 断崖 z=65 depth 3：占用 [65-1.5-R, 65+1.5+R] = [63.15, 66.85]
    expect(hasObstacleInRange(66.9, 80, OBSTACLES)).toBe(false);
    expect(hasObstacleInRange(66.5, 80, OBSTACLES)).toBe(true);
    // 断崖完全在区间之后：近边 63.15
    expect(hasObstacleInRange(50, 63, OBSTACLES)).toBe(false);
    expect(hasObstacleInRange(50, 63.2, OBSTACLES)).toBe(true);
  });
});

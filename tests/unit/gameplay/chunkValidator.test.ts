import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../../src/app/config';
import type { RawChunk } from '../../../src/gameplay/chunks/ChunkTypes';
import { validateChunk } from '../../../src/gameplay/chunks/ChunkValidator';

function raw(data: unknown, source = 'test.json'): RawChunk {
  return { source, data };
}

function errorsOf(data: unknown): readonly string[] {
  const result = validateChunk(raw(data));
  return result.ok ? [] : result.errors;
}

/** 一条合法的 3D chunk：侧道立柱 + 全宽低梁 */
function valid3d(): Record<string, unknown> {
  return {
    id: 'valid-3d',
    dimension: '3d',
    length: 30,
    curve: { dx: 2, entrySlope: 0, exitSlope: 0 },
    obstacles: [
      { type: 'pillar', lane: 0, z: 10 },
      { type: 'low_bar', lane: null, z: 22 },
    ],
  };
}

describe('chunk 校验器', () => {
  it('合法 chunk 通过，障碍深度取配置默认值', () => {
    const result = validateChunk(raw(valid3d()));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.chunk.id).toBe('valid-3d');
    expect(result.chunk.dimension).toBe('3d');
    expect(result.chunk.curve).toEqual({ dx: 2, entrySlope: 0, exitSlope: 0 });
    expect(result.chunk.obstacles).toHaveLength(2);
    expect(result.chunk.obstacles[0]?.depth).toBeUndefined();
  });

  it('根节点不是对象时直接失败', () => {
    expect(errorsOf([1, 2, 3])).toEqual(['test.json: 根节点必须是对象']);
  });

  it('id / dimension 非法', () => {
    expect(errorsOf({ ...valid3d(), id: '  ' })).toContain('test.json: id 必须是非空字符串');
    expect(errorsOf({ ...valid3d(), dimension: '4d' })).toContain(
      'test.json: dimension 必须是 "3d" / "2d" / "safe"',
    );
  });

  it('length 越界', () => {
    expect(errorsOf({ ...valid3d(), length: CONFIG.chunk.minLength - 1 }).length).toBeGreaterThan(0);
    expect(errorsOf({ ...valid3d(), length: CONFIG.chunk.maxLength + 1 }).length).toBeGreaterThan(0);
    expect(errorsOf({ ...valid3d(), length: Number.NaN }).length).toBeGreaterThan(0);
  });

  it('2d / safe 段不能带弯道', () => {
    const errors = errorsOf({ ...valid3d(), dimension: '2d' });
    expect(errors).toContain('test.json: curve 只有 3d chunk 可以带弯道，2d / safe 段必须直线');
  });

  it('弯道斜率与横移超上限', () => {
    expect(errorsOf({ ...valid3d(), curve: { dx: 0, entrySlope: 0.5, exitSlope: 0 } })).toContain(
      `test.json: curve.entrySlope 斜率 0.5 超过上限 ${CONFIG.chunk.maxSlope}`,
    );
    expect(errorsOf({ ...valid3d(), curve: { dx: 0, entrySlope: 0, exitSlope: -0.5 } })).toContain(
      `test.json: curve.exitSlope 斜率 -0.5 超过上限 ${CONFIG.chunk.maxSlope}`,
    );
    expect(errorsOf({ ...valid3d(), curve: { dx: 12, entrySlope: 0, exitSlope: 0 } })).toContain(
      `test.json: curve.dx 横移 12 超过上限 ${CONFIG.chunk.maxShift}m`,
    );
  });

  it('段内最大斜率超过上限（端点斜率合法但 dx 过大）', () => {
    const errors = errorsOf({
      ...valid3d(),
      length: 20,
      curve: { dx: CONFIG.chunk.maxShift, entrySlope: 0, exitSlope: 0 },
      obstacles: [],
    });
    expect(errors.some((message) => message.includes('段内最大斜率'))).toBe(true);
  });

  it('障碍距入口 / 出口不足', () => {
    expect(
      errorsOf({
        ...valid3d(),
        obstacles: [{ type: 'pillar', lane: 0, z: CONFIG.chunk.entryClearance - 1 }],
      }).some((message) => message.includes('距 chunk 入口不足')),
    ).toBe(true);
    expect(
      errorsOf({
        ...valid3d(),
        obstacles: [{ type: 'pillar', lane: 0, z: 30 - CONFIG.chunk.exitClearance + 1 }],
      }).some((message) => message.includes('距 chunk 出口不足')),
    ).toBe(true);
  });

  it('safe chunk 不能带障碍', () => {
    expect(errorsOf({ ...valid3d(), dimension: 'safe' })).toContain(
      'test.json: safe chunk 不能带障碍',
    );
  });

  it('障碍字段非法：类型 / 车道 / 厚度 / z', () => {
    expect(errorsOf({ ...valid3d(), obstacles: [{ type: 'wall', lane: 0, z: 10 }] })).toContain(
      'test.json: obstacles[0].type 未知障碍类型 "wall"',
    );
    expect(errorsOf({ ...valid3d(), obstacles: [{ type: 'pillar', lane: 3, z: 10 }] })).toContain(
      'test.json: obstacles[0].lane 必须是 null 或 0–2 的整数',
    );
    expect(errorsOf({ ...valid3d(), obstacles: [{ type: 'pillar', lane: 0, z: 'x' }] })).toContain(
      'test.json: obstacles[0].z 必须是数值',
    );
    expect(
      errorsOf({
        ...valid3d(),
        obstacles: [
          { type: 'pillar', lane: 0, z: 10, depth: CONFIG.chunk.maxObstacleDepth + 1 },
        ],
      }).some((message) => message.includes('obstacles[0].depth')),
    ).toBe(true);
  });

  it('全宽障碍必须 lane 为 null', () => {
    expect(errorsOf({ ...valid3d(), obstacles: [{ type: 'low_bar', lane: 1, z: 10 }] })).toContain(
      'test.json: obstacles[0].lane low_bar 横跨整条赛道，lane 必须为 null',
    );
    expect(errorsOf({ ...valid3d(), obstacles: [{ type: 'gap', lane: 0, z: 10 }] })).toContain(
      'test.json: obstacles[0].lane gap 横跨整条赛道，lane 必须为 null',
    );
  });

  it('3D 必死组合：三条车道都没有可通过路线', () => {
    const errors = errorsOf({
      ...valid3d(),
      obstacles: [
        { type: 'low_bar', lane: null, z: 10 },
        { type: 'low_bar', lane: null, z: 12 },
      ],
    });
    expect(errors).toContain('test.json: 三条车道都没有可通过路线（必死组合）');
  });

  it('2D 投影后必死：同一路线上连续障碍净距不足', () => {
    const errors = errorsOf({
      id: 'bad-2d',
      dimension: '2d',
      length: 30,
      obstacles: [
        { type: 'guardrail', lane: 0, z: 10 },
        { type: 'guardrail', lane: 2, z: 12 },
      ],
    });
    expect(errors).toContain('test.json: 2D 中道没有可通过的跳 / 滑路线（投影后必死）');
  });

  it('3D 允许靠变道通过：两条车道被堵、第三条车道可通行', () => {
    const result = validateChunk(
      raw({
        id: 'lane-change',
        dimension: '3d',
        length: 30,
        obstacles: [
          { type: 'pillar', lane: 0, z: 10 },
          { type: 'pillar', lane: 0, z: 12 },
          { type: 'pillar', lane: 1, z: 10 },
          { type: 'pillar', lane: 1, z: 12 },
        ],
      }),
    );
    expect(result.ok).toBe(true);
  });

  it('难度阶梯 stage：缺省不写，越界 / 非整数被拒绝', () => {
    const result = validateChunk(
      raw({
        ...valid3d(),
        obstacles: [
          { type: 'pillar', lane: 0, z: 10 },
          { type: 'low_bar', lane: null, z: 22, stage: 2 },
        ],
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.chunk.obstacles[0]?.stage).toBeUndefined();
    expect(result.chunk.obstacles[1]?.stage).toBe(2);

    const maxStage = CONFIG.difficulty.stages.length - 1;
    const message = `test.json: obstacles[0].stage 必须是 0–${maxStage} 的整数`;
    for (const stage of [maxStage + 1, -1, 1.5, '1']) {
      expect(
        errorsOf({ ...valid3d(), obstacles: [{ type: 'pillar', lane: 0, z: 10, stage }] }),
        String(stage),
      ).toContain(message);
    }
  });
});

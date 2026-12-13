import { CONFIG } from '../../app/config';
import { hermiteSlope, isStraightCurve } from './centerline';
import {
  OBSTACLE_KINDS,
  type ChunkCurve,
  type ChunkDefinition,
  type ChunkObstacleDef,
  type ObstacleKind,
  type RawChunk,
} from './ChunkTypes';
import { obstacleDepth } from './obstacleGeometry';

export type ChunkValidation =
  | { readonly ok: true; readonly chunk: ChunkDefinition }
  | { readonly ok: false; readonly errors: readonly string[] };

/** 通过障碍所需的动作：决定同一路线上连续障碍之间需要的净距 */
const PASS_ACTION: Readonly<Record<ObstacleKind, 'slide' | 'jump'>> = {
  low_bar: 'slide',
  pillar: 'jump',
  iron_frame: 'jump',
  guardrail: 'jump',
  gap: 'jump',
};

const SLOPE_TOLERANCE = 1e-9;

/**
 * chunk 校验：结构、取值范围、中心线斜率、障碍净空、路线可通行性。
 * 失败时返回带字段路径的具体错误（如 `obstacles[2].type`），生成器据此回退到内置安全 chunk。
 */
export function validateChunk(raw: RawChunk): ChunkValidation {
  const errors: string[] = [];
  const data = raw.data;
  if (!isRecord(data)) {
    return { ok: false, errors: [`${raw.source}: 根节点必须是对象`] };
  }

  const id = data.id;
  if (typeof id !== 'string' || id.trim() === '') {
    errors.push('id 必须是非空字符串');
  }

  const dimension = data.dimension;
  if (dimension !== '3d' && dimension !== '2d' && dimension !== 'safe') {
    errors.push('dimension 必须是 "3d" / "2d" / "safe"');
  }

  const length = data.length;
  const lengthOk =
    typeof length === 'number' &&
    Number.isFinite(length) &&
    length >= CONFIG.chunk.minLength &&
    length <= CONFIG.chunk.maxLength;
  if (!lengthOk) {
    errors.push(
      `length 必须是 ${CONFIG.chunk.minLength}–${CONFIG.chunk.maxLength} 的数值，当前为 ${String(length)}`,
    );
  }

  const curve = parseCurve(data.curve, errors);
  if (curve !== null && dimension !== undefined && dimension !== '3d' && !isStraightCurve(curve)) {
    errors.push('curve 只有 3d chunk 可以带弯道，2d / safe 段必须直线');
  }
  if (curve !== null && lengthOk) {
    const maxSlope = sampleMaxSlope(curve, length);
    if (maxSlope > CONFIG.chunk.maxSlope + SLOPE_TOLERANCE) {
      errors.push(
        `curve 段内最大斜率 ${maxSlope.toFixed(3)} 超过上限 ${CONFIG.chunk.maxSlope}`,
      );
    }
  }

  const obstacles = parseObstacles(data.obstacles, errors);
  if (lengthOk) {
    for (let i = 0; i < obstacles.length; i++) {
      const obstacle = obstacles[i];
      if (obstacle === undefined) continue;
      const depth = obstacleDepth(obstacle);
      const near = obstacle.z - depth / 2;
      const far = obstacle.z + depth / 2;
      if (near < CONFIG.chunk.entryClearance) {
        errors.push(
          `obstacles[${i}].z 距 chunk 入口不足 ${CONFIG.chunk.entryClearance}m（近端 ${near.toFixed(2)}m）`,
        );
      }
      if (far > length - CONFIG.chunk.exitClearance) {
        errors.push(
          `obstacles[${i}].z 距 chunk 出口不足 ${CONFIG.chunk.exitClearance}m（远端 ${far.toFixed(2)}m）`,
        );
      }
    }
  }

  if (dimension === 'safe' && obstacles.length > 0) {
    errors.push('safe chunk 不能带障碍');
  }
  if (lengthOk && (dimension === '3d' || dimension === '2d')) {
    const lanes = CONFIG.world.laneCenters.length;
    if (dimension === '3d') {
      if (!hasPassableLane(obstacles, lanes)) {
        errors.push('三条车道都没有可通过路线（必死组合）');
      }
    } else if (!isRoutePassable(obstacles)) {
      errors.push('2D 中道没有可通过的跳 / 滑路线（投影后必死）');
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors: errors.map((message) => `${raw.source}: ${message}`) };
  }

  return {
    ok: true,
    chunk: {
      id: id as string,
      dimension: dimension as ChunkDefinition['dimension'],
      length: length as number,
      curve,
      obstacles,
    },
  };
}

/** 至少一条车道的路线可通过（3D：可以靠变道换到该车道） */
function hasPassableLane(obstacles: readonly ChunkObstacleDef[], lanes: number): boolean {
  for (let lane = 0; lane < lanes; lane++) {
    const onLane = obstacles.filter((obstacle) => obstacle.lane === null || obstacle.lane === lane);
    if (isRoutePassable(onLane)) return true;
  }
  return false;
}

/** 路线上每个障碍都能靠跳 / 滑通过，且相邻障碍之间留足落地 / 起身净距 */
function isRoutePassable(obstacles: readonly ChunkObstacleDef[]): boolean {
  const sorted = [...obstacles].sort((a, b) => a.z - b.z);
  for (let i = 1; i < sorted.length; i++) {
    const previous = sorted[i - 1];
    const next = sorted[i];
    if (previous === undefined || next === undefined) continue;
    const spacing = next.z - obstacleDepth(next) / 2 - (previous.z + obstacleDepth(previous) / 2);
    const required =
      PASS_ACTION[previous.type] === 'jump'
        ? CONFIG.chunk.clearanceAfterJump
        : CONFIG.chunk.clearanceAfterSlide;
    if (spacing < required) return false;
  }
  return true;
}

function sampleMaxSlope(curve: ChunkCurve, length: number): number {
  const steps = Math.max(1, Math.ceil(length / CONFIG.chunk.sampleStep));
  let max = 0;
  for (let i = 0; i <= steps; i++) {
    max = Math.max(max, Math.abs(hermiteSlope(i / steps, length, curve)));
  }
  return max;
}

function parseCurve(value: unknown, errors: string[]): ChunkCurve | null {
  if (value === undefined || value === null) return null;
  if (!isRecord(value)) {
    errors.push('curve 必须是对象或 null');
    return null;
  }
  const { dx, entrySlope, exitSlope } = value;
  const fields = { dx, entrySlope, exitSlope };
  let ok = true;
  for (const key of ['dx', 'entrySlope', 'exitSlope'] as const) {
    if (typeof fields[key] !== 'number' || !Number.isFinite(fields[key])) {
      errors.push(`curve.${key} 必须是数值`);
      ok = false;
    }
  }
  if (!ok) return null;

  const curve: ChunkCurve = {
    dx: dx as number,
    entrySlope: entrySlope as number,
    exitSlope: exitSlope as number,
  };
  if (Math.abs(curve.dx) > CONFIG.chunk.maxShift) {
    errors.push(`curve.dx 横移 ${curve.dx} 超过上限 ${CONFIG.chunk.maxShift}m`);
  }
  if (Math.abs(curve.entrySlope) > CONFIG.chunk.maxSlope) {
    errors.push(`curve.entrySlope 斜率 ${curve.entrySlope} 超过上限 ${CONFIG.chunk.maxSlope}`);
  }
  if (Math.abs(curve.exitSlope) > CONFIG.chunk.maxSlope) {
    errors.push(`curve.exitSlope 斜率 ${curve.exitSlope} 超过上限 ${CONFIG.chunk.maxSlope}`);
  }
  return curve;
}

function parseObstacles(value: unknown, errors: string[]): ChunkObstacleDef[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    errors.push('obstacles 必须是数组');
    return [];
  }

  const obstacles: ChunkObstacleDef[] = [];
  const laneCount = CONFIG.world.laneCenters.length;
  const entries: readonly unknown[] = value;
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const field = `obstacles[${i}]`;
    if (!isRecord(entry)) {
      errors.push(`${field} 必须是对象`);
      continue;
    }

    const type = entry.type;
    if (!isObstacleKind(type)) {
      errors.push(`${field}.type 未知障碍类型 ${JSON.stringify(type)}`);
      continue;
    }

    const lane = entry.lane ?? null;
    if (
      lane !== null &&
      (typeof lane !== 'number' || !Number.isInteger(lane) || lane < 0 || lane >= laneCount)
    ) {
      errors.push(`${field}.lane 必须是 null 或 0–${laneCount - 1} 的整数`);
      continue;
    }
    if (lane !== null && (type === 'low_bar' || type === 'gap')) {
      errors.push(`${field}.lane ${type} 横跨整条赛道，lane 必须为 null`);
      continue;
    }

    const z = entry.z;
    if (typeof z !== 'number' || !Number.isFinite(z)) {
      errors.push(`${field}.z 必须是数值`);
      continue;
    }

    const depth = entry.depth;
    if (
      depth !== undefined &&
      (typeof depth !== 'number' ||
        !Number.isFinite(depth) ||
        depth <= 0 ||
        depth > CONFIG.chunk.maxObstacleDepth)
    ) {
      errors.push(`${field}.depth 必须是 0–${CONFIG.chunk.maxObstacleDepth} 的正数`);
      continue;
    }

    obstacles.push(depth === undefined ? { type, lane, z } : { type, lane, z, depth });
  }
  return obstacles;
}

function isObstacleKind(value: unknown): value is ObstacleKind {
  return OBSTACLE_KINDS.includes(value as ObstacleKind);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

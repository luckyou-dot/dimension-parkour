import { CONFIG } from '../../app/config';
import { jumpPadFlightDistance } from '../jumpMetrics';
import { hermiteSlope, isStraightCurve } from './centerline';
import { OBSTACLE_ID_STRIDE } from './ChunkRuntime';
import {
  OBSTACLE_KINDS,
  type ChunkCurve,
  type ChunkDefinition,
  type ChunkDimension,
  type ChunkObstacleDef,
  type ObstacleKind,
  type RawChunk,
} from './ChunkTypes';
import {
  OBSTACLE_REGISTRY,
  obstacleHalfSpan,
  obstacleLanes,
  obstaclePassAction,
} from './obstacles/ObstacleRegistry';
import type { PassAction } from './obstacles/ObstacleTypes';

export type ChunkValidation =
  | { readonly ok: true; readonly chunk: ChunkDefinition }
  | { readonly ok: false; readonly errors: readonly string[] };

const SLOPE_TOLERANCE = 1e-9;
/** 每个障碍都有的通用字段；其余键必须属于该类型的专属字段 */
const COMMON_FIELDS = ['type', 'lane', 'z', 'depth', 'stage'] as const;

/**
 * chunk 校验：结构、取值范围、类型专属参数、中心线斜率、障碍净空、路线可通行性。
 * 失败时返回带字段路径的具体错误（如 `obstacles[2].type`），生成器据此回退到内置安全 chunk。
 *
 * 这里只做**规则层**校验（参数范围、几何自洽、反应净距）；「有没有一条无伤路线」
 * 由 `ChunkSolver` 的无头求解给出（单测与 `scripts/validate-chunks.ts` 对清单逐个求解）。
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
  const dimensionOk = dimension === '3d' || dimension === '2d' || dimension === 'safe';
  if (!dimensionOk) {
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

  const obstacles = parseObstacles(data.obstacles, dimensionOk ? dimension : 'safe', errors);
  if (obstacles.length > OBSTACLE_ID_STRIDE) {
    errors.push(`obstacles 最多 ${OBSTACLE_ID_STRIDE} 个，当前为 ${obstacles.length}`);
  }
  if (lengthOk) {
    for (let i = 0; i < obstacles.length; i++) {
      const obstacle = obstacles[i];
      if (obstacle === undefined) continue;
      const half = obstacleHalfSpan(obstacle);
      const near = obstacle.z - half;
      const far = obstacle.z + half;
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
    const onLane = obstacles.filter((obstacle) => {
      const occupied = obstacleLanes(obstacle);
      return occupied.includes(null) || occupied.includes(lane);
    });
    if (isRoutePassable(onLane)) return true;
  }
  return false;
}

/** 路线上每个障碍都能靠跳 / 滑通过，且相邻障碍之间留足落地 / 起身净距 */
function isRoutePassable(obstacles: readonly ChunkObstacleDef[]): boolean {
  const sorted = [...obstacles].sort((a, b) => a.z - b.z);
  let previousFar = 0;
  let previousAction: PassAction | null = null;
  for (let i = 0; i < sorted.length; i++) {
    const obstacle = sorted[i];
    if (obstacle === undefined) continue;
    const half = obstacleHalfSpan(obstacle);
    const near = obstacle.z - half;
    const far = obstacle.z + half;
    const action = obstaclePassAction(obstacle);
    // 不需要动作的障碍（高台：可从下方直接跑过，也可二段跳落上去）不参与净距配对
    if (action === 'none') continue;

    if (previousAction === 'jump' || previousAction === 'slide') {
      const required =
        previousAction === 'jump'
          ? CONFIG.chunk.clearanceAfterJump
          : CONFIG.chunk.clearanceAfterSlide;
      if (near - previousFar < required) return false;
    }
    if (action === 'pad' && !padFollowUpClear(sorted, i)) return false;

    previousFar = far;
    previousAction = action;
  }
  return true;
}

/**
 * 弹跳板之后的要求：飞行区与落地点之后 `jumpPad.landingClearance` 内不能有障碍
 * （会撞上或落地即受击）；坑（gap / crumble）可以飞过去，但落地点附近不能是坑。
 */
function padFollowUpClear(sorted: readonly ChunkObstacleDef[], padIndex: number): boolean {
  const pad = sorted[padIndex];
  if (pad === undefined) return true;
  const padHalf = obstacleHalfSpan(pad);
  const padNear = pad.z - padHalf;
  const padFar = pad.z + padHalf;
  const radius = CONFIG.player.radius;
  const flight = jumpPadFlightDistance();
  const landStart = padNear - radius + flight;
  const landEnd = padFar + radius + flight;
  const keepOut = landEnd + CONFIG.obstacle.jumpPad.landingClearance;

  for (let j = padIndex + 1; j < sorted.length; j++) {
    const next = sorted[j];
    if (next === undefined) continue;
    const half = obstacleHalfSpan(next);
    const near = next.z - half;
    const far = next.z + half;
    if (near >= keepOut) break;
    if (next.type === 'gap' || next.type === 'crumble') {
      if (far > landStart - 0.5 && near < landEnd + 0.5) return false;
    } else if (far > padNear) {
      return false;
    }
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

function parseObstacles(
  value: unknown,
  dimension: ChunkDimension,
  errors: string[],
): ChunkObstacleDef[] {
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
    const definition = OBSTACLE_REGISTRY[type];

    const lane = entry.lane ?? null;
    const laneIsIndex =
      typeof lane === 'number' && Number.isInteger(lane) && lane >= 0 && lane < laneCount;
    if (definition.laneMode === 'null') {
      if (lane !== null) {
        errors.push(`${field}.lane ${type} 横跨整条赛道，lane 必须为 null`);
        continue;
      }
    } else if (lane !== null && !laneIsIndex) {
      errors.push(`${field}.lane 必须是 null 或 0–${laneCount - 1} 的整数`);
      continue;
    } else if (definition.laneMode === 'required' && lane === null) {
      errors.push(`${field}.lane ${type} 必须指定车道 0–${laneCount - 1}`);
      continue;
    }

    const z = entry.z;
    if (typeof z !== 'number' || !Number.isFinite(z)) {
      errors.push(`${field}.z 必须是数值`);
      continue;
    }

    const depth = entry.depth;
    // 高台是长条平台（14–18m），不受普通障碍 12m 厚度上限约束；范围由 HighPlatform.parseParams 校验
    const maxDepth =
      type === 'high_platform'
        ? CONFIG.obstacle.highPlatform.maxLength
        : CONFIG.chunk.maxObstacleDepth;
    if (
      depth !== undefined &&
      (typeof depth !== 'number' || !Number.isFinite(depth) || depth <= 0 || depth > maxDepth)
    ) {
      errors.push(`${field}.depth 必须是 0–${maxDepth} 的正数`);
      continue;
    }

    for (const key of Object.keys(entry)) {
      if (COMMON_FIELDS.includes(key as (typeof COMMON_FIELDS)[number])) continue;
      if ((definition.params as readonly string[]).includes(key)) continue;
      errors.push(`${field}.${key} 不是 ${type} 的字段`);
    }

    const base = {
      type,
      lane,
      z,
      ...(depth === undefined ? {} : { depth }),
    };
    const parsed = definition.parseParams(entry, base, { field, dimension, errors });
    if (parsed === null) continue;

    // 难度阶梯（P6 第三段）：stage 缺省 0（所有阶段都出现），必须是 0–最高阶段的整数
    const stage = entry.stage;
    if (stage !== undefined) {
      const maxStage = CONFIG.difficulty.stages.length - 1;
      if (typeof stage !== 'number' || !Number.isInteger(stage) || stage < 0 || stage > maxStage) {
        errors.push(`${field}.stage 必须是 0–${maxStage} 的整数`);
        continue;
      }
      obstacles.push({ ...parsed, stage });
    } else {
      obstacles.push(parsed);
    }
  }
  return obstacles;
}

function isObstacleKind(value: unknown): value is ObstacleKind {
  return OBSTACLE_KINDS.includes(value as ObstacleKind);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

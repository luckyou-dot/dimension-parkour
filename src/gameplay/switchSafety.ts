import { CONFIG } from '../app/config';
import type { DimensionMode } from '../core/collision/layers';
import type { ChunkDefinition } from './chunks/ChunkTypes';
import { obstacleHalfSpan } from './chunks/obstacles/ObstacleRegistry';

/**
 * 换维「落地安全窗」与「切点前净空」的判定：纯函数，便于单测。
 *
 * 为什么需要：换维有约 1.25–2.30s 过渡保护，期间玩家以巡航速度前进且不判定障碍；
 * 保护结束时正前方若正好有障碍，就会「切换后落地即撞 / 掉坑」。因此净空由**构造**保证：
 * - 切点后：定案时把暂存（pending）目标模式内容里与落地安全窗相交的障碍剔除；
 * - 切点前：候选边界前「速度 × switchApproachLead」内有障碍时，在该边界补一段无障碍进场段。
 *
 * 与保护期语义一致：保护期内**只跳过 hazard / lethal，坠落（断崖）与被 world 实体阻挡仍结算**；
 * 因此 gap 与 world 实体都算危险，一律按「障碍沿 z 的占位 ± 玩家半径」判定相交，
 * 不区分车道、不做模式筛选，也不用运行时投影（`world.solids` 随当前模式变化）。
 */

/** 判定只需要位置与沿 z 的占位，与障碍来源（chunk / 调试轨道）无关；不区分车道 */
export interface SwitchObstacle {
  /** 障碍中心 z（m，世界前进轴） */
  readonly z: number;
  /** 沿 z 的占位长度：厚度，摆锤锯另加摆动幅度，gap / crumble 为缺口长度 */
  readonly depth: number;
}

/** 暂存（pending）的目标模式 chunk：定案时剔除落地窗内的障碍后提交为激活 chunk */
export interface StagedChunk {
  readonly definition: ChunkDefinition;
  readonly startZ: number;
}

/**
 * 某个换维方向的过渡保护时长（s）：`max(transitionInvincibleDuration, 转镜 + 登场 + 余量)`，
 * 与 `DimensionManager.beginSwitch` 的公式保持一致（3D→2D≈2.30s、2D→3D≈1.25s）。
 */
export function switchProtectionDuration(mode: DimensionMode): number {
  const rotate =
    mode === '2d' ? CONFIG.dimension.rotateDurationTo2d : CONFIG.dimension.rotateDurationTo3d;
  const entrance =
    mode === '2d'
      ? CONFIG.dimension.entranceDurationTo2d
      : CONFIG.dimension.entranceDurationTo3d;
  return Math.max(
    CONFIG.dimension.transitionInvincibleDuration,
    rotate + entrance + CONFIG.dimension.transitionProtectionMargin,
  );
}

/**
 * 安全窗长度（m）= 保护行程 + 落地反应距离
 * = `speed × 保护时长 + speed × switchReactionLead`，全部由配置推导，不写死米数。
 */
export function computeSwitchSafetyWindowLength(speed: number, mode: DimensionMode): number {
  return speed * (switchProtectionDuration(mode) + CONFIG.dimension.switchReactionLead);
}

/** 切点前净空长度（m）= `speed × switchApproachLead`；候选边界前该范围内不放障碍 */
export function computeSwitchApproachLength(speed: number = CONFIG.run.speed): number {
  return speed * CONFIG.dimension.switchApproachLead;
}

/** 障碍沿 z 的半厚度（含玩家半径余量）：gap 时 depth 为断崖长度 */
function obstacleHalfDepth(obstacle: SwitchObstacle): number {
  return Math.max(obstacle.depth, 0) / 2 + CONFIG.player.radius;
}

/** 障碍占用区间 [z - half, z + half] 是否与 (start, end) 有交集；完全落在区间外的不算 */
function overlapsRange(obstacle: SwitchObstacle, start: number, end: number): boolean {
  const half = obstacleHalfDepth(obstacle);
  return obstacle.z + half > start && obstacle.z - half < end;
}

/** 区间 (start, end) 内是否存在障碍（按厚度 ± 玩家半径判定，不区分车道） */
export function hasObstacleInRange(
  start: number,
  end: number,
  obstacles: readonly SwitchObstacle[],
): boolean {
  return obstacles.some((obstacle) => overlapsRange(obstacle, start, end));
}

/**
 * 剔除暂存内容中与落地安全窗 `[windowStart, windowEnd]` 相交的障碍
 * （所有类型一律剔除，不区分车道；弹跳板也剔除，避免落地窗内被弹起）。
 * 窗外的障碍原样保留（类型 / 车道 / 位置不变）；返回新列表，不修改入参。
 */
export function cullObstaclesInWindow(
  staged: readonly StagedChunk[],
  windowStart: number,
  windowEnd: number,
): StagedChunk[] {
  return staged.map((chunk) => {
    const obstacles = chunk.definition.obstacles.filter((obstacle) => {
      const absolute: SwitchObstacle = {
        z: chunk.startZ + obstacle.z,
        depth: 2 * obstacleHalfSpan(obstacle),
      };
      return !overlapsRange(absolute, windowStart, windowEnd);
    });
    return { ...chunk, definition: { ...chunk.definition, obstacles } };
  });
}

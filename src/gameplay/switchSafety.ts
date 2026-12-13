import { CONFIG } from '../app/config';
import type { DimensionMode } from '../core/collision/layers';

/**
 * 换维「落地安全窗」：判定在切点之后、玩家能重新对障碍做出反应之前，相关车道上是否存在
 * 会导致「撞上 / 阻挡 / 掉坑」的障碍。用于换维排期选点，纯函数便于单测。
 *
 * 为什么需要：换维有约 1.25–2.30s 过渡保护，期间玩家以约 10 m/s 前进约 12.5–23m 且不判定障碍；
 * 保护结束时正前方若正好有障碍，就会「切换后落地即撞 / 掉坑」。安全窗把这段行程 + 落地反应
 * 距离一起纳入判定，选点主动避开它。
 *
 * 与保护期语义一致：保护期内**只跳过 hazard / lethal，坠落（断崖）与被 world 实体阻挡仍结算**；
 * 因此安全窗必须把 gap（掉坑）与 world 实体（阻挡）都算作危险，且不能用运行时投影
 * （`world.solids` 随当前模式变化）——直接用与模式无关的障碍列表。
 */

/** 安全窗判定只需要位置 / 厚度 / 车道，与障碍来源（chunk / 调试轨道）无关 */
export interface SwitchObstacle {
  /** 障碍中心 z（m，世界前进轴） */
  readonly z: number;
  /** 沿 z 的厚度；gap 时表示断崖长度 */
  readonly depth: number;
  /** 车道序号；null 表示横跨整条赛道 */
  readonly lane: number | null;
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

/** 该障碍是否落在目标模式的相关车道上：2D 全车道（投影居中），3D 仅全景障碍与中道 */
function isObstacleRelevant(obstacle: SwitchObstacle, mode: DimensionMode): boolean {
  if (obstacle.lane === null) return true; // 横跨整条赛道（gap / 全宽低梁）
  if (mode === '2d') return true; // 2D 投影到中央道，侧道也算
  return obstacle.lane === 1; // 3D 只计中道；侧道轻障碍可后期变道躲，不计
}

/** 障碍沿 z 的半厚度（含玩家半径余量）：gap 时 depth 为断崖长度 */
function obstacleHalfDepth(obstacle: SwitchObstacle): number {
  return Math.max(obstacle.depth, 0) / 2 + CONFIG.player.radius;
}

/**
 * 从切点沿前进方向到最近一个「相关障碍近边」的净空距离（m）。
 * - 障碍完全在切点身后（远边 ≤ 切点）时忽略；
 * - 若有障碍压在切点上（近边早于切点、远边晚于切点）则返回 0。
 * 没有相关障碍时返回 Infinity。
 */
export function switchLandingClearance(
  distance: number,
  mode: DimensionMode,
  obstacles: readonly SwitchObstacle[],
): number {
  let minClearance = Infinity;
  for (const obstacle of obstacles) {
    if (!isObstacleRelevant(obstacle, mode)) continue;
    const half = obstacleHalfDepth(obstacle);
    if (obstacle.z + half <= distance) continue; // 已在身后
    const clearance = Math.max(0, obstacle.z - half - distance);
    if (clearance < minClearance) minClearance = clearance;
  }
  return minClearance;
}

/**
 * 落地安全窗判定：从切点到「保护行程 + 反应距离」结束的窗口内，相关车道是否有障碍。
 * 有则不安全（换维排期应后移）；窗口内无相关障碍则安全。
 */
export function isSwitchLandingSafe(
  distance: number,
  mode: DimensionMode,
  obstacles: readonly SwitchObstacle[],
  speed: number = CONFIG.run.speed,
): boolean {
  return (
    switchLandingClearance(distance, mode, obstacles) >=
    computeSwitchSafetyWindowLength(speed, mode)
  );
}

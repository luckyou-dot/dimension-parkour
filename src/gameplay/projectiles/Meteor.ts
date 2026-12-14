import { CONFIG } from '../../app/config';
import { createAabb, type Aabb } from '../../core/collision/shapes';

/**
 * 陨石球心高度（m）：从 `startHeight` 沿斜线匀速落向会合点，`elapsed ≥ leadTime` 后贴地。
 * 陨石飞行途中不参与判定（它在到达会合点之前始终在玩家前方上空），只有落地冲击波是 hazard。
 */
export function meteorHeightAt(elapsed: number, leadTime: number): number {
  const { startHeight } = CONFIG.projectiles.meteor;
  if (leadTime <= 0) return CONFIG.world.groundY;
  const remaining = Math.min(1, Math.max(0, 1 - elapsed / leadTime));
  return CONFIG.world.groundY + startHeight * remaining;
}

/** 落地冲击波判定盒：以落点为中心、半径 = 半个车道宽、高 `shockHeight`（跳过即可） */
export function meteorShockBox(x: number, z: number): Aabb {
  const { radius, shockHeight } = CONFIG.projectiles.meteor;
  return createAabb(x, z, radius * 2, shockHeight, radius * 2, CONFIG.world.groundY);
}

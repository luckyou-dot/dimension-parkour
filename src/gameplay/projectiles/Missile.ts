import { CONFIG } from '../../app/config';
import { createAabb, type Aabb } from '../../core/collision/shapes';

export type MissileKind = 'missile_slide' | 'missile_run' | 'missile_jump';

export interface MissileBand {
  readonly bottom: number;
  readonly height: number;
}

/**
 * 导弹判定盒的竖直范围（2026-12-20 用户指定三种发射高度：滑铲高度 / 正常奔跑高度 / 第一次跳跃高度）：
 * - missile_slide 滑铲高度 [0.42, 0.87]m：压在滑铲碰撞高度（0.9m）之内，站立与滑铲都会命中，只能跳跃越过；
 * - missile_run 正常奔跑高度 [1.25, 1.70]m：命中站立奔跑；滑铲（0.9m）从下方、首跳从上方都能躲；
 * - missile_jump 第一次跳跃高度 [2.52, 2.97]m：站立（1.8m）/ 滑铲从下方通过；
 *   第一次跳跃时角色身体穿过这一高度带（首跳脚底最高约 2.2m、身体到头顶约 4.0m），起跳会被击中。
 */
export function missileBand(kind: MissileKind): MissileBand {
  const { slideBottom, slideHeight, runBottom, runHeight, jumpBottom, jumpHeight } =
    CONFIG.projectiles.missile;
  switch (kind) {
    case 'missile_slide':
      return { bottom: slideBottom, height: slideHeight };
    case 'missile_run':
      return { bottom: runBottom, height: runHeight };
    case 'missile_jump':
      return { bottom: jumpBottom, height: jumpHeight };
  }
}

/** 导弹弹体中心高度（m） */
export function missileCenterY(kind: MissileKind): number {
  const band = missileBand(kind);
  return band.bottom + band.height / 2;
}

/**
 * 导弹判定盒：沿车道（z）飞行，x / z 居中于 (x, z)。
 * 盒宽 = 2 × 半径、盒长 = 弹体长度；2D 模式下由收集器投影到中央车道。
 */
export function missileBox(kind: MissileKind, x: number, z: number): Aabb {
  const { length, radius } = CONFIG.projectiles.missile;
  const band = missileBand(kind);
  return createAabb(x, z, radius * 2, band.height, length, band.bottom);
}

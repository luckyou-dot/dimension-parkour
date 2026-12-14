import { CONFIG } from '../../app/config';
import { createAabb, type Aabb } from '../../core/collision/shapes';

export type MissileKind = 'missile_low' | 'missile_high';

export interface MissileBand {
  readonly bottom: number;
  readonly height: number;
}

/**
 * 导弹判定盒的竖直范围（用户 2026-12-14：滑铲或跳跃都应能躲导弹）：
 * 低空 [1.0, 1.45]m、高空 [1.2, 1.65]m——都在滑铲高度（0.9m）之上、单跳能越过的高度之内，
 * 所以滑铲从下面过、跳跃从上面过都能躲开；高空导弹顶更高，起跳时机更紧。
 */
export function missileBand(kind: MissileKind): MissileBand {
  const { lowBottom, lowHeight, highBottom, highHeight } = CONFIG.projectiles.missile;
  return kind === 'missile_low'
    ? { bottom: lowBottom, height: lowHeight }
    : { bottom: highBottom, height: highHeight };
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

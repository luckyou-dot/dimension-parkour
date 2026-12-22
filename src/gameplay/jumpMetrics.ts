import { CONFIG } from '../app/config';

/** 跳跃的派生量：由 `CONFIG.jump` 推出，校验器 / 求解器 / 文档共用，不另写死数值 */
function jumpApexHeight(speed: number): number {
  return (speed * speed) / (2 * CONFIG.jump.gravity);
}

/** 起跳到落回地面的滞空时间（s） */
export function jumpAirtime(speed: number): number {
  return (2 * speed) / CONFIG.jump.gravity;
}

/** 起跳到落地的水平距离（m，按当前巡航速度） */
export function jumpDistance(speed: number): number {
  return CONFIG.run.speed * jumpAirtime(speed);
}

/** 从 height 高度自由落回地面的水平前进距离（m，按当前巡航速度）：高台末端落点用 */
export function fallDistance(height: number): number {
  return CONFIG.run.speed * Math.sqrt((2 * height) / CONFIG.jump.gravity);
}

/** 首跳最高点（m） */
export function firstJumpHeight(): number {
  return jumpApexHeight(CONFIG.jump.firstJumpSpeed);
}

/** 二段跳叠加后的最高点（m）：在首跳最高点再起跳 */
export function maxJumpHeight(): number {
  return firstJumpHeight() + jumpApexHeight(CONFIG.jump.doubleJumpSpeed);
}

/** 弹跳板起跳速度（m/s）：固定弹到 `obstacle.jumpPad.height` */
export function jumpPadLaunchSpeed(): number {
  return Math.sqrt(2 * CONFIG.jump.gravity * CONFIG.obstacle.jumpPad.height);
}

/** 弹跳板起跳到落地的水平距离（m） */
export function jumpPadFlightDistance(): number {
  return jumpDistance(jumpPadLaunchSpeed());
}

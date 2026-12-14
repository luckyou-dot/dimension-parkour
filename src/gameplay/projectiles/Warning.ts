/**
 * 飞行物预警：导弹的红色轨迹带 / 陨石的落点圈。
 * 生成时确定，之后只推进计时；表现层据此绘制，`leadTime` 恒 ≥ `CONFIG.projectiles.warnLeadTime`。
 */
export type WarningKind = 'trajectory' | 'landing';

export interface ProjectileWarning {
  readonly kind: WarningKind;
  /** 相对中心线的车道偏移 */
  readonly laneX: number;
  /** 会合点 / 落点中心（世界 z） */
  readonly meetZ: number;
  /** 轨迹带所在高度（导弹弹体中心）或冲击波高度（陨石） */
  readonly height: number;
  /** 落点圈半径（m）；轨迹带为 0 */
  readonly radius: number;
  /** 从生成到会合的时长（s） */
  readonly leadTime: number;
  /** 已经过的时长（s） */
  elapsed: number;
}

/** 预警进度 0–1（1 = 即将命中） */
export function warningProgress(warning: ProjectileWarning): number {
  if (warning.leadTime <= 0) return 1;
  return Math.min(1, Math.max(0, warning.elapsed / warning.leadTime));
}

/** 距离命中还剩多久（s） */
export function warningRemaining(warning: ProjectileWarning): number {
  return Math.max(0, warning.leadTime - warning.elapsed);
}

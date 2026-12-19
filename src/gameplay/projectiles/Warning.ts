/**
 * 飞行物预警：导弹的红色激光轨迹 / 会合点落点准星。
 * 生成时确定，之后只推进计时；表现层据此绘制，`leadTime` 恒 ≥ `CONFIG.projectiles.warnLeadTime`。
 */
export interface ProjectileWarning {
  /** 相对中心线的车道偏移 */
  readonly laneX: number;
  /** 会合点中心（世界 z） */
  readonly meetZ: number;
  /** 轨迹带所在高度（弹体中心） */
  readonly height: number;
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

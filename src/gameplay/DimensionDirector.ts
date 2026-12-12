import { CONFIG } from '../app/config';
import type { DimensionMode } from '../core/collision/layers';
import { createRng, randomInt, type Rng } from '../core/rng';

/**
 * 维度导演：只决定「什么时候切、切到哪个模式」，不碰相机、不碰玩家、不改速度。
 *
 * - 距上一次切换 60–90m 随机（整数）安排下一次；
 * - 切换点吸附到 chunk 边界（P4 用每 20m 的虚拟边界占位，P5 换成真实 chunk 边界）；
 * - 若吸附后的边界不安全（附近有障碍），沿虚拟边界向前扫描到安全点，最多前进 maxSafetyScanDistance；
 * - 起始为 3D，第一次切到 2D，之后 3D / 2D 交替；
 * - 固定种子：同一次启动 / 重开可复现，单测与冒烟验证可预期。
 */
/**
 * 本次切点相对随机候选的调整态（用于 HUD 三态预警）：
 * - normal：候选边界本身就安全，未移动；
 * - deferred：候选不安全，已自动推迟到更靠后的安全切点；
 * - bestEffort：扫描范围内无安全点，取净空最大点兜底。
 */
export type SwitchAdjustment = 'normal' | 'deferred' | 'bestEffort';

export interface DimensionDirectorOptions {
  /**
   * 该距离（在目标模式下）是否为安全切换点：候选边界不安全时沿虚拟边界向前扫描到安全点。
   * 缺省恒真 → 排期行为与旧版完全一致（不会触发扫描）。
   */
  readonly isSafeSwitchPoint?: (distance: number, mode: DimensionMode) => boolean;
  /**
   * 该距离（目标模式）到最近相关障碍的净空距离（m）。仅在扫描范围内找不到安全点时，
   * 用于 best-effort 选「净空最大」的边界。缺省返回 0（等值 → 取最靠后候选，兼容旧行为）。
   */
  readonly getSwitchClearance?: (distance: number, mode: DimensionMode) => number;
}

export class DimensionDirector {
  private readonly seed: number;
  private rng: Rng;
  private lastSwitchAt = 0;
  private nextAt: number;
  private nextMode: DimensionMode = '2d';
  /** 下一次切点的调整态（scheduleNext 时更新，供 HUD 预警读取） */
  private nextAdjustment: SwitchAdjustment = 'normal';
  private readonly isSafeSwitchPoint: (distance: number, mode: DimensionMode) => boolean;
  private readonly getSwitchClearance: (distance: number, mode: DimensionMode) => number;

  constructor(seed = 0x7e8, options: DimensionDirectorOptions = {}) {
    this.seed = seed;
    this.isSafeSwitchPoint = options.isSafeSwitchPoint ?? (() => true);
    this.getSwitchClearance = options.getSwitchClearance ?? (() => 0);
    this.rng = createRng(seed);
    this.nextAt = this.scheduleNext(0);
  }

  /** 下一次切换的玩家距离（m），已吸附到虚拟 chunk 边界 */
  get nextSwitchDistance(): number {
    return this.nextAt;
  }

  /** 下一次切换的目标模式 */
  get upcomingMode(): DimensionMode {
    return this.nextMode;
  }

  /** 下一次切点的调整态（normal / deferred / bestEffort），供 HUD 三态预警 */
  get upcomingAdjustment(): SwitchAdjustment {
    return this.nextAdjustment;
  }

  /**
   * 到达切换点时返回目标模式（同一个点只返回一次），否则返回 null。
   * 调用方在返回非 null 后开始维度过渡；本方法内部立刻排下一次。
   */
  consume(distance: number): DimensionMode | null {
    if (distance < this.nextAt) return null;

    const mode = this.nextMode;
    this.lastSwitchAt = this.nextAt;
    this.nextMode = mode === '2d' ? '3d' : '2d';
    this.nextAt = this.scheduleNext(this.lastSwitchAt);
    return mode;
  }

  /** 距离切换点还有多少秒（按当前速度估计）；速度非正时返回 Infinity */
  secondsUntilSwitch(distance: number, speed: number): number {
    if (!(speed > 0)) return Infinity;
    return Math.max(0, this.nextAt - distance) / speed;
  }

  /** 是否进入提前 1.5s 的「即将切换」预警窗口 */
  shouldWarn(distance: number, speed: number): boolean {
    return this.secondsUntilSwitch(distance, speed) <= CONFIG.dimension.warnLeadTime;
  }

  /** 重开本轮：回到 3D，并按同一颗种子重新排第一次切换 */
  reset(): void {
    this.rng = createRng(this.seed);
    this.lastSwitchAt = 0;
    this.nextMode = '2d';
    this.nextAt = this.scheduleNext(0);
  }

  /**
   * dev-only：起跑距离 warp 后，从 distance 重新排期——保持「当前 3D」，下一次切到 2D 取 distance 起的
   * 正常 60–90m 间隔（并照常做安全吸附/扫描）。这样浏览器验证从指定距离起跑时，切换窗口仍是完整的
   * 一整段间隔；而不会把 distance 之前、距离 0 起算的旧切点当作「追赶切换」立即触发，遗留过短窗口。
   * 发布构建 startDistance 恒为 0，不触发。
   */
  resetScheduleFrom(distance: number): void {
    this.rng = createRng(this.seed);
    this.lastSwitchAt = distance;
    this.nextMode = '2d';
    this.nextAt = this.scheduleNext(distance);
  }

  /**
   * 计划间隔 60–90m 随机整数，吸附到「上一个边界之上」的下一个 chunk 边界；
   * 安全优先：候选边界在目标模式下不安全时，沿虚拟边界步进扫描到首个安全点；
   * 扫描超过 maxSafetyScanDistance 仍无安全点，则在已扫描的边界里取「落地前方净空最大」者
   * （best-effort，避免无限推迟），并记录调整态供 HUD 预警。
   */
  private scheduleNext(fromDistance: number): number {
    const interval = randomInt(
      this.rng,
      CONFIG.dimension.minInterval,
      CONFIG.dimension.maxInterval,
    );
    const boundary = CONFIG.dimension.virtualBoundaryLength;
    const candidate = Math.ceil((fromDistance + interval) / boundary) * boundary;

    const step = CONFIG.dimension.switchSafetyScanStep;
    const maxScan = CONFIG.dimension.maxSafetyScanDistance;
    const mode = this.nextMode;

    const scanned: number[] = [];
    for (let offset = 0; offset <= maxScan; offset += step) {
      const point = candidate + offset;
      scanned.push(point);
      if (this.isSafeSwitchPoint(point, mode)) {
        this.nextAdjustment = offset === 0 ? 'normal' : 'deferred';
        return point;
      }
    }

    // 扫描范围内无安全点：best-effort 取净空最大（并列取最靠后，兼容旧「候选 + 上限」行为）
    let bestPoint = scanned[scanned.length - 1] ?? candidate;
    let bestClearance = -Infinity;
    for (const point of scanned) {
      const clearance = this.getSwitchClearance(point, mode);
      if (clearance >= bestClearance) {
        bestClearance = clearance;
        bestPoint = point;
      }
    }
    this.nextAdjustment = 'bestEffort';
    return bestPoint;
  }
}

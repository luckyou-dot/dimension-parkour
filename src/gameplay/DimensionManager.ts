import { CONFIG } from '../app/config';
import type { DimensionMode } from '../core/collision/layers';
import { easeInOutCubic, smoothStep } from '../core/easing';
import { clamp01, lerp } from '../core/math';

/** 换维阶段：stable = 稳定态，rotate = 转镜，entrance = 目标模式内登场 */
export type DimensionPhase = 'stable' | 'rotate' | 'entrance';

/** 切点闪光包络：切点前 0.10s 起亮、切点后 0.15s 收掉 */
const FLASH_LEAD = 0.1;
const FLASH_TAIL = 0.15;

/**
 * 维度管理：当前模式、两段式换维（转镜 + 登场）、过渡保护、2D 锁中道与 A/D 输入约束。
 *
 * - 不改速度：速度钟始终在 RunManager，切换期间速度连续；
 * - 过渡保护：期间不判定障碍（不是受击无敌，坠落仍然结算），
 *   时长 = max(0.5s, 转镜 + 登场 + 0.15s)；
 * - 切到 2D：A/D 立即失效，x 在 0.15s 内从切换瞬间的位置收束到 0 并锁定；
 * - 切到 3D：x 保持 0，过渡结束后才开放 A/D；
 * - rotate / entrance 进度供 CameraRig 与 App 驱动转镜、缓拍登场，切点由 cutReached 暴露。
 * - 2D→3D 的 rotateDuration 为 0 时直接进入 entrance（瞬时投影 / 机位切换由切点闪光遮盖）。
 */
export class DimensionManager {
  private target: DimensionMode = '3d';
  private rotateDuration: number = CONFIG.dimension.rotateDurationTo3d;
  private entranceDuration: number = CONFIG.dimension.entranceDurationTo3d;
  private protectionDuration: number = CONFIG.dimension.transitionInvincibleDuration;
  private elapsed: number = this.rotateDuration + this.entranceDuration;
  private protectionElapsed: number = this.protectionDuration;
  /** 本次切换的切点是否已经消费过（consumeCut 每次切换只返回一次 true） */
  private cutConsumed = true;
  private convergeFromX = 0;
  private convergeElapsed: number = CONFIG.dimension.convergeDuration;

  /** 当前阶段的总时长（转镜 + 登场） */
  private get transitionDuration(): number {
    return this.rotateDuration + this.entranceDuration;
  }

  /** 当前目标模式（切换一开始就切换，渲染由阶段状态表达） */
  get mode(): DimensionMode {
    return this.target;
  }

  get is2d(): boolean {
    return this.target === '2d';
  }

  get phase(): DimensionPhase {
    if (this.elapsed < this.rotateDuration) return 'rotate';
    if (this.elapsed < this.transitionDuration) return 'entrance';
    return 'stable';
  }

  get isTransitioning(): boolean {
    return this.elapsed < this.transitionDuration;
  }

  /** 转镜进度（0→1，rotate 内 SmoothStep；转镜结束或转镜时长为 0 时恒为 1） */
  get rotateProgress(): number {
    if (this.rotateDuration <= 0) return 1;
    return smoothStep(this.elapsed / this.rotateDuration);
  }

  /** 登场进度（0→1，转镜结束后 SmoothStep；稳定态恒为 1） */
  get entranceProgress(): number {
    return smoothStep((this.elapsed - this.rotateDuration) / this.entranceDuration);
  }

  /**
   * 登场线性时间比例（0→1，不缓动；稳定态恒为 1）。
   * 缓拍锚点按线性时间推进，镜头 / 跑道的缓入缓出速度曲线由 App 叠加在这条进度上。
   */
  get entranceTime(): number {
    return clamp01((this.elapsed - this.rotateDuration) / this.entranceDuration);
  }

  /** 切点已到达（本次切换中 elapsed >= 转镜时长）；稳定态为 false */
  get cutReached(): boolean {
    return this.isTransitioning && this.elapsed >= this.rotateDuration;
  }

  /**
   * 切点一次性事件：每次 beginSwitch 后，第一次 elapsed >= 转镜时长时返回 true，
   * 之后（包括同一次切换的后续帧）返回 false；reset 后也不会再触发。
   */
  consumeCut(): boolean {
    if (this.cutConsumed) return false;
    if (this.elapsed < this.rotateDuration) return false;
    this.cutConsumed = true;
    return true;
  }

  /**
   * 切点闪光强度（0..1，三角包络）：切点前 0.10s 从 0 升到 1，
   * 切点后 0.15s 从 1 降到 0，其余时间为 0。
   */
  get flash(): number {
    const t = this.elapsed - this.rotateDuration;
    if (t <= -FLASH_LEAD || t >= FLASH_TAIL) return 0;
    if (t < 0) return (t + FLASH_LEAD) / FLASH_LEAD;
    return 1 - t / FLASH_TAIL;
  }

  /** 过渡保护中：这段时间内不判定障碍 */
  get isProtected(): boolean {
    return this.protectionElapsed < this.protectionDuration;
  }

  get obstacleChecksEnabled(): boolean {
    return !this.isProtected;
  }

  /** 2D 下 A/D 无效；切回 3D 后等转镜 + 登场结束才重新开放 */
  get laneInputEnabled(): boolean {
    return this.target === '3d' && !this.isTransitioning;
  }

  /** 收束进度（0→1，已 ease-in-out） */
  get convergeProgress(): number {
    return easeInOutCubic(this.convergeElapsed / CONFIG.dimension.convergeDuration);
  }

  /** 开始一次维度切换；currentLaneX 是切换瞬间玩家所在的 x（2D 收束起点） */
  beginSwitch(to: DimensionMode, currentLaneX: number): void {
    if (to === this.target) return;

    this.target = to;
    this.rotateDuration =
      to === '2d' ? CONFIG.dimension.rotateDurationTo2d : CONFIG.dimension.rotateDurationTo3d;
    this.entranceDuration =
      to === '2d'
        ? CONFIG.dimension.entranceDurationTo2d
        : CONFIG.dimension.entranceDurationTo3d;
    this.protectionDuration = Math.max(
      CONFIG.dimension.transitionInvincibleDuration,
      this.rotateDuration +
        this.entranceDuration +
        CONFIG.dimension.transitionProtectionMargin,
    );
    this.elapsed = 0;
    this.protectionElapsed = 0;
    this.cutConsumed = false;
    if (to === '2d') {
      this.convergeFromX = currentLaneX;
      this.convergeElapsed = 0;
    }
  }

  update(dt: number): void {
    const step = Math.max(dt, 0);
    this.elapsed = Math.min(this.transitionDuration, this.elapsed + step);
    this.protectionElapsed = Math.min(this.protectionDuration, this.protectionElapsed + step);
    if (this.is2d) {
      this.convergeElapsed = Math.min(
        CONFIG.dimension.convergeDuration,
        this.convergeElapsed + step,
      );
    }
  }

  /**
   * 约束玩家的横向位置：
   * - 3D：原样返回（由 LaneSystem 控制）；
   * - 2D：从切换瞬间的 x 按 0.15s ease-in-out 收束到 0，之后一直锁 0。
   */
  constrainLaneX(x: number): number {
    if (!this.is2d) return x;
    return lerp(this.convergeFromX, 0, clamp01(this.convergeProgress));
  }

  reset(): void {
    this.target = '3d';
    this.rotateDuration = CONFIG.dimension.rotateDurationTo3d;
    this.entranceDuration = CONFIG.dimension.entranceDurationTo3d;
    this.protectionDuration = CONFIG.dimension.transitionInvincibleDuration;
    this.elapsed = this.transitionDuration;
    this.protectionElapsed = this.protectionDuration;
    this.cutConsumed = true;
    this.convergeFromX = 0;
    this.convergeElapsed = CONFIG.dimension.convergeDuration;
  }
}

import { CONFIG } from '../app/config';
import { easeInOutCubic } from '../core/easing';
import { lerp } from '../core/math';

export const LANE_COUNT = CONFIG.world.laneCenters.length;
/** 默认车道：中道 */
export const CENTER_LANE = Math.floor(LANE_COUNT / 2);

/** 车道序号 → 世界 x 坐标；越界时钳制到最边上的车道 */
export function laneCenterAt(index: number): number {
  const centers = CONFIG.world.laneCenters;
  const clamped = Math.min(Math.max(index, 0), centers.length - 1);
  return centers[clamped] ?? 0;
}

/**
 * 三车道：车道数组按**屏幕从左到右**排列（x = +2.5 / 0 / -2.5），宽 2.5m。
 * 相机朝 +Z 时屏幕右 = 世界 -X，因此屏幕左道的 x 是正数（详见 app/config.ts 注释）。
 * 变道只在相邻车道之间进行，0.16s ease-in-out 插值，越界请求被忽略。
 * 本类只管 x 位置与车道序号；与跳跃 / 滑铲的交互由 P3 的 PlayerController 处理。
 */
export class LaneSystem {
  private lane = CENTER_LANE;
  private currentX = laneCenterAt(CENTER_LANE);
  private fromX = this.currentX;
  private targetX = this.currentX;
  /** 已进行的变道时长；初始等于总时长，表示无进行中的变道 */
  private elapsed: number = CONFIG.lane.changeDuration;

  /** 当前车道序号：0 左 / 1 中 / 2 右 */
  get index(): number {
    return this.lane;
  }

  /** 当前世界 x（变道过程中是插值值） */
  get x(): number {
    return this.currentX;
  }

  get isChanging(): boolean {
    return this.elapsed < CONFIG.lane.changeDuration;
  }

  /** 变道插值起点 x（P8 自动驾驶 live 求解快照用） */
  get changeFromX(): number {
    return this.fromX;
  }

  /** 变道插值目标 x（P8 自动驾驶 live 求解快照用） */
  get changeToX(): number {
    return this.targetX;
  }

  /** 已进行的变道时长（无进行中的变道时 = changeDuration） */
  get changeElapsed(): number {
    return this.elapsed;
  }

  moveLeft(): boolean {
    return this.changeLane(this.lane - 1);
  }

  moveRight(): boolean {
    return this.changeLane(this.lane + 1);
  }

  update(dt: number): void {
    if (!this.isChanging) return;

    const duration = CONFIG.lane.changeDuration;
    this.elapsed = Math.min(this.elapsed + Math.max(dt, 0), duration);
    const t = easeInOutCubic(this.elapsed / duration);
    this.currentX = lerp(this.fromX, this.targetX, t);
  }

  reset(): void {
    this.snapToCenter();
  }

  /**
   * 立即回到中道（P4：切到 2D 时锁中道）。
   * 玩家看到的横向收束由 DimensionManager 按 0.15s 插值负责，本方法只把车道状态归位，
   * 保证切回 3D 后从 x = 0、中道序号继续。
   */
  snapToCenter(): void {
    this.lane = CENTER_LANE;
    this.currentX = laneCenterAt(CENTER_LANE);
    this.fromX = this.currentX;
    this.targetX = this.currentX;
    this.elapsed = CONFIG.lane.changeDuration;
  }

  /** 变道中再按方向键时，从当前位置重新插值到新目标，保证手感连续 */
  private changeLane(nextLane: number): boolean {
    if (nextLane < 0 || nextLane >= LANE_COUNT) return false;
    if (nextLane === this.lane && !this.isChanging) return false;

    this.lane = nextLane;
    this.fromX = this.currentX;
    this.targetX = laneCenterAt(nextLane);
    this.elapsed = 0;
    return true;
  }
}

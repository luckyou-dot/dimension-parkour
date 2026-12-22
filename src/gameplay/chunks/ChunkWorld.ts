import { CONFIG } from '../../app/config';
import {
  COLLISION_MATRIX,
  isLayerActiveInDimension,
  type CollisionLayerName,
  type DimensionMode,
} from '../../core/collision/layers';
import type { Aabb } from '../../core/collision/shapes';
import type { CollisionWorld } from '../PlayerController';
import type { ChunkRuntime } from './ChunkRuntime';
import { PLATFORM_FEET_TOLERANCE } from './obstacles/HighPlatform';
import { projectBox2d } from './obstacleGeometry';
import type { CollisionSink, CollisionSource, PlayerProbe } from './obstacles/ObstacleTypes';

/**
 * 当前激活 chunk 的碰撞世界：地面（断崖 / 崩塌平台）与障碍盒。
 * 坐标是路径相对坐标（x 为相对中心线的车道偏移）。
 *
 * - 每个逻辑步由 App 先调用 `update(dt, probe)`：推进世界时间与动态障碍（周期激光 / 摆锤 /
 *   移动块 / 崩塌平台），随后重建合并列表；
 * - 当前模式（`setMode`）决定 2D 投影与相位层激活：2D 下所有车道障碍统一投影到中央车道，
 *   相位墙只在自己的维度里是实体；
 * - chunk 集合变化时由 ChunkSpawner 调用 `sync` 标记重建，查询时再合并，避免逐帧分配。
 */
export class ChunkWorld implements CollisionWorld, CollisionSink {
  private chunks: readonly ChunkRuntime[] = [];
  private readonly sources: CollisionSource[] = [];
  private mode: DimensionMode = '3d';
  private elapsed = 0;
  private dirty = true;
  private readonly solidsList: Aabb[] = [];
  private readonly hazardsList: Aabb[] = [];
  private readonly lethalList: Aabb[] = [];
  private readonly projectileList: Aabb[] = [];
  private readonly triggersList: Aabb[] = [];
  /** 高台顶面支撑盒（maxY = 可站立高度；2D 投影后居中道） */
  private readonly platformTopsList: Aabb[] = [];

  sync(chunks: readonly ChunkRuntime[]): void {
    this.chunks = chunks;
    this.dirty = true;
  }

  /** 追加一个与 chunk 无关的碰撞源（飞行物生成器）：每步重建时一并收集，2D 投影规则相同 */
  attach(source: CollisionSource): void {
    this.sources.push(source);
    this.dirty = true;
  }

  /** 世界时间归零（重开时调用）；无头模拟可以从指定时刻开始 */
  reset(time = 0): void {
    this.elapsed = time;
    this.dirty = true;
  }

  /** 当前维度：决定 2D 投影与相位层激活 */
  setMode(mode: DimensionMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.dirty = true;
  }

  /** 世界时间（s）：周期障碍的相位由它决定 */
  get time(): number {
    return this.elapsed;
  }

  /** 推进动态障碍；probe 是玩家在这一步开始时的状态（崩塌平台据此判断是否被踩） */
  update(dt: number, probe: PlayerProbe): void {
    this.elapsed += Math.max(dt, 0);
    for (const chunk of this.chunks) {
      for (const obstacle of chunk.obstacles) obstacle.step(dt, this.elapsed, probe);
    }
    this.dirty = true;
  }

  push(layer: CollisionLayerName, box: Aabb, obstacleId: number): void {
    if (!isLayerActiveInDimension(layer, this.mode)) return;
    const rule = COLLISION_MATRIX[layer];
    const placed = this.place(box, obstacleId);
    if (rule.blocking) this.solidsList.push(placed);
    if (rule.hazard) this.hazardsList.push(placed);
    if (rule.trigger) this.triggersList.push(placed);
  }

  pushLethal(box: Aabb, obstacleId: number): void {
    this.lethalList.push(this.place(box, obstacleId));
  }

  pushProjectileLethal(box: Aabb, obstacleId: number): void {
    this.projectileList.push(this.place(box, obstacleId));
  }

  pushPlatformTop(box: Aabb, obstacleId: number): void {
    this.platformTopsList.push(this.place(box, obstacleId));
  }

  get solids(): readonly Aabb[] {
    this.rebuild();
    return this.solidsList;
  }

  get hazards(): readonly Aabb[] {
    this.rebuild();
    return this.hazardsList;
  }

  get lethalHazards(): readonly Aabb[] {
    this.rebuild();
    return this.lethalList;
  }

  /** 飞行物致命盒（碰到即失败死亡，与固定障碍的 lethalHazards 分开以区分结算原因） */
  get projectileHazards(): readonly Aabb[] {
    this.rebuild();
    return this.projectileList;
  }

  get triggers(): readonly Aabb[] {
    this.rebuild();
    return this.triggersList;
  }

  /**
   * 脚下支撑面高度：基础地面（断崖 / 崩塌平台缺口为 null）与高台顶面中，
   * 取不高于 `feetY + PLATFORM_FEET_TOLERANCE` 的最高一层。
   * 不传 `feetY` 时只返回基础地面（兼容旧调用：阴影 / 粒子等只用地面）。
   */
  groundHeightAt(x: number, z: number, feetY?: number): number | null {
    let base: number | null = CONFIG.world.groundY;
    for (const chunk of this.chunks) {
      if (z < chunk.startZ || z > chunk.endZ) continue;
      for (const obstacle of chunk.obstacles) {
        if (z >= obstacle.start && z <= obstacle.end && obstacle.isGroundMissing(z)) {
          base = null;
          break;
        }
      }
      break;
    }
    if (feetY === undefined) return base;
    this.rebuild();
    let support = base;
    for (const box of this.platformTopsList) {
      if (x < box.minX || x > box.maxX || z < box.minZ || z > box.maxZ) continue;
      if (box.maxY > feetY + PLATFORM_FEET_TOLERANCE) continue;
      if (support === null || box.maxY > support) support = box.maxY;
    }
    return support;
  }

  private place(box: Aabb, obstacleId: number): Aabb {
    const projected = this.mode === '2d' ? projectBox2d(box) : box;
    return projected.obstacleId === obstacleId ? projected : { ...projected, obstacleId };
  }

  private rebuild(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.solidsList.length = 0;
    this.hazardsList.length = 0;
    this.lethalList.length = 0;
    this.projectileList.length = 0;
    this.triggersList.length = 0;
    this.platformTopsList.length = 0;
    for (const chunk of this.chunks) {
      for (const obstacle of chunk.obstacles) obstacle.collect(this, this.mode);
    }
    for (const source of this.sources) source.collect(this, this.mode);
  }
}

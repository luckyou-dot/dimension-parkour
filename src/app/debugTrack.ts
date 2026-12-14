import { CONFIG } from './config';
import {
  COLLISION_MATRIX,
  isLayerActiveInDimension,
  type CollisionLayerName,
  type DimensionMode,
} from '../core/collision/layers';
import type { Aabb } from '../core/collision/shapes';
import type { ObstacleKind } from '../gameplay/chunks/ChunkTypes';
import { projectBox2d } from '../gameplay/chunks/obstacleGeometry';
import { createObstacleRuntime } from '../gameplay/chunks/obstacles/ObstacleRegistry';
import type { CollisionSink, ObstacleRuntime } from '../gameplay/chunks/obstacles/ObstacleTypes';
import type { CollisionWorld } from '../gameplay/PlayerController';

export type DebugObstacleKind = ObstacleKind;

export interface DebugObstacle {
  readonly kind: DebugObstacleKind;
  /** 车道序号；null 表示横跨整条赛道 */
  readonly lane: number | null;
  /** 障碍中心 z（m） */
  readonly z: number;
  /** 沿 z 的厚度；gap 时表示断崖长度（m） */
  readonly depth: number;
}

const DEPTH = CONFIG.obstacle.depth;

/**
 * 临时调试轨道（P3）：固定列表，仅供验证跳跃 / 滑铲 / 变道 / 受击 / 坠落。
 * 只在 `?track=debug` 下启用；正式内容一律走 chunk JSON。**P6 完成后删除。**
 */
export const DEBUG_OBSTACLES: readonly DebugObstacle[] = [
  { kind: 'low_bar', lane: null, z: 25, depth: DEPTH.low_bar },
  { kind: 'guardrail', lane: 1, z: 35, depth: DEPTH.guardrail },
  { kind: 'pillar', lane: 1, z: 45, depth: DEPTH.pillar },
  { kind: 'iron_frame', lane: 0, z: 55, depth: DEPTH.iron_frame },
  { kind: 'gap', lane: null, z: 65, depth: DEPTH.gap },
  { kind: 'iron_frame', lane: 2, z: 75, depth: DEPTH.iron_frame },
  { kind: 'pillar', lane: 0, z: 85, depth: DEPTH.pillar },
  { kind: 'guardrail', lane: 1, z: 95, depth: DEPTH.guardrail },
  { kind: 'pillar', lane: 2, z: 105, depth: DEPTH.pillar },
  { kind: 'iron_frame', lane: 0, z: 115, depth: DEPTH.iron_frame },
  { kind: 'low_bar', lane: null, z: 125, depth: 4 },
  { kind: 'guardrail', lane: 2, z: 135, depth: DEPTH.guardrail },
  { kind: 'gap', lane: null, z: 145, depth: 3.5 },
  { kind: 'iron_frame', lane: 1, z: 155, depth: DEPTH.iron_frame },
  { kind: 'pillar', lane: 1, z: 165, depth: DEPTH.pillar },
  { kind: 'guardrail', lane: 0, z: 175, depth: DEPTH.guardrail },
  { kind: 'pillar', lane: 0, z: 185, depth: DEPTH.pillar },
  { kind: 'pillar', lane: 2, z: 185, depth: DEPTH.pillar },
  { kind: 'iron_frame', lane: 2, z: 195, depth: DEPTH.iron_frame },
  { kind: 'low_bar', lane: null, z: 205, depth: DEPTH.low_bar },
  { kind: 'guardrail', lane: 1, z: 215, depth: DEPTH.guardrail },
  { kind: 'gap', lane: null, z: 225, depth: 2.5 },
];

/**
 * 调试轨道的碰撞世界：平地 + 全宽断崖 + 低梁 / 立柱 / 轻障碍。
 * 障碍实例与 chunk 内容共用 `obstacles/ObstacleRegistry`（同一套尺寸与层语义），只是来源不同。
 */
export class DebugTrack implements CollisionWorld, CollisionSink {
  public readonly visuals = DEBUG_OBSTACLES;
  public readonly obstacles: readonly ObstacleRuntime[];
  private mode: DimensionMode = '3d';
  private dirty = true;
  private readonly solidsList: Aabb[] = [];
  private readonly hazardsList: Aabb[] = [];
  private readonly lethalList: Aabb[] = [];
  private readonly triggersList: Aabb[] = [];

  constructor() {
    this.obstacles = DEBUG_OBSTACLES.map((obstacle, i) =>
      createObstacleRuntime(
        { type: obstacle.kind, lane: obstacle.lane, z: obstacle.z, depth: obstacle.depth },
        i,
        obstacle.z,
      ),
    );
  }

  /** 2D 维度：把 A/B/C 三车道的横向障碍投影到中央道，碰撞与显示共用同一套投影 */
  setProjected2d(value: boolean): void {
    this.mode = value ? '2d' : '3d';
    this.dirty = true;
  }

  push(layer: CollisionLayerName, box: Aabb, obstacleId: number): void {
    if (!isLayerActiveInDimension(layer, this.mode)) return;
    const rule = COLLISION_MATRIX[layer];
    const placed = { ...(this.mode === '2d' ? projectBox2d(box) : box), obstacleId };
    if (rule.blocking) this.solidsList.push(placed);
    if (rule.hazard) this.hazardsList.push(placed);
    if (rule.trigger) this.triggersList.push(placed);
  }

  pushLethal(box: Aabb, obstacleId: number): void {
    this.lethalList.push({ ...(this.mode === '2d' ? projectBox2d(box) : box), obstacleId });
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

  get triggers(): readonly Aabb[] {
    this.rebuild();
    return this.triggersList;
  }

  groundHeightAt(_x: number, z: number): number | null {
    for (const obstacle of this.obstacles) {
      if (z >= obstacle.start && z <= obstacle.end && obstacle.isGroundMissing(z)) return null;
    }
    return CONFIG.world.groundY;
  }

  private rebuild(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.solidsList.length = 0;
    this.hazardsList.length = 0;
    this.lethalList.length = 0;
    this.triggersList.length = 0;
    for (const obstacle of this.obstacles) obstacle.collect(this, this.mode);
  }
}

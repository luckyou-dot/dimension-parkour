import { CONFIG } from './config';
import type { CollisionLayerBox } from '../core/collision/layers';
import type { Aabb } from '../core/collision/shapes';
import {
  buildObstacleCollision,
  projectBox2d,
  splitByLayer,
  withLayer,
} from '../gameplay/chunks/obstacleGeometry';
import type { ObstacleKind } from '../gameplay/chunks/ChunkTypes';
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
 * 只在 `?track=debug` 下启用；正式内容一律走 chunk JSON。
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
 * 碰撞盒与 chunk 障碍共用 `obstacleGeometry`（同一套尺寸与层语义），只是来源不同。
 */
export class DebugTrack implements CollisionWorld {
  public readonly visuals = DEBUG_OBSTACLES;
  private readonly solids3d: readonly Aabb[];
  private readonly hazards3d: readonly Aabb[];
  private readonly lethal3d: readonly Aabb[];
  /** 2D：A/B/C 三车道的横向障碍都投影到中央 2D 道，x 归中、宽度取车道宽 */
  private readonly solids2d: readonly Aabb[];
  private readonly hazards2d: readonly Aabb[];
  private readonly lethal2d: readonly Aabb[];
  private readonly gaps: Array<{ readonly start: number; readonly end: number }> = [];
  private projected2d = false;

  constructor() {
    const boxes: CollisionLayerBox[] = [];
    const lethal: Aabb[] = [];
    for (const obstacle of DEBUG_OBSTACLES) {
      if (obstacle.kind === 'gap') {
        this.gaps.push({
          start: obstacle.z - obstacle.depth / 2,
          end: obstacle.z + obstacle.depth / 2,
        });
        continue;
      }
      const collision = buildObstacleCollision(
        { type: obstacle.kind, lane: obstacle.lane, z: obstacle.z, depth: obstacle.depth },
        obstacle.z,
      );
      boxes.push(...collision.boxes);
      lethal.push(...collision.lethal);
    }

    const layer3d = splitByLayer(boxes);
    this.solids3d = layer3d.solids;
    this.hazards3d = layer3d.hazards;
    this.lethal3d = lethal;

    const projected = boxes.map((box) => projectBox2d(box));
    const layer2d = splitByLayer(projected);
    this.solids2d = layer2d.solids;
    this.hazards2d = layer2d.hazards;
    this.lethal2d = lethal.map((box) => projectBox2d(withLayer(box, 'world')));
  }

  /** 2D 维度：把 A/B/C 三车道的横向障碍投影到中央道，碰撞与显示共用同一套投影 */
  setProjected2d(value: boolean): void {
    this.projected2d = value;
  }

  get solids(): readonly Aabb[] {
    return this.projected2d ? this.solids2d : this.solids3d;
  }

  get hazards(): readonly Aabb[] {
    return this.projected2d ? this.hazards2d : this.hazards3d;
  }

  get lethalHazards(): readonly Aabb[] {
    return this.projected2d ? this.lethal2d : this.lethal3d;
  }

  groundHeightAt(_x: number, z: number): number | null {
    for (const gap of this.gaps) {
      if (z >= gap.start && z <= gap.end) return null;
    }
    return CONFIG.world.groundY;
  }
}

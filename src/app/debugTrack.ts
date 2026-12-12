import { CONFIG } from './config';
import {
  COLLISION_MATRIX,
  type CollisionLayerBox,
  type CollisionLayerName,
} from '../core/collision/layers';
import { createAabb, type Aabb } from '../core/collision/shapes';
import { laneCenterAt } from '../gameplay/LaneSystem';
import type { CollisionWorld } from '../gameplay/PlayerController';

export type DebugObstacleKind = 'low_bar' | 'pillar' | 'iron_frame' | 'guardrail' | 'gap';

export interface DebugObstacle {
  readonly kind: DebugObstacleKind;
  /** 车道序号；null 表示横跨整条赛道 */
  readonly lane: number | null;
  /** 障碍中心 z（m） */
  readonly z: number;
  /** 沿 z 的厚度；gap 时表示断崖长度（m） */
  readonly depth: number;
}

/** 低梁与立柱的尺寸（与 P6 的 low_bar / pillar 占位一致；P6 删除本文件） */
export const DEBUG_GEOMETRY = {
  lowBarBottom: 1.0,
  lowBarHeight: 0.35,
  lowBarDepth: 0.8,
  pillarWidth: 1.2,
  pillarHeight: 1.4,
  /** 细铁架：窄而高，碰到即 Stumble，不阻挡 */
  ironFrameWidth: 0.18,
  ironFrameHeight: 1.7,
  ironFrameDepth: 0.18,
  /** 车道护栏杆：低横杆，碰到即 Stumble；可跳过 */
  guardrailWidth: 1.9,
  guardrailHeight: 0.16,
  guardrailBottom: 0.55,
  guardrailDepth: 0.14,
} as const;

/**
 * 临时调试轨道（P3）：固定列表，仅供验证跳跃 / 滑铲 / 变道 / 受击 / 坠落。
 * 正式内容一律走 chunk JSON（P5 管线、P6 障碍），本文件在 P6 完成后删除。
 */
export const DEBUG_OBSTACLES: readonly DebugObstacle[] = [
  { kind: 'low_bar', lane: null, z: 25, depth: DEBUG_GEOMETRY.lowBarDepth },
  { kind: 'guardrail', lane: 1, z: 35, depth: DEBUG_GEOMETRY.guardrailDepth },
  { kind: 'pillar', lane: 1, z: 45, depth: 1 },
  { kind: 'iron_frame', lane: 0, z: 55, depth: DEBUG_GEOMETRY.ironFrameDepth },
  { kind: 'gap', lane: null, z: 65, depth: 3 },
  { kind: 'iron_frame', lane: 2, z: 75, depth: DEBUG_GEOMETRY.ironFrameDepth },
  { kind: 'pillar', lane: 0, z: 85, depth: 1 },
  { kind: 'guardrail', lane: 1, z: 95, depth: DEBUG_GEOMETRY.guardrailDepth },
  { kind: 'pillar', lane: 2, z: 105, depth: 1 },
  { kind: 'iron_frame', lane: 0, z: 115, depth: DEBUG_GEOMETRY.ironFrameDepth },
  { kind: 'low_bar', lane: null, z: 125, depth: 4 },
  { kind: 'guardrail', lane: 2, z: 135, depth: DEBUG_GEOMETRY.guardrailDepth },
  { kind: 'gap', lane: null, z: 145, depth: 3.5 },
  { kind: 'iron_frame', lane: 1, z: 155, depth: DEBUG_GEOMETRY.ironFrameDepth },
  { kind: 'pillar', lane: 1, z: 165, depth: 1 },
  { kind: 'guardrail', lane: 0, z: 175, depth: DEBUG_GEOMETRY.guardrailDepth },
  { kind: 'pillar', lane: 0, z: 185, depth: 1 },
  { kind: 'pillar', lane: 2, z: 185, depth: 1 },
  { kind: 'iron_frame', lane: 2, z: 195, depth: DEBUG_GEOMETRY.ironFrameDepth },
  { kind: 'low_bar', lane: null, z: 205, depth: DEBUG_GEOMETRY.lowBarDepth },
  { kind: 'guardrail', lane: 1, z: 215, depth: DEBUG_GEOMETRY.guardrailDepth },
  { kind: 'gap', lane: null, z: 225, depth: 2.5 },
];

/**
 * 调试轨道的碰撞世界：平地 + 全宽断崖 + 低梁 / 立柱 / 轻障碍。
 * - 三车道低梁：world（实体 + 头顶）+ **lethal**（站立 / 跳跃撞上直接失败），只能滑铲通过；
 * - 立柱：world（实体阻挡）+ hazard（接触即失败，结算「被甩出画面」），接触前变道或跳过可避开；
 * - 细铁架 / 护栏杆：hazard（接触 Stumble 减速），不阻挡前进，变道或跳过可避开；
 * - 断崖：没有地面，直接坠落。
 * 碰撞盒先带层标记，再按 COLLISION_MATRIX 拆成 solids / hazards；lethal 单独作为致命障碍列表。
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

      const aabb = createObstacleAabb(obstacle);
      if (obstacle.kind === 'low_bar') {
        // 致命横梁：实体 + 头顶阻挡，命中直接失败
        boxes.push(withLayer(aabb, 'world'));
        lethal.push(aabb);
      } else if (obstacle.kind === 'pillar') {
        // 立柱：实体（停在接触面）+ hazard，接触即失败（被甩出画面）
        boxes.push(withLayer(aabb, 'world'), withLayer(aabb, 'hazard'));
      } else {
        // 细铁架 / 护栏杆：轻障碍，只触发 Stumble，不阻挡前进
        boxes.push(withLayer(aabb, 'hazard'));
      }
    }
    this.solids3d = boxes.filter((box) => COLLISION_MATRIX[box.layer].blocking);
    this.hazards3d = boxes.filter((box) => COLLISION_MATRIX[box.layer].hazard);
    this.lethal3d = lethal;

    const projected = boxes.map((box) => projectBox2d(box));
    this.solids2d = projected.filter((box) => COLLISION_MATRIX[box.layer].blocking);
    this.hazards2d = projected.filter((box) => COLLISION_MATRIX[box.layer].hazard);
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

/** 2D 投影：全宽障碍保持原样；车道障碍把 x 收到中央车道宽 */
function projectBox2d(box: CollisionLayerBox): CollisionLayerBox {
  const width = box.maxX - box.minX;
  if (width >= CONFIG.world.trackWidth - 0.01) return box;
  const half = CONFIG.world.laneWidth / 2;
  return { ...box, minX: -half, maxX: half };
}

function withLayer(aabb: Aabb, layer: CollisionLayerName): CollisionLayerBox {
  return { ...aabb, layer };
}

function createObstacleAabb(obstacle: DebugObstacle): Aabb {
  if (obstacle.kind === 'low_bar') {
    return createAabb(
      0,
      obstacle.z,
      CONFIG.world.trackWidth,
      DEBUG_GEOMETRY.lowBarHeight,
      obstacle.depth,
      DEBUG_GEOMETRY.lowBarBottom,
    );
  }

  const centerX = obstacle.lane === null ? 0 : laneCenterAt(obstacle.lane);
  if (obstacle.kind === 'guardrail') {
    return createAabb(
      centerX,
      obstacle.z,
      DEBUG_GEOMETRY.guardrailWidth,
      DEBUG_GEOMETRY.guardrailHeight,
      obstacle.depth,
      DEBUG_GEOMETRY.guardrailBottom,
    );
  }
  if (obstacle.kind === 'iron_frame') {
    return createAabb(
      centerX,
      obstacle.z,
      DEBUG_GEOMETRY.ironFrameWidth,
      DEBUG_GEOMETRY.ironFrameHeight,
      obstacle.depth,
      CONFIG.world.groundY,
    );
  }

  return createAabb(
    centerX,
    obstacle.z,
    DEBUG_GEOMETRY.pillarWidth,
    DEBUG_GEOMETRY.pillarHeight,
    obstacle.depth,
    CONFIG.world.groundY,
  );
}

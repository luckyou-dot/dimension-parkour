import type { CollisionLayerName, DimensionMode } from '../../../core/collision/layers';
import type { Aabb } from '../../../core/collision/shapes';
import type { ChunkDimension, ChunkObstacleDef, ObstacleKind } from '../ChunkTypes';

/** 玩家探针：动态障碍（崩塌平台）需要知道玩家是否踩在自己上面 */
export interface PlayerProbe {
  /** 相对中心线的车道偏移 */
  readonly x: number;
  readonly z: number;
  readonly grounded: boolean;
  readonly bottomY: number;
}

/**
 * 碰撞盒收集器：ChunkWorld（运行时）与 ChunkSolver（无头求解）各自实现。
 * 障碍只管「当前有哪些盒、属于哪一层」，2D 投影与相位层激活由收集器按当前模式处理。
 */
export interface CollisionSink {
  /** 追加一个带层的碰撞盒 */
  push(layer: CollisionLayerName, box: Aabb, obstacleId: number): void;
  /** 追加致命盒（撞上直接失败） */
  pushLethal(box: Aabb, obstacleId: number): void;
  /**
   * 追加飞行物致命盒（碰到即失败死亡，结算原因「被导弹击中」）。
   * 缺省时调用方退回 pushLethal；ChunkWorld 单独收集到 projectileHazards。
   */
  pushProjectileLethal?(box: Aabb, obstacleId: number): void;
  /**
   * 追加高台顶面支撑盒（仅高台障碍使用）：`box` 的 maxY 即可站立高度、XZ 投影为可站立区域。
   * 收集器按当前维度做 2D 投影后保存，供地面查询按脚底高度取多层支撑面。
   */
  pushPlatformTop?(box: Aabb, obstacleId: number): void;
}

/** 与 chunk 无关的碰撞源（飞行物）：ChunkWorld 每步重建时与 chunk 障碍一并收集 */
export interface CollisionSource {
  collect(sink: CollisionSink, mode: DimensionMode): void;
}

/** 障碍的运行时实例：静态障碍只算一次，动态障碍每逻辑步推进 */
export interface ObstacleRuntime {
  /** 稳定标识（同一障碍只触发一次按它判断） */
  readonly id: number;
  /** 原始定义（已校验）：表现层与求解器据此取类型专属参数 */
  readonly def: ChunkObstacleDef;
  readonly kind: ObstacleKind;
  readonly lane: number | null;
  /** 世界 z（中心） */
  readonly z: number;
  /** 沿 z 的厚度；gap / crumble 为长度，saw 为锯片直径 */
  readonly depth: number;
  /** 沿 z 的占位区间 [start, end]（世界 z；摆锤锯含摆动幅度） */
  readonly start: number;
  readonly end: number;
  /** 推进内部状态：周期量按 time 计算，崩塌平台按探针触发 */
  step(dt: number, time: number, probe: PlayerProbe): void;
  /** 把当前碰撞盒写入收集器 */
  collect(sink: CollisionSink, mode: DimensionMode): void;
  /** z 处是否没有地面：gap 恒无，crumble 塌陷后无，其余类型不影响地面 */
  isGroundMissing(z: number): boolean;
}

/** 通过障碍所需的动作：决定同一路线上连续障碍之间需要的净距；`none` = 不需要动作（如高台可从下方跑过） */
export type PassAction = 'jump' | 'slide' | 'pad' | 'none';

/** 类型专属字段名（chunk JSON 里除 type / lane / z / depth 之外的键） */
export type ObstacleParamKey =
  | 'variant'
  | 'phase'
  | 'period'
  | 'onRatio'
  | 'phaseOffset'
  | 'pivotHeight'
  | 'armLength'
  | 'amplitudeDeg'
  | 'bladeRadius'
  | 'laneTo';

/** 已通过通用校验（type / lane / z / depth）的障碍基础字段 */
export interface ObstacleBase {
  readonly type: ObstacleKind;
  readonly lane: number | null;
  readonly z: number;
  readonly depth?: number;
}

export interface ObstacleValidationContext {
  /** 字段路径，如 `obstacles[2]` */
  readonly field: string;
  readonly dimension: ChunkDimension;
  readonly errors: string[];
}

/** 一类障碍的完整定义：字段校验 + 判定体 + 行为 + 路线属性 */
export interface ObstacleDefinition {
  readonly type: ObstacleKind;
  /** lane 约束：null = 必须全宽；required = 必须指定车道；optional = 可全宽可占道 */
  readonly laneMode: 'null' | 'required' | 'optional';
  /** 该类型允许出现的类型专属字段 */
  readonly params: readonly ObstacleParamKey[];
  /** 解析并校验类型专属字段；失败返回 null（错误已写入 context.errors） */
  parseParams(
    entry: Record<string, unknown>,
    base: ObstacleBase,
    context: ObstacleValidationContext,
  ): ChunkObstacleDef | null;
  /** 沿 z 的占位半长（m，相对障碍中心；摆锤锯含摆动幅度） */
  halfSpan(def: ChunkObstacleDef): number;
  /** 通过它所需的动作 */
  passAction(def: ChunkObstacleDef): PassAction;
  /** 路线检查中它占用的车道；null 表示全宽 */
  lanes(def: ChunkObstacleDef): readonly (number | null)[];
  /** 创建运行时实例；z 为世界 z */
  create(def: ChunkObstacleDef, id: number, z: number): ObstacleRuntime;
}

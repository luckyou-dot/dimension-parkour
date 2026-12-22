import type { ChunkObstacleDef, ObstacleKind } from '../ChunkTypes';
import { Crumble } from './Crumble';
import { Gap } from './Gap';
import { Guardrail } from './Guardrail';
import { HighPlatform } from './HighPlatform';
import { IronFrame } from './IronFrame';
import { JumpPad } from './JumpPad';
import { LaserGate } from './LaserGate';
import { LowBar } from './LowBar';
import { MovingBlock } from './MovingBlock';
import { PhaseWall } from './PhaseWall';
import { Pillar } from './Pillar';
import { Saw } from './Saw';
import { Spike } from './Spike';
import type { ObstacleDefinition, ObstacleRuntime, PassAction } from './ObstacleTypes';

/** 类型 → 实现：字段校验、判定体、行为与路线属性都在各自的类型文件里 */
export const OBSTACLE_REGISTRY: Readonly<Record<ObstacleKind, ObstacleDefinition>> = {
  low_bar: LowBar,
  pillar: Pillar,
  iron_frame: IronFrame,
  guardrail: Guardrail,
  gap: Gap,
  spike: Spike,
  laser_gate: LaserGate,
  saw: Saw,
  crumble: Crumble,
  phase_wall: PhaseWall,
  jump_pad: JumpPad,
  moving_block: MovingBlock,
  high_platform: HighPlatform,
};

/** 创建运行时实例；z 为世界 z（障碍中心） */
export function createObstacleRuntime(
  def: ChunkObstacleDef,
  id: number,
  z: number,
): ObstacleRuntime {
  return OBSTACLE_REGISTRY[def.type].create(def, id, z);
}

/** 沿 z 的占位半长（m）：厚度的一半，摆锤锯另加摆动幅度 */
export function obstacleHalfSpan(def: ChunkObstacleDef): number {
  return OBSTACLE_REGISTRY[def.type].halfSpan(def);
}

/** 通过它所需的动作 */
export function obstaclePassAction(def: ChunkObstacleDef): PassAction {
  return OBSTACLE_REGISTRY[def.type].passAction(def);
}

/** 路线检查中它占用的车道；null 表示全宽 */
export function obstacleLanes(def: ChunkObstacleDef): readonly (number | null)[] {
  return OBSTACLE_REGISTRY[def.type].lanes(def);
}

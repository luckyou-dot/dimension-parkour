/** 8 个玩家状态：前 5 个是互斥的运动状态，后 3 个是可叠加 / 终态。 */
export const PLAYER_STATE_ORDER = [
  'Run',
  'Jump',
  'DoubleJump',
  'Fall',
  'Slide',
  'LaneChange',
  'Stumble',
  'Dead',
] as const;

export type PlayerStateName = (typeof PLAYER_STATE_ORDER)[number];
export type PlayerMovementState = 'Run' | 'Jump' | 'DoubleJump' | 'Fall' | 'Slide';

const MOVEMENT_STATES: ReadonlySet<PlayerStateName> = new Set<PlayerStateName>([
  'Run',
  'Jump',
  'DoubleJump',
  'Fall',
  'Slide',
]);

/**
 * 玩家状态集合。
 * Run / Jump / DoubleJump / Fall / Slide 互斥；LaneChange / Stumble 可与运动状态叠加
 *（例如 Slide+LaneChange、Jump+Stumble）；Dead 是终态，覆盖其他所有状态。
 * 时间类数据（土狼、跳跃缓冲、受击闪红）由 PlayerController 持有，本类只负责状态标签。
 */
export class PlayerState {
  private readonly active = new Set<PlayerStateName>(['Run']);

  /** 按固定顺序拼接的活动状态，例如 "Jump+LaneChange"；用于 F1 调试面板与单测 */
  get label(): string {
    return PLAYER_STATE_ORDER.filter((name) => this.active.has(name)).join('+');
  }

  get names(): readonly PlayerStateName[] {
    return PLAYER_STATE_ORDER.filter((name) => this.active.has(name));
  }

  has(name: PlayerStateName): boolean {
    return this.active.has(name);
  }

  setMovement(state: PlayerMovementState): void {
    if (this.active.has('Dead')) return;
    for (const name of MOVEMENT_STATES) {
      this.active.delete(name);
    }
    this.active.add(state);
  }

  setLaneChanging(active: boolean): void {
    if (this.active.has('Dead')) return;
    this.toggle('LaneChange', active);
  }

  setStumbling(active: boolean): void {
    if (this.active.has('Dead')) return;
    this.toggle('Stumble', active);
  }

  setDead(): void {
    this.active.clear();
    this.active.add('Dead');
  }

  reset(): void {
    this.active.clear();
    this.active.add('Run');
  }

  private toggle(name: PlayerStateName, active: boolean): void {
    if (active) {
      this.active.add(name);
    } else {
      this.active.delete(name);
    }
  }
}

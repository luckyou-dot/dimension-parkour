import { CONFIG } from '../app/config';
import {
  capsuleIntersectsAabb,
  capsuleSweepIntersectsAabb,
  circleIntersectsRectXZ,
  type Aabb,
  type CapsuleBounds,
} from '../core/collision/shapes';
import { clamp, lerp } from '../core/math';
import type { PlayerProbe } from './chunks/obstacles/ObstacleTypes';
import { jumpPadLaunchSpeed } from './jumpMetrics';
import { PlayerState } from './PlayerState';
import type { RunManager } from './RunManager';

/** 浮点比较容差（米） */
const EPSILON = 1e-6;
/** 受击闪红时长（s，仅表现） */
const HURT_FLASH_DURATION = 0.25;
/**
 * 同一障碍「已进入」判定容差（m）。
 * 被实体挡住时胶囊会精确贴在障碍前表面，上一帧胶囊在该切线处必须算作已重叠，
 * 否则同一个立柱会在接触面上逐帧重复触发，错误地判成连续受击。
 * 容差只用于「上一帧已命中的同一个障碍」，不扩大到新障碍，避免提前吞掉下一次进入。
 */
const HAZARD_ENTRY_TOLERANCE = 0.02;
/** 走出高台边缘 / 地面塌陷的高度差容差（m）：支撑面比脚底低超过该值即进入下落 */
const STEP_DOWN_TOLERANCE = 0.05;

/** 将 AABB 向四周扩张 amount（米），仅用于同一障碍的进入/离开判定 */
function expandAabb(box: Aabb, amount: number): Aabb {
  return {
    minX: box.minX - amount,
    maxX: box.maxX + amount,
    minY: box.minY - amount,
    maxY: box.maxY + amount,
    minZ: box.minZ - amount,
    maxZ: box.maxZ + amount,
  };
}

/** 是否同一个障碍：盒对象相同，或带同一个稳定标识（动态障碍每步生成新盒） */
function sameObstacle(a: Aabb, b: Aabb): boolean {
  return a === b || (a.obstacleId !== undefined && a.obstacleId === b.obstacleId);
}

/**
 * 玩法层可见的碰撞世界。
 * P3 由临时调试轨道实现；P5 起由 chunk 生成器提供。
 */
export interface CollisionWorld {
  /**
   * 脚下支撑面高度（m）；没有地面返回 null（断崖 / 空洞）。
   * 传入 `feetY` 时包含不高于脚底（+容差）的高台顶面（多层支撑面）；不传则只算基础地面。
   */
  groundHeightAt(x: number, z: number, feetY?: number): number | null;
  /** world 层实体（地面以外）：既是头顶阻挡 / 天花板，也是前进阻挡 */
  readonly solids: readonly Aabb[];
  /** hazard 层实体，命中触发 Stumble */
  readonly hazards: readonly Aabb[];
  /** 致命障碍（如三车道低梁）：命中直接失败 */
  readonly lethalHazards: readonly Aabb[];
  /** 飞行物致命盒（导弹）：碰到即失败死亡，结算原因「被导弹击中」；缺省视为无飞行物 */
  readonly projectileHazards?: readonly Aabb[];
  /** trigger 层实体：踩到弹跳板 */
  readonly triggers: readonly Aabb[];
  /**
   * 推进动态障碍（周期激光 / 摆锤 / 移动块 / 崩塌平台）。
   * 由 App 在每步玩家更新之前调用；没有动态障碍的世界可以不实现。
   */
  update?(dt: number, probe: PlayerProbe): void;
}

export interface PlayerUpdateContext {
  /** 当前车道 x（由 LaneSystem 提供，变道插值已在其内部完成） */
  readonly laneX: number;
  /** 是否正在变道（只用于 PlayerState 标签，不限制跳跃 / 滑铲） */
  readonly laneChanging: boolean;
  readonly world: CollisionWorld;
  /**
   * 维度过渡保护：false 时跳过 hazard / lethal 判定（不是受击无敌，坠落仍会结算）。
   * 缺省视为 true，保持 P3 的调用方与单测不变。
   */
  readonly obstacleChecksEnabled?: boolean;
  /**
   * 缓拍登场的脚本前进速度（m/s）：缺省用速度钟。
   * 登场期间世界 / 镜头降到 30%，角色按此脚本速度跑，结束时精确回到稳定构图。
   */
  readonly forwardSpeedOverride?: number;
}

/** 状态变化回调；App 用它向 EventBus 广播，后续阶段接音效 / 表现 */
export interface PlayerControllerCallbacks {
  onJump?: (kind: 'first' | 'double' | 'pad') => void;
  onLand?: () => void;
  onStumble?: () => void;
  /** 护盾挡下致命一击并破碎（第二十四批，仅表现 / 事件） */
  onShieldBreak?: () => void;
  onDeath?: (reason: PlayerDeathReason) => void;
}

export type PlayerDeathReason =
  | 'fall'
  | 'leftBehind'
  | 'hitObstacle'
  | 'hitProjectile'
  | 'secondHit';

/**
 * 玩家运动学控制器（P3）。
 * - 位置：x 由 LaneSystem 提供，y 由重力 / 跳跃决定，z 由本类推进；相机额外前移由 cameraLead 表示；
 * - 自写重力与竖直积分（y += v·dt − ½g·dt²，固定步长下与连续解一致）；
 * - 实体：world 层实体让玩家 z 停在接触面（不再前进），本身不产生镜头位移；
 * - 跳跃：首跳 11.5、二段跳 9.8、土狼 0.12s、缓冲 0.15s、最大下落 35 m/s；
 * - 滑铲：一次性动作，0.6s 后自动站起（头顶有实体时保持到通过），按住 S 不会持续；
 * - 受击：扫掠检测 hazard；同一个轻障碍只在进入时触发一次 Stumble；
 *   速度未恢复时再次进入另一个轻障碍，直接判「连续受击」失败；无无敌窗口；
 * - 失败：坠落 y < -1.5m；撞上致命横梁（撞上障碍）、立柱（被甩出画面）或被导弹碰到（被导弹击中）
 *   立即失败；这几种失败后镜头都按 Stumble 的减速曲线继续前移，直到 lead 走满 death.maxLead
 *   （角色与障碍都落在镜头下方）并停留 resultsDelay 后进入结算；由 App 在 resultsReady 后显示。
 */
export class PlayerController {
  public readonly state = new PlayerState();

  /** 玩家实际前进 z（m）；停在实体接触面后不再前进 */
  private playerZ = 0;
  /** 相机额外前移量（m）：失败慢镜头期间增长，把角色甩出画面 */
  private cameraLead = 0;
  /** 脚底高度（m） */
  private bottomY = 0;
  private verticalVelocity = 0;
  private grounded = true;
  /** 已使用的跳跃次数：0 地面 / 1 首跳 / 2 二段跳 */
  private jumpsUsed = 0;
  /** 最近一次起跳是否是空中跳（用于 PlayerState 标签） */
  private lastJumpWasDouble = false;
  private coyoteRemaining = 0;
  private jumpBufferRemaining = 0;
  /** 本次按下 S 是否已经用掉（松开后重新允许） */
  private slideArmed = true;
  private sliding = false;
  private slideElapsed = 0;
  private heightValue: number = CONFIG.player.standHeight;
  /** 受击闪红剩余时间（s），仅表现；不是无敌 */
  private hurtFlashRemaining = 0;
  /** 是否有护盾：护盾不随时间失效，只在挡下致命障碍 / 导弹时破碎 */
  private shieldActive = false;
  /** 护盾破碎后的短暂无敌 / 穿透时间（s） */
  private invulnerableRemainingTime = 0;
  private deathElapsed = 0;
  private dead = false;
  private deathReason: PlayerDeathReason | null = null;
  /** 失败镜头：飞行时间（s），用于复刻 Stumble 的减速曲线 */
  private deathCameraElapsed = 0;
  /** 失败镜头走满 maxLead 后的停留时间（s），走完 + 停留才显示结算 */
  private deathCameraHoldElapsed = 0;
  /** 当前距离的目标速度（m/s），失败镜头的减速曲线以它为恢复目标 */
  private deathCameraTargetSpeed = 0;
  /** 当前是否被 world 实体挡住前进 */
  private blocked = false;
  /** 最近一次实际使用的前进速度（m/s）：常规为速度钟，缓拍登场为脚本速度 */
  private advanceSpeed: number;
  /** 上一逻辑步的位置 / 高度：hazard 扫掠与「同一障碍只触发一次」判定 */
  private lastX = 0;
  private lastZ = 0;
  private lastBottomY = 0;
  private lastHeight: number = CONFIG.player.standHeight;
  /** 上一次命中的轻障碍；用于「同一障碍只触发一次」的精确接触/离开判定 */
  private lastHazard: Aabb | null = null;
  /** 上一步的 hazard 盒快照：判断「上一步就已经在这个障碍里」时必须用它，而不是盒的当前位置 */
  private previousHazards: readonly Aabb[] = [];

  constructor(
    private readonly run: RunManager,
    private readonly callbacks: PlayerControllerCallbacks = {},
  ) {
    this.advanceSpeed = run.speed;
  }

  /** 玩家实际前进距离（m）；结算与 HUD 用它 */
  get z(): number {
    return this.playerZ;
  }

  /** 相机额外前移量（m）；只在失败慢镜头期间增长 */
  get lead(): number {
    return this.cameraLead;
  }

  /** 当前前进速度（m/s）：撞上实体或失败时为 0；缓拍登场返回脚本速度 */
  get forwardSpeed(): number {
    if (this.dead || this.blocked) return 0;
    return this.advanceSpeed;
  }

  get blockedBySolid(): boolean {
    return this.blocked;
  }

  get y(): number {
    return this.bottomY;
  }

  get verticalSpeed(): number {
    return this.verticalVelocity;
  }

  get height(): number {
    return this.heightValue;
  }

  get isGrounded(): boolean {
    return this.grounded;
  }

  get isSliding(): boolean {
    return this.sliding;
  }

  /** 受击闪红剩余时间（s）；只用于表现，不是无敌 */
  get hurtFlash(): number {
    return this.hurtFlashRemaining;
  }

  /** 已使用跳跃次数（0 地面 / 1 首跳 / 2 二段跳；P8 自动驾驶 live 求解快照用） */
  get jumpsUsedCount(): number {
    return this.jumpsUsed;
  }

  /** 本次滑铲已进行时长（s；未滑铲为 0；P8 自动驾驶 live 求解快照用） */
  get slideElapsedTime(): number {
    return this.slideElapsed;
  }

  /** 土狼时间剩余（s；P8 自动驾驶 live 求解快照用） */
  get coyoteRemainingTime(): number {
    return this.coyoteRemaining;
  }

  /** 护盾状态（HUD  / PlayerView 显示用）：有护盾时为 Infinity，无护盾为 0 */
  get shieldRemaining(): number {
    return this.shieldActive ? Number.POSITIVE_INFINITY : 0;
  }

  /** 护盾破碎后的无敌 / 穿透剩余时间（s）；仅表现与判定用 */
  get invulnerableRemaining(): number {
    return this.invulnerableRemainingTime;
  }

  get hasShield(): boolean {
    return this.shieldActive;
  }

  /** 拾取护盾：护盾一直持续到挡下致命障碍 / 导弹（重复拾取只是保持有护盾） */
  grantShield(): void {
    if (this.dead) return;
    this.shieldActive = true;
  }

  get isDead(): boolean {
    return this.dead;
  }

  get deadReason(): PlayerDeathReason | null {
    return this.deathReason;
  }

  /** 失败后经过的时间（s）；App 用它判断何时显示临时结算 */
  get deadElapsed(): number {
    return this.deathElapsed;
  }

  /**
   * 是否已经可以显示结算：
   * - 撞上横梁 / 立柱这类镜头失败：镜头把角色甩出画面（lead 走满）并停留 resultsDelay；
   * - 坠落 / 连续受击：失败后经过 resultsDelay。
   */
  get resultsReady(): boolean {
    if (!this.dead) return false;
    if (
      this.deathReason === 'hitObstacle' ||
      this.deathReason === 'leftBehind' ||
      this.deathReason === 'hitProjectile'
    ) {
      return (
        this.cameraLead >= CONFIG.death.maxLead &&
        this.deathCameraHoldElapsed >= CONFIG.death.resultsDelay
      );
    }
    return this.deathElapsed >= CONFIG.death.resultsDelay;
  }

  requestJump(): void {
    if (this.dead) return;
    this.jumpBufferRemaining = CONFIG.jump.jumpBuffer;
  }

  /** S 按下：一次滑铲；按住不会重复触发，松开后 releaseSlide 重新允许 */
  requestSlide(): void {
    if (this.dead || !this.slideArmed || this.sliding || !this.grounded) return;
    this.sliding = true;
    this.slideElapsed = 0;
    this.slideArmed = false;
  }

  /** S 松开：重新允许下一次滑铲；当前滑铲仍按 duration 自动结束 */
  releaseSlide(): void {
    this.slideArmed = true;
  }

  update(dt: number, context: PlayerUpdateContext): void {
    const step = Math.max(dt, 0);
    this.tickTimers(step);
    this.state.setLaneChanging(context.laneChanging);
    this.state.setStumbling(this.run.isStumbling);

    if (this.dead) {
      this.deathElapsed += step;
      if (this.deathReason === 'fall') {
        this.fallWhileDead(step);
      } else if (
        this.deathReason === 'hitObstacle' ||
        this.deathReason === 'leftBehind' ||
        this.deathReason === 'hitProjectile'
      ) {
        this.advanceDeathCamera(step);
      }
      this.lastX = context.laneX;
      this.lastZ = this.playerZ;
      this.lastBottomY = this.bottomY;
      this.lastHeight = this.heightValue;
      return;
    }

    const groundY = context.world.groundHeightAt(context.laneX, this.playerZ, this.bottomY);

    // 走出地面 / 高台边缘（或地面塌陷）：进入下落，并保留土狼时间
    if (this.grounded && (groundY === null || groundY < this.bottomY - STEP_DOWN_TOLERANCE)) {
      this.grounded = false;
      this.verticalVelocity = 0;
      this.coyoteRemaining = CONFIG.jump.coyoteTime;
      this.jumpsUsed = Math.max(this.jumpsUsed, 1);
      this.lastJumpWasDouble = false;
    }

    this.updateSlide(step, context, groundY);
    this.tryJump(context);

    if (this.grounded) {
      this.bottomY = groundY ?? this.bottomY;
      this.verticalVelocity = 0;
    } else {
      this.moveVertically(step, context);
    }

    this.heightValue = this.sliding ? CONFIG.player.slideHeight : CONFIG.player.standHeight;
    this.advanceForward(step, context);
    // 快照本步的 hazard 盒（下一帧判断「上一步是否已经在这个障碍里」要用当时的位置）；
    // 过渡保护期间也照常快照：保护结束时已经重叠的障碍不补判
    const hazards = context.world.hazards;
    const previousHazards = this.previousHazards;
    this.previousHazards = [...hazards];
    if (context.obstacleChecksEnabled !== false) {
      this.checkTriggers(context);
      this.checkHazards(context, hazards, previousHazards);
    }
    this.checkDeath();
    this.updateMovementState();

    this.lastX = context.laneX;
    this.lastZ = this.playerZ;
    this.lastBottomY = this.bottomY;
    this.lastHeight = this.heightValue;
  }

  reset(): void {
    this.playerZ = 0;
    this.cameraLead = 0;
    this.bottomY = 0;
    this.verticalVelocity = 0;
    this.grounded = true;
    this.jumpsUsed = 0;
    this.lastJumpWasDouble = false;
    this.coyoteRemaining = 0;
    this.jumpBufferRemaining = 0;
    this.slideArmed = true;
    this.sliding = false;
    this.slideElapsed = 0;
    this.heightValue = CONFIG.player.standHeight;
    this.hurtFlashRemaining = 0;
    this.shieldActive = false;
    this.invulnerableRemainingTime = 0;
    this.deathElapsed = 0;
    this.dead = false;
    this.deathReason = null;
    this.deathCameraElapsed = 0;
    this.deathCameraHoldElapsed = 0;
    this.deathCameraTargetSpeed = 0;
    this.blocked = false;
    this.advanceSpeed = this.run.speed;
    this.lastX = 0;
    this.lastZ = 0;
    this.lastBottomY = 0;
    this.lastHeight = CONFIG.player.standHeight;
    this.lastHazard = null;
    this.previousHazards = [];
    this.state.reset();
  }

  /**
   * 调试 / 验证用：把玩家放到指定距离（与 RunManager.warp 同步）。
   * 只在 dev 的 ?startDistance 入口调用；发布构建不会走到。
   */
  warp(z: number): void {
    this.playerZ = Math.max(0, z);
    this.lastZ = this.playerZ;
  }

  private tickTimers(step: number): void {
    this.hurtFlashRemaining = Math.max(0, this.hurtFlashRemaining - step);
    this.invulnerableRemainingTime = Math.max(0, this.invulnerableRemainingTime - step);
    this.coyoteRemaining = Math.max(0, this.coyoteRemaining - step);
    this.jumpBufferRemaining = Math.max(0, this.jumpBufferRemaining - step);
  }

  private updateSlide(step: number, context: PlayerUpdateContext, groundY: number | null): void {
    if (!this.grounded || groundY === null) {
      this.sliding = false;
      this.slideElapsed = 0;
      this.heightValue = CONFIG.player.standHeight;
      return;
    }

    if (!this.sliding) return;

    this.slideElapsed += step;

    // 到时间自动站起；头顶有实体时保持低姿态，直到完全通过
    if (
      this.slideElapsed >= CONFIG.slide.duration &&
      !this.isHeadBlocked(context.laneX, this.playerZ, context.world)
    ) {
      this.sliding = false;
      this.slideElapsed = 0;
    }

    this.heightValue = this.sliding ? CONFIG.player.slideHeight : CONFIG.player.standHeight;
  }

  private tryJump(context: PlayerUpdateContext): void {
    if (this.jumpBufferRemaining <= 0) return;

    if (this.grounded || this.coyoteRemaining > 0) {
      // 滑铲中头顶有实体时不能站起起跳；保留缓冲，离开障碍后自动起跳
      if (this.sliding && this.isHeadBlocked(context.laneX, this.playerZ, context.world)) {
        return;
      }
      this.grounded = false;
      this.sliding = false;
      this.slideElapsed = 0;
      this.heightValue = CONFIG.player.standHeight;
      this.verticalVelocity = CONFIG.jump.firstJumpSpeed;
      this.jumpsUsed = 1;
      this.lastJumpWasDouble = false;
      this.coyoteRemaining = 0;
      this.jumpBufferRemaining = 0;
      this.callbacks.onJump?.('first');
      return;
    }

    if (this.jumpsUsed < 2) {
      this.verticalVelocity = CONFIG.jump.doubleJumpSpeed;
      this.jumpsUsed = 2;
      this.lastJumpWasDouble = true;
      this.sliding = false;
      this.slideElapsed = 0;
      this.heightValue = CONFIG.player.standHeight;
      this.jumpBufferRemaining = 0;
      this.callbacks.onJump?.('double');
    }
  }

  private moveVertically(step: number, context: PlayerUpdateContext): void {
    const gravity = CONFIG.jump.gravity;
    const previousBottom = this.bottomY;
    const rising = this.verticalVelocity > 0;

    // 精确积分：固定步长下等价于连续抛物线，避免半帧高度误差
    let nextBottom = previousBottom + this.verticalVelocity * step - 0.5 * gravity * step * step;
    this.verticalVelocity = Math.max(
      this.verticalVelocity - gravity * step,
      -CONFIG.jump.maxFallSpeed,
    );

    if (rising) {
      const ceilingY = this.findCeilingY(
        context.laneX,
        this.playerZ,
        previousBottom + this.heightValue,
        nextBottom + this.heightValue,
        context.world,
      );
      if (ceilingY !== null) {
        nextBottom = Math.max(previousBottom, ceilingY - this.heightValue);
        this.verticalVelocity = 0;
      }
    } else {
      // 用下落前脚底高度查询支撑面：只落在脚底以下（含当前所在高台顶面）的那一层
      const groundY = context.world.groundHeightAt(context.laneX, this.playerZ, previousBottom);
      if (groundY !== null && nextBottom <= groundY && previousBottom >= groundY - EPSILON) {
        nextBottom = groundY;
        this.verticalVelocity = 0;
        this.grounded = true;
        this.jumpsUsed = 0;
        this.lastJumpWasDouble = false;
        this.coyoteRemaining = 0;
        this.callbacks.onLand?.();
      }
    }

    this.bottomY = nextBottom;
  }

  /**
   * 前进：world 层实体是实体墙。
   * - 当前胶囊已经重叠（贴住 / 变道挤进）→ 停在原地；
   * - 本步会穿过实体墙的前表面 → 夹到接触面；
   * - 否则正常推进。
   * 停在接触面只负责让角色不再前进；是否失败由同一步的 hazard / lethal 判定，
   * 撞上横梁或立柱都会立即进入失败慢镜头。
   */
  private advanceForward(step: number, context: PlayerUpdateContext): void {
    const speed = context.forwardSpeedOverride ?? this.run.speed;
    this.advanceSpeed = speed;
    const desiredZ = this.playerZ + speed * step;
    // 护盾破碎后的短暂无敌：穿透实体障碍，避免刚挡下致命一击却被卡在原地
    if (this.invulnerableRemainingTime > 0) {
      this.playerZ = desiredZ;
      this.blocked = false;
      return;
    }

    const currentCapsule = this.capsuleAt(context.laneX, this.playerZ);
    if (this.overlapsSolids(currentCapsule, context.world)) {
      this.blocked = true;
      return;
    }

    const contactZ = this.findForwardContact(context.laneX, this.playerZ, desiredZ, context.world);
    if (contactZ !== null) {
      this.playerZ = Math.max(this.playerZ, contactZ);
      this.blocked = true;
      return;
    }

    this.playerZ = desiredZ;
    this.blocked = false;
  }

  private findForwardContact(
    laneX: number,
    fromZ: number,
    toZ: number,
    world: CollisionWorld,
  ): number | null {
    const radius = CONFIG.player.radius;
    const top = this.bottomY + this.heightValue;
    let contact: number | null = null;

    for (const box of world.solids) {
      if (this.bottomY >= box.maxY || top <= box.minY) continue;
      const closestX = clamp(laneX, box.minX, box.maxX);
      if (Math.abs(laneX - closestX) > radius) continue;

      // 实体墙的前表面（朝向来路的一侧）；不额外留缝，让 hazard 能在接触瞬间触发
      const faceZ = box.minZ - radius;
      if (fromZ <= faceZ && toZ > faceZ) {
        contact = contact === null ? faceZ : Math.min(contact, faceZ);
      }
    }

    return contact;
  }

  private overlapsSolids(capsule: CapsuleBounds, world: CollisionWorld): boolean {
    return world.solids.some((box) => capsuleIntersectsAabb(capsule, box));
  }

  /** 上升扫掠：返回本步内会撞到的最高天花板下沿；没有则 null */
  private findCeilingY(
    x: number,
    z: number,
    currentTop: number,
    nextTop: number,
    world: CollisionWorld,
  ): number | null {
    const radius = CONFIG.player.radius;
    let ceiling: number | null = null;
    for (const box of world.solids) {
      if (!circleIntersectsRectXZ(x, z, radius, box)) continue;
      if (box.minY < currentTop - EPSILON) continue;
      if (box.minY > nextTop + EPSILON) continue;
      ceiling = ceiling === null ? box.minY : Math.min(ceiling, box.minY);
    }
    return ceiling;
  }

  /** 弹跳板：站在 trigger 盒上就按固定高度弹起（之后仍可二段跳） */
  private checkTriggers(context: PlayerUpdateContext): void {
    if (!this.grounded) return;
    const capsule = this.capsuleAt(context.laneX, this.playerZ);
    for (const box of context.world.triggers) {
      if (!capsuleIntersectsAabb(capsule, box)) continue;
      this.grounded = false;
      this.sliding = false;
      this.slideElapsed = 0;
      this.heightValue = CONFIG.player.standHeight;
      this.verticalVelocity = jumpPadLaunchSpeed();
      this.jumpsUsed = 1;
      this.lastJumpWasDouble = false;
      this.coyoteRemaining = 0;
      this.jumpBufferRemaining = 0;
      this.callbacks.onJump?.('pad');
      return;
    }
  }

  private checkHazards(
    context: PlayerUpdateContext,
    hazards: readonly Aabb[],
    previousHazards: readonly Aabb[],
  ): void {
    const capsule = this.capsuleAt(context.laneX, this.playerZ);
    const previousCapsule: CapsuleBounds = {
      x: this.lastX,
      z: this.lastZ,
      radius: CONFIG.player.radius,
      bottomY: this.lastBottomY,
      topY: this.lastBottomY + this.lastHeight,
    };

    // 护盾破碎后的短暂无敌：穿透实体并跳过一切障碍伤害（坠落仍由 checkDeath 结算）
    if (this.invulnerableRemainingTime > 0) {
      this.lastHazard = null;
      return;
    }
    const shielded = this.shieldActive;

    // 飞行物（导弹）碰到即失败死亡：与普通轻障碍的 Stumble / 连续受击无关，任何接触都直接结算
    for (const box of context.world.projectileHazards ?? []) {
      if (
        capsuleSweepIntersectsAabb(
          capsule,
          this.lastX,
          this.lastZ,
          context.laneX,
          this.playerZ,
          box,
        )
      ) {
        if (shielded) {
          this.breakShield();
          return;
        }
        this.die('hitProjectile');
        return;
      }
    }

    // 致命障碍优先：三车道低梁等命中直接失败
    for (const box of context.world.lethalHazards) {
      if (
        capsuleSweepIntersectsAabb(
          capsule,
          this.lastX,
          this.lastZ,
          context.laneX,
          this.playerZ,
          box,
        )
      ) {
        if (shielded) {
          this.breakShield();
          return;
        }
        this.die('hitObstacle');
        return;
      }
    }

    let stillInside = false;
    for (const box of hazards) {
      const hit = this.lastHazard;
      if (hit !== null && sameObstacle(box, hit)) {
        // 上一次命中的同一个障碍：只要上一帧或当前帧的胶囊还贴着它（命中时的盒或它当前的盒，
        // 各加一个小容差），就算仍在同一次接触里。动态障碍（摆锤锯 / 移动块 / 周期激光）每步的盒
        // 位置不同，所以两个位置的盒都要查；容差只用于同一个障碍，不扩大到新障碍。
        const atHit = expandAabb(hit, HAZARD_ENTRY_TOLERANCE);
        const now = expandAabb(box, HAZARD_ENTRY_TOLERANCE);
        if (
          capsuleIntersectsAabb(previousCapsule, atHit) ||
          capsuleIntersectsAabb(capsule, atHit) ||
          capsuleIntersectsAabb(previousCapsule, now) ||
          capsuleIntersectsAabb(capsule, now)
        ) {
          stillInside = true;
          continue;
        }
      } else if (
        // 上一步就已经在这个障碍里 → 这是离开过程，不再触发。
        // 必须拿「上一步的胶囊 × 上一步该障碍的盒」判断：动态障碍这一步的盒已经移走或移来，
        // 用它当前的位置会把「刚被扫到」误判成「早就在里面」而漏掉首次命中。
        previousHazards.some(
          (previous) =>
            sameObstacle(previous, box) && capsuleIntersectsAabb(previousCapsule, previous),
        )
      ) {
        continue;
      }

      if (
        capsuleSweepIntersectsAabb(
          capsule,
          this.lastX,
          this.lastZ,
          context.laneX,
          this.playerZ,
          box,
        )
      ) {
        // 立柱 / 相位墙 / 移动块：同一步里既被实体挡住、又接触 hazard → 撞上即失败，
        // 镜头照常继续前进把角色甩出画面（结算为「被甩出画面」）；
        // 有护盾时改为消耗护盾并进入短暂穿透，不结算失败
        if (this.blocked) {
          if (shielded) {
            this.breakShield();
            return;
          }
          this.die('leftBehind');
          return;
        }

        // 护盾期间轻障碍不触发受击减速（保留护盾，用以抵挡致命一击）
        if (shielded) continue;

        // 速度仍在恢复期时再次命中轻障碍：不再重复减速，直接判连续受击失败
        if (this.run.isStumbling) {
          this.die('secondHit');
          return;
        }

        this.run.applyStumble();
        this.hurtFlashRemaining = HURT_FLASH_DURATION;
        this.state.setStumbling(true);
        this.lastHazard = box;
        this.callbacks.onStumble?.();
        return;
      }
    }

    // 已离开上一个障碍：解除 latch，之后再次进入才算新的一次命中
    if (this.lastHazard !== null && !stillInside) {
      this.lastHazard = null;
    }
  }

  /** 护盾挡下致命一击：消耗护盾，进入短暂无敌穿透，并通知表现层播放破碎效果 */
  private breakShield(): void {
    this.shieldActive = false;
    this.invulnerableRemainingTime = CONFIG.powerUps.shieldBreakInvincible;
    this.lastHazard = null;
    this.callbacks.onShieldBreak?.();
  }

  private checkDeath(): void {
    if (this.dead) return;
    if (this.bottomY < -CONFIG.death.fallDepth) {
      this.die('fall');
    }
  }

  private die(reason: PlayerDeathReason): void {
    if (this.dead) return;
    this.dead = true;
    this.deathReason = reason;
    this.deathElapsed = 0;
    this.deathCameraElapsed = 0;
    this.deathCameraHoldElapsed = 0;
    // 失败镜头的减速曲线与 Stumble 一致：从低速保持 0.4s，再 2.0s 恢复到当前距离的目标速度
    // （用目标速度而不是 run.speed：受击途中撞上障碍时，镜头也要按完整曲线恢复）
    this.deathCameraTargetSpeed = this.run.targetSpeed;
    this.heightValue = CONFIG.player.standHeight;
    this.state.setDead();
    this.run.markDead();
    this.callbacks.onDeath?.(reason);
  }

  /**
   * dev-only（?god=1 冒烟场景 p5）：直接结束本轮以触发一次结算，让旧冒烟能验证「失败 → R 重开」的循环。
   * 发布构建中未被任何代码调用。
   */
  debugFailForSmoke(): void {
    if (import.meta.env.DEV) this.die('fall');
  }

  private updateMovementState(): void {
    if (this.dead) {
      this.state.setDead();
      return;
    }
    if (this.sliding) {
      this.state.setMovement('Slide');
      return;
    }
    if (this.grounded) {
      this.state.setMovement('Run');
      return;
    }
    if (this.verticalVelocity > 0) {
      this.state.setMovement(this.lastJumpWasDouble ? 'DoubleJump' : 'Jump');
      return;
    }
    this.state.setMovement('Fall');
  }

  /** 站立姿态是否会被 world 层实体挡住（用于滑铲站起与滑铲起跳） */
  private isHeadBlocked(x: number, z: number, world: CollisionWorld): boolean {
    const capsule: CapsuleBounds = {
      x,
      z,
      radius: CONFIG.player.radius,
      bottomY: this.bottomY,
      topY: this.bottomY + CONFIG.player.standHeight,
    };
    return world.solids.some((box) => capsuleIntersectsAabb(capsule, box));
  }

  private capsuleAt(x: number, z: number): CapsuleBounds {
    return {
      x,
      z,
      radius: CONFIG.player.radius,
      bottomY: this.bottomY,
      topY: this.bottomY + this.heightValue,
    };
  }

  private fallWhileDead(step: number): void {
    const gravity = CONFIG.jump.gravity;
    this.bottomY += this.verticalVelocity * step - 0.5 * gravity * step * step;
    this.verticalVelocity = Math.max(
      this.verticalVelocity - gravity * step,
      -CONFIG.jump.maxFallSpeed,
    );
  }

  /**
   * 撞上横梁 / 立柱后的镜头前移：角色已经失败、停在障碍前，镜头继续前进。
   * 前移速度复刻 Stumble 的减速曲线（先降到 35% 保持 0.4s，再 2.0s 恢复到当前距离的目标速度），
   * 视觉上就是撞上障碍后的慢镜头；lead 走满 death.maxLead 后镜头停下并开始计时停留，
   * 停留满 resultsDelay 才允许进入结算（此时角色与障碍都已离开画面）。
   */
  private advanceDeathCamera(step: number): void {
    if (this.cameraLead >= CONFIG.death.maxLead) {
      this.cameraLead = CONFIG.death.maxLead;
      this.deathCameraHoldElapsed += step;
      return;
    }

    this.deathCameraElapsed += step;
    const target = this.deathCameraTargetSpeed;
    const low = Math.max(target * CONFIG.stumble.speedFactor, CONFIG.stumble.minSpeed);
    const hold = CONFIG.stumble.holdDuration;
    const recover = CONFIG.stumble.recoverDuration;

    let speed = target;
    if (this.deathCameraElapsed <= hold) {
      speed = low;
    } else if (this.deathCameraElapsed < hold + recover) {
      speed = lerp(low, target, (this.deathCameraElapsed - hold) / recover);
    }

    this.cameraLead = Math.min(CONFIG.death.maxLead, this.cameraLead + speed * step);
  }
}

import * as THREE from 'three';
import { clamp01 } from '../core/math';

/** 镜头震动 / 色差脉冲上限与衰减速率（纯表现；不影响任何玩法判定） */
export const EFFECTS_TUNING = {
  /** 镜头最大位移（m）与最大滚转（rad，绕视线轴） */
  maxOffsetX: 0.11,
  maxOffsetY: 0.08,
  maxRoll: 0.018,
  /** trauma 每秒衰减量（0..1 归一化） */
  traumaDecay: 3.4,
  /** 色差脉冲每秒衰减量（0..1 归一化） */
  chromaticDecay: 5.2,
} as const;

export interface EffectsOptions {
  /** 设置页「屏幕震动」：关闭后受击不再抖动镜头 */
  readonly screenShake: boolean;
  /** 设置页「减少动态效果」：关闭镜头晃动 / 色差脉冲 / 动态模糊 / 风线脉冲 */
  readonly reduceMotion: boolean;
}

/**
 * 受击表现（P8，纯表现层）：
 * - 镜头震动： trauma² 曲线位移 + 滚转，确定性三角函数噪声（无随机、无逐帧分配），按指数衰减；
 * - 色差脉冲：受击 / 护盾破碎瞬间短暂触发，Renderer 合成时在画面边缘做红蓝分离；
 * - 同时受「屏幕震动」与「减少动态效果」开关约束。
 * CameraRig 每帧先写回理想机位 / 朝向，随后 `applyTo(camera)` 在当前帧渲染前叠加偏移。
 */
export class Effects {
  private screenShake = true;
  private reduceMotion = false;
  private trauma = 0;
  private chromatic = 0;
  private elapsed = 0;
  private offsetX = 0;
  private offsetY = 0;
  private roll = 0;
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly offset = new THREE.Vector3();

  constructor(options: EffectsOptions = { screenShake: true, reduceMotion: false }) {
    this.setOptions(options);
  }

  /** 更新设置（实时生效）：关闭屏幕震动或开启减少动态效果时立刻清空震动 */
  setOptions(options: Partial<EffectsOptions>): void {
    if (options.screenShake !== undefined) this.screenShake = options.screenShake;
    if (options.reduceMotion !== undefined) this.reduceMotion = options.reduceMotion;
    if (!this.screenShake || this.reduceMotion) {
      this.trauma = 0;
      this.offsetX = 0;
      this.offsetY = 0;
      this.roll = 0;
    }
    if (this.reduceMotion) this.chromatic = 0;
  }

  /** 叠加震动（0..1；受击 0.4–0.5、死亡 / 护盾破碎 0.6–0.75） */
  addShake(amount: number): void {
    if (!this.screenShake || this.reduceMotion) return;
    this.trauma = clamp01(this.trauma + Math.max(0, amount));
  }

  /** 触发色差脉冲（0..1）；减少动态效果下忽略 */
  pulseChromatic(amount: number): void {
    if (this.reduceMotion) {
      this.chromatic = 0;
      return;
    }
    this.chromatic = clamp01(this.chromatic + Math.max(0, amount));
  }

  /** 每帧推进衰减并计算当前帧偏移（确定性，与帧率无关的指数衰减） */
  update(dt: number): void {
    const step = Math.max(0, dt);
    this.elapsed += step;
    this.trauma = Math.max(0, this.trauma - EFFECTS_TUNING.traumaDecay * step);
    this.chromatic = Math.max(0, this.chromatic - EFFECTS_TUNING.chromaticDecay * step);

    const shakeLevel = this.activeShake;
    if (shakeLevel <= 0.0001) {
      this.offsetX = 0;
      this.offsetY = 0;
      this.roll = 0;
      return;
    }
    const s = shakeLevel * shakeLevel;
    const t = this.elapsed;
    const nx = Math.sin(t * 47.3) * 0.6 + Math.sin(t * 31.1 + 1.7) * 0.4;
    const ny = Math.sin(t * 41.7 + 0.6) * 0.6 + Math.sin(t * 29.3 + 2.3) * 0.4;
    const nr = Math.sin(t * 37.9 + 1.1) * 0.65 + Math.sin(t * 53.7 + 0.4) * 0.35;
    this.offsetX = nx * EFFECTS_TUNING.maxOffsetX * s;
    this.offsetY = ny * EFFECTS_TUNING.maxOffsetY * s;
    this.roll = nr * EFFECTS_TUNING.maxRoll * s;
  }

  /**
   * 在 CameraRig.update 之后把震动叠加到相机（相机局部右 / 上方向平移 + 绕视线滚转）。
   * 下一帧 CameraRig 会重新写入理想位姿，因此不会累积漂移。
   */
  applyTo(camera: THREE.Camera): void {
    if (this.offsetX === 0 && this.offsetY === 0 && this.roll === 0) return;
    this.right.set(1, 0, 0).applyQuaternion(camera.quaternion);
    this.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    this.offset
      .copy(this.right)
      .multiplyScalar(this.offsetX)
      .addScaledVector(this.up, this.offsetY);
    camera.position.add(this.offset);
    camera.rotateZ(this.roll);
    camera.updateMatrixWorld();
  }

  reset(): void {
    this.trauma = 0;
    this.chromatic = 0;
    this.offsetX = 0;
    this.offsetY = 0;
    this.roll = 0;
  }

  /** 当前生效的震动量（0..1；关闭屏幕震动 / 减少动态效果时恒为 0） */
  get shakeLevel(): number {
    return this.activeShake;
  }

  /** 当前镜头位移（相机局部右 / 上方向，m） */
  get currentOffset(): { x: number; y: number; roll: number } {
    return { x: this.offsetX, y: this.offsetY, roll: this.roll };
  }

  /** 当前色差脉冲强度（0..1；减少动态效果下恒为 0） */
  get chromaticLevel(): number {
    return this.reduceMotion ? 0 : this.chromatic;
  }

  /** 「减少动态效果」是否开启 */
  get motionReduced(): boolean {
    return this.reduceMotion;
  }

  get screenShakeEnabled(): boolean {
    return this.screenShake;
  }

  private get activeShake(): number {
    return this.screenShake && !this.reduceMotion ? this.trauma : 0;
  }
}

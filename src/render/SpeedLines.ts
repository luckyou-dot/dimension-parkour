import * as THREE from 'three';
import { clamp01, lerp } from '../core/math';

/** 近景风线参数（纯表现层；P2 最小版，P8 完整化） */
const STREAKS = {
  count: 44,
  minOpacity: 0.15,
  maxOpacity: 0.45,
  minLength: 1.8,
  maxLength: 4.2,
  xMin: 4.3,
  xMax: 6.2,
  yMin: 0.6,
  yMax: 3.2,
  zNear: 1,
  zAhead: 18,
  fadeIn: 3,
  fadeOut: 5,
} as const;

const STREAK_COLOR = 0x9ff7e6;
/** 默认中心线：恒为 x = 0（P3 / P4 的直线轨道） */
const STRAIGHT_CENTERLINE = (): number => 0;

interface Streak {
  x: number;
  y: number;
  z: number;
  lengthFactor: number;
}

/** 黄金比例散列：不引入随机源，每次启动的分布一致 */
function hash(index: number, seed: number): number {
  const value = (index + 1) * seed;
  return value - Math.floor(value);
}

/**
 * 速度风线：角色两侧的近景细长光条，向相机方向流动。
 * 亮度与长度随速度比例变化强化速度感；不参与玩法与碰撞。
 * 世界坐标固定、随玩家推进循环（和赛道虚线同一套思路），不做逐帧随机。
 */
export class SpeedLines {
  private readonly mesh: THREE.InstancedMesh;
  private readonly material: THREE.MeshBasicMaterial;
  private readonly streaks: Streak[] = [];
  private readonly dummy = new THREE.Object3D();
  private readonly color = new THREE.Color();
  private opacityFactor = 1;

  constructor(scene: THREE.Scene) {
    const geometry = new THREE.BoxGeometry(0.07, 0.07, 1);
    this.material = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: STREAKS.minOpacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    this.mesh = new THREE.InstancedMesh(geometry, this.material, STREAKS.count);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;

    for (let i = 0; i < STREAKS.count; i += 1) {
      const side = i % 2 === 0 ? -1 : 1;
      this.streaks.push({
        x: side * lerp(STREAKS.xMin, STREAKS.xMax, hash(i, 0.61803398875)),
        y: lerp(STREAKS.yMin, STREAKS.yMax, hash(i, 0.75487766625)),
        z: lerp(STREAKS.zNear, STREAKS.zAhead, hash(i, 0.41421356237)),
        lengthFactor: lerp(0.7, 1.3, hash(i, 0.31830988618)),
      });
    }

    scene.add(this.mesh);
    this.update(0, 0, 0, 0);
  }

  /** 2D 过渡时按连续量淡出（0 = 完全隐藏），不要用 visible 硬开关 */
  setOpacityFactor(factor: number): void {
    this.opacityFactor = clamp01(factor);
    this.mesh.visible = this.opacityFactor > 0.001;
  }

  /**
   * @param centerline 中心线在世界 x 上的位置；光条沿中心线两侧摆放（弯道上不会脱离赛道）
   */
  update(
    playerZ: number,
    speed: number,
    speedRatio: number,
    dt: number,
    centerline: (z: number) => number = STRAIGHT_CENTERLINE,
  ): void {
    const ratio = clamp01(speedRatio);
    this.material.opacity =
      lerp(STREAKS.minOpacity, STREAKS.maxOpacity, ratio) * this.opacityFactor;
    const length = lerp(STREAKS.minLength, STREAKS.maxLength, ratio);
    const dz = speed * Math.max(dt, 0);

    this.mesh.position.z = playerZ;

    for (let i = 0; i < this.streaks.length; i += 1) {
      const streak = this.streaks[i];
      if (streak === undefined) continue;

      streak.z -= dz;
      if (streak.z < STREAKS.zNear) {
        streak.z += STREAKS.zAhead - STREAKS.zNear;
      }

      this.dummy.position.set(centerline(playerZ + streak.z) + streak.x, streak.y, streak.z);
      this.dummy.scale.set(1, 1, length * streak.lengthFactor);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);

      // 靠近相机 / 循环回远端时淡出，避免光条突然消失或出现
      const fadeIn = clamp01(streak.z / STREAKS.fadeIn);
      const fadeOut = clamp01((STREAKS.zAhead - streak.z) / STREAKS.fadeOut);
      this.color.setHex(STREAK_COLOR).multiplyScalar(Math.min(fadeIn, fadeOut));
      this.mesh.setColorAt(i, this.color);
    }

    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor !== null) {
      this.mesh.instanceColor.needsUpdate = true;
    }
  }
}

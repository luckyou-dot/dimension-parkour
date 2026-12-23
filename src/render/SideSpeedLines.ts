import * as THREE from 'three';
import { smoothStep } from '../core/easing';
import { clamp01, lerp } from '../core/math';

/**
 * 2D 侧视速度线参数（纯表现层：不参与碰撞与任何判定）。
 * 光条位于画面上部的高度带内——高于任何障碍（最高约 1.7m）与角色二段跳的最高头顶
 * （约 5.6m），且在 2D 画面顶边（camera.side.height + camera.side.orthoSize = 9.2m）以内。
 */
export const SIDE_STREAKS = {
  count: 24,
  /** 受击减速到 speedRatio = 0 时仍保留的最低不透明度（减弱但仍可见） */
  minOpacity: 0.1,
  maxOpacity: 0.34,
  minLength: 1.6,
  maxLength: 4.6,
  yMin: 6,
  yMax: 8.6,
  /** 相对锚点（玩家 z）的覆盖范围（m）：2D 画面横向可见约 [-6.8, +15.2]，两端留淡出余量 */
  zBehind: 12,
  zAhead: 24,
  /** 远端 / 近端的淡出长度（m），避免光条在循环处突然出现或消失 */
  fadeIn: 4,
  fadeOut: 4,
  /** 光条粗细（m） */
  thickness: 0.06,
  /** 相对中心线的横向偏移：放在赛道平面之后（2D 相机在 -X 侧），不遮挡角色与障碍 */
  xOffset: 1,
} as const;

const STREAK_COLOR = 0xfff6e2;
/** 默认中心线：恒为 x = 0（P3 / P4 的直线轨道） */
const STRAIGHT_CENTERLINE = (): number => 0;

export interface SideStreak {
  readonly y: number;
  /** 相对锚点（玩家 z）的初始位置，范围 [-zBehind, zAhead) */
  readonly z: number;
  readonly lengthFactor: number;
}

/** 黄金比例散列：不引入随机源，每次启动的分布一致 */
function hash(index: number, seed: number): number {
  const value = (index + 1) * seed;
  return value - Math.floor(value);
}

/**
 * 纯函数：生成 2D 侧视速度线的确定性布局（固定种子、无随机源）。
 * 高度全部落在 [yMin, yMax] 的上部高度带内；沿 z 均匀散列后由 update 循环回收。
 */
export function createSideStreakLayout(): SideStreak[] {
  const streaks: SideStreak[] = [];
  const span = SIDE_STREAKS.zBehind + SIDE_STREAKS.zAhead;
  for (let i = 0; i < SIDE_STREAKS.count; i += 1) {
    streaks.push({
      y: lerp(SIDE_STREAKS.yMin, SIDE_STREAKS.yMax, hash(i, 0.75487766625)),
      z: -SIDE_STREAKS.zBehind + span * hash(i, 0.41421356237),
      lengthFactor: lerp(0.7, 1.3, hash(i, 0.31830988618)),
    });
  }
  return streaks;
}

/**
 * 纯函数：光条不透明度 = 速度比例（巡航 1、受击减速趋近 0）× 2D 混合系数（3D 下为 0）。
 * 速度比例为 0 时仍保留 minOpacity，受击减速时减弱但仍可见。
 */
export function sideStreakOpacity(speedRatio: number, view2d: number): number {
  const base = lerp(SIDE_STREAKS.minOpacity, SIDE_STREAKS.maxOpacity, clamp01(speedRatio));
  return base * smoothStep(view2d);
}

/**
 * 2D 侧视速度线：画面上部（高于角色与任何障碍）沿前进方向（+Z）排布的细长光条。
 * 光条在世界坐标中固定、随玩家推进向画面左侧流过并在两端循环回收
 * （与 3D 近景风线 / 赛道虚线同一套思路），不做逐帧随机。
 *
 * 只做表现：2D 混合系数淡入、3D 淡出；不参与碰撞与任何判定。
 */
export class SideSpeedLines {
  public readonly mesh: THREE.InstancedMesh;
  private readonly material: THREE.MeshBasicMaterial;
  /** 布局的运行态：z 随锚点推进循环回收（y / lengthFactor 不变） */
  private readonly streaks: Array<{ y: number; z: number; lengthFactor: number }>;
  private readonly dummy = new THREE.Object3D();
  private readonly color = new THREE.Color();
  private anchorZ = 0;
  private anchored = false;
  private reduceMotion = false;

  constructor(scene: THREE.Scene) {
    const geometry = new THREE.BoxGeometry(SIDE_STREAKS.thickness, SIDE_STREAKS.thickness, 1);
    this.material = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
    });
    this.mesh = new THREE.InstancedMesh(geometry, this.material, SIDE_STREAKS.count);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.streaks = createSideStreakLayout().map((streak) => ({ ...streak }));

    scene.add(this.mesh);
    this.update(0, 0, 0, STRAIGHT_CENTERLINE);
  }

  /** 「减少动态效果」：冻结 2D 风线脉动（流动仍随前进推进，不做逐帧抖动） */
  setReduceMotion(value: boolean): void {
    this.reduceMotion = value;
  }

  /**
   * @param playerZ 锚点（玩家 z）：光条相对它在世界坐标中固定，锚点推进多少就向后流动多少
   * @param speedRatio 速度感比例（巡航 1，受击减速趋近 0）：决定长度与不透明度
   * @param view2d 2D 混合系数 0..1：0 = 3D（完全隐藏），1 = 稳定 2D（完全显示）
   * @param centerline 中心线在世界 x 上的位置：光条放在中心线之后，不遮挡角色与障碍
   */
  update(
    playerZ: number,
    speedRatio: number,
    view2d: number,
    centerline: (z: number) => number = STRAIGHT_CENTERLINE,
  ): void {
    const ratio = clamp01(speedRatio);
    const pulse = this.reduceMotion ? 1 : 0.88 + 0.12 * Math.sin(playerZ * 0.7);
    const opacity = sideStreakOpacity(ratio, view2d) * pulse;
    this.material.opacity = opacity;
    this.mesh.visible = opacity > 0.001;

    // 光条世界坐标固定：锚点推进 dz，光条就相对锚点后退 dz（不依赖帧间隔与速度）
    const dz = this.anchored ? playerZ - this.anchorZ : 0;
    this.anchorZ = playerZ;
    this.anchored = true;

    const length = lerp(SIDE_STREAKS.minLength, SIDE_STREAKS.maxLength, ratio);
    const span = SIDE_STREAKS.zBehind + SIDE_STREAKS.zAhead;
    this.mesh.position.z = playerZ;

    for (let i = 0; i < this.streaks.length; i += 1) {
      const streak = this.streaks[i];
      if (streak === undefined) continue;

      const moved = streak.z - dz + SIDE_STREAKS.zBehind;
      const localZ = (((moved % span) + span) % span) - SIDE_STREAKS.zBehind;
      streak.z = localZ;

      this.dummy.position.set(
        centerline(playerZ + localZ) + SIDE_STREAKS.xOffset,
        streak.y,
        localZ,
      );
      this.dummy.scale.set(1, 1, length * streak.lengthFactor);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);

      // 靠近两端循环点时淡出，避免光条突然消失或出现
      const fadeIn = clamp01((SIDE_STREAKS.zAhead - localZ) / SIDE_STREAKS.fadeIn);
      const fadeOut = clamp01((localZ + SIDE_STREAKS.zBehind) / SIDE_STREAKS.fadeOut);
      this.color.setHex(STREAK_COLOR).multiplyScalar(Math.min(fadeIn, fadeOut));
      this.mesh.setColorAt(i, this.color);
    }

    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor !== null) {
      this.mesh.instanceColor.needsUpdate = true;
    }
  }
}

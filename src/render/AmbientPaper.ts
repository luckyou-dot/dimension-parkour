import * as THREE from 'three';
import { createRng } from '../core/rng';

/** 同时在场的纸瓣数量 */
const COUNT = 48;
/** 纸瓣分布的相对 z 区间：相机后方 10m ～ 前方 38m（相对锚点） */
const Z_BEHIND = -10;
const Z_AHEAD = 38;
const Z_SPAN = Z_AHEAD - Z_BEHIND;
/** 横向半宽（m）与高度区间（m） */
const HALF_WIDTH = 14;
const MIN_Y = 0.35;
const MAX_Y = 6.6;
const Y_SPAN = MAX_Y - MIN_Y;
/** 纸瓣配色：奶油 / 白 / 浅粉 / 浅黄 / 淡青 */
const COLORS = [0xfff6e4, 0xffffff, 0xfbe0e6, 0xf7e3a8, 0xdcecf4, 0xf4a6b8] as const;
/** 超过该锚点位移（m）视为瞬移（重开 / 传送），本次不推进相对位置 */
const TELEPORT_THRESHOLD = 4;

interface Petal {
  /** 相对中心线的横向偏移（m） */
  x: number;
  y: number;
  /** 相对锚点的纵向偏移（m，Z_BEHIND..Z_AHEAD） */
  z: number;
  /** 下落速度（m/s） */
  fall: number;
  /** 横向摆动的相位与角频率 */
  swayPhase: number;
  swayFreq: number;
  /** 自转速度（rad/s，三轴） */
  spinX: number;
  spinY: number;
  spinZ: number;
  /** 初始倾角（rad） */
  tilt: number;
  scale: number;
}

/**
 * 环境纸瓣（P7 画质 2.0，纯表现层）：
 * 单个 InstancedMesh（48 片小纸片）围绕镜头锚点缓慢飘落、摇曳旋转，像纸雕场景里被风带起的碎纸屑。
 * 不参与任何判定；暂停时因主循环停住而冻结，重开 / 瞬移时自动重新铺满视野。
 */
export class AmbientPaper {
  private readonly mesh: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();
  private readonly petals: Petal[] = [];
  private readonly rng = createRng(0xa3b1c2d3);
  private time = 0;
  private lastAnchorZ: number | null = null;

  constructor(scene: THREE.Scene) {
    const geometry = new THREE.PlaneGeometry(0.16, 0.1);
    const material = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    this.mesh = new THREE.InstancedMesh(geometry, material, COUNT);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    const color = new THREE.Color();
    for (let i = 0; i < COUNT; i += 1) {
      // 初始均匀铺满整个包裹盒，避免首帧全挤在一处
      this.petals.push({
        x: (this.rng() * 2 - 1) * HALF_WIDTH,
        y: MIN_Y + this.rng() * Y_SPAN,
        z: Z_BEHIND + this.rng() * Z_SPAN,
        fall: 0.28 + this.rng() * 0.42,
        swayPhase: this.rng() * Math.PI * 2,
        swayFreq: 0.45 + this.rng() * 0.6,
        spinX: (this.rng() - 0.5) * 1.6,
        spinY: (this.rng() - 0.5) * 1.4,
        spinZ: (this.rng() - 0.5) * 1.2,
        tilt: this.rng() * Math.PI * 2,
        scale: 0.75 + this.rng() * 0.85,
      });
      this.mesh.setColorAt(i, color.setHex(COLORS[i % COLORS.length] ?? 0xffffff));
    }
    if (this.mesh.instanceColor !== null) this.mesh.instanceColor.needsUpdate = true;
    scene.add(this.mesh);
    this.update(0, 0, 0);
  }

  /**
   * 每帧推进：锚点前进时纸瓣相对后移并循环包裹；缓慢下落 + 横向摆动 + 自转。
   * @param dt 帧间隔（s）
   * @param anchorZ 相机锚点 z
   * @param centerX 该处的中心线 x
   */
  update(dt: number, anchorZ: number, centerX: number): void {
    const step = Math.min(Math.max(dt, 0), 0.05);
    this.time += step;
    let advance = 0;
    if (this.lastAnchorZ !== null) {
      const delta = anchorZ - this.lastAnchorZ;
      if (Math.abs(delta) <= TELEPORT_THRESHOLD) advance = delta;
    }
    this.lastAnchorZ = anchorZ;

    for (let i = 0; i < COUNT; i += 1) {
      const p = this.petals[i];
      if (p === undefined) continue;
      // 下落与摇曳
      p.y -= p.fall * step;
      if (p.y < MIN_Y) p.y += Y_SPAN;
      p.x += Math.sin(this.time * p.swayFreq + p.swayPhase) * 0.3 * step;
      if (p.x > HALF_WIDTH) p.x -= HALF_WIDTH * 2;
      if (p.x < -HALF_WIDTH) p.x += HALF_WIDTH * 2;
      // 相对锚点后移并循环（纸瓣在世界里基本静止，镜头跑过去自然扑面而来）
      p.z -= advance;
      if (p.z < Z_BEHIND) p.z += Z_SPAN;
      if (p.z > Z_AHEAD) p.z -= Z_SPAN;

      const sway = Math.sin(this.time * p.swayFreq + p.swayPhase) * 0.45;
      this.dummy.position.set(centerX + p.x + sway, p.y, anchorZ + p.z);
      this.dummy.rotation.set(
        p.tilt + this.time * p.spinX,
        this.time * p.spinY,
        this.time * p.spinZ,
      );
      this.dummy.scale.setScalar(p.scale);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

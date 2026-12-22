import * as THREE from 'three';
import { createRng } from '../core/rng';

/** 粒子池容量（单批爆发最多同时存活的纸屑数） */
const CAPACITY = 128;
/** 重力（m/s²，仅表现） */
const GRAVITY = 11;

export type BurstKind = 'coin' | 'star' | 'gem' | 'shield' | 'magnet' | 'land' | 'hit';

interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  spinX: number;
  spinZ: number;
  rotX: number;
  rotZ: number;
  color: number;
}

const PALETTES: Record<BurstKind, readonly number[]> = {
  coin: [0xffd45a, 0xffe9a3, 0xffb300, 0xfff4c9],
  star: [0x9be9ff, 0xffffff, 0x5fd6ff, 0xe0fbff],
  gem: [0xe08bff, 0xffc4ff, 0xb23dff, 0xffffff],
  shield: [0x7bd8ff, 0xffffff, 0x4fb8ff, 0xd8f4ff],
  magnet: [0xff6b7d, 0xffd3d8, 0xff3b55, 0xffffff],
  land: [0xf6ecd8, 0xe9dcc3, 0xd3c1a0, 0xfff8ea],
  hit: [0xe76f51, 0xd62828, 0xffd166, 0xf2b544],
};

const BURST_COUNTS: Record<BurstKind, number> = {
  coin: 7,
  star: 12,
  gem: 14,
  shield: 14,
  magnet: 12,
  land: 6,
  hit: 10,
};

/**
 * 纸屑粒子特效（P7 画质升级，纯表现层）：
 * 单个 InstancedMesh 池（128 个），按事件爆发纸片 / 灰尘，受重力下落并旋转消隐。
 * 不参与任何判定；暂停时因主循环停住而冻结。
 */
export class ParticleFx {
  private readonly mesh: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();
  private readonly color = new THREE.Color();
  private readonly particles: Particle[] = [];
  private readonly rng = createRng(0x51ce2026);

  constructor(scene: THREE.Scene) {
    const geometry = new THREE.PlaneGeometry(0.16, 0.1);
    const material = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      depthWrite: false,
      transparent: true,
      opacity: 0.95,
    });
    this.mesh = new THREE.InstancedMesh(geometry, material, CAPACITY);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    scene.add(this.mesh);
  }

  /** 在指定世界坐标爆发一簇纸屑（各自随机初速度与旋转） */
  burst(kind: BurstKind, x: number, y: number, z: number): void {
    const count = BURST_COUNTS[kind];
    const palette = PALETTES[kind];
    for (let i = 0; i < count; i += 1) {
      if (this.particles.length >= CAPACITY) return;
      const angle = this.rng() * Math.PI * 2;
      const speed = kind === 'land' ? 1.2 + this.rng() * 1.4 : 2.2 + this.rng() * 2.8;
      const up = kind === 'land' ? 0.5 + this.rng() * 1.0 : 1.8 + this.rng() * 2.6;
      const life = kind === 'land' ? 0.35 + this.rng() * 0.25 : 0.5 + this.rng() * 0.45;
      this.particles.push({
        x,
        y: y + (kind === 'land' ? 0.05 : 0),
        z,
        vx: Math.cos(angle) * speed,
        vy: up,
        vz: Math.sin(angle) * speed * 0.6,
        life,
        maxLife: life,
        size: (kind === 'land' ? 0.7 : 0.75) + this.rng() * 0.7,
        spinX: (this.rng() - 0.5) * 14,
        spinZ: (this.rng() - 0.5) * 14,
        rotX: this.rng() * Math.PI * 2,
        rotZ: this.rng() * Math.PI * 2,
        color: palette[Math.floor(this.rng() * palette.length)] ?? 0xffffff,
      });
    }
  }

  /** 每帧推进：重力 + 旋转 + 缩放消隐；返回当前存活数量 */
  update(dt: number): void {
    const step = Math.min(Math.max(dt, 0), 0.05);
    let alive = 0;
    for (let i = 0; i < this.particles.length; i += 1) {
      const p = this.particles[i];
      if (p === undefined) continue;
      p.life -= step;
      if (p.life <= 0) continue;
      p.vy -= GRAVITY * step;
      p.x += p.vx * step;
      p.y += p.vy * step;
      p.z += p.vz * step;
      p.rotX += p.spinX * step;
      p.rotZ += p.spinZ * step;
      const k = p.life / p.maxLife;
      this.dummy.position.set(p.x, Math.max(0.02, p.y), p.z);
      this.dummy.rotation.set(p.rotX, 0, p.rotZ);
      this.dummy.scale.setScalar(p.size * (0.35 + 0.65 * Math.min(1, k * 2)));
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(alive, this.dummy.matrix);
      this.mesh.setColorAt(alive, this.color.setHex(p.color));
      this.particles[alive] = p;
      alive += 1;
    }
    this.particles.length = alive;
    this.mesh.count = alive;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor !== null) this.mesh.instanceColor.needsUpdate = true;
  }
}

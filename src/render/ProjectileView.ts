import * as THREE from 'three';
import { CONFIG } from '../app/config';
import { missileBand } from '../gameplay/projectiles/Missile';
import type { Projectile } from '../gameplay/projectiles/ProjectileSpawner';
import { warningProgress } from '../gameplay/projectiles/Warning';
import { obstaclePaletteFor } from './themes/obstaclePalette';

/** 2D 代理所在的切片内侧面：朝 −X 的平面，位于中央切片内（与 ObstacleView 一致） */
const PROXY_X = CONFIG.world.sliceHalfWidth - 0.05;
/** 轨迹带沿 z 的分段数：按中心线采样，弯道上贴着车道走 */
const STRIP_SEGMENTS = 16;
/** 轨迹带越过会合点多画一小段（m）：让玩家看得出「就是这里」 */
const STRIP_OVERRUN = 1.5;
/** 2D 轨迹带的厚度（m）：侧视下太细会看不见 */
const PROXY_BAND_HEIGHT = 0.18;

export interface ProjectileViewContext {
  /** 当前是否为 2D 切片视图：飞行物收拢到中道，预警改用切片内侧面的扁平代理 */
  readonly view2d: boolean;
  /** 中心线在世界 x 上的位置 */
  readonly centerline: (z: number) => number;
  /** 中心线斜率 dx/dz */
  readonly slopeAt: (z: number) => number;
  /** 表现用时间（s）：预警闪烁 / 陨石自转 */
  readonly time: number;
}

interface Slot {
  /** 弹体 / 陨石（真实几何）：原点在飞行物中心 */
  readonly group: THREE.Group;
  readonly missile: THREE.Group;
  /** 竖直尾翼：高度按低空 / 高空导弹的判定盒缩放，「画出来的就是判定的」 */
  readonly fin: THREE.Mesh;
  readonly meteor: THREE.Mesh;
  /** 冲击波体积（陨石落地后）：与判定盒同尺寸 */
  readonly shock: THREE.Mesh;
  /** 3D 轨迹带（导弹） */
  readonly strip: THREE.Mesh;
  readonly stripPositions: THREE.BufferAttribute;
  /** 3D 落点圈（陨石） */
  readonly ring: THREE.Group;
  /** 2D 轨迹带（导弹）：切片内侧面的红色条带 */
  readonly proxyBand: THREE.Mesh;
  /** 2D 落点 / 冲击波（陨石）：切片内侧面的红色方块 */
  readonly proxyLanding: THREE.Mesh;
}

/**
 * 飞行物外观：对象池里每个槽位一套网格，按生成器的槽位一一对应，不在运行期分配。
 *
 * - 导弹：弹体 + 弹头 + 尾翼，尾翼高度 = 判定盒高度（低空 0.6m / 高空 1.3m）；
 * - 陨石：多面体岩块，落地后显示与判定盒同尺寸的半透明冲击波；
 * - 预警：3D 下导弹是贴地的红色轨迹带（从弹体延伸到会合点之后一点），陨石是落点圈；
 *   2D 下都换成切片内侧面上的扁平代理（半透明红 + 白色描边），与 2D 碰撞投影一致。
 *
 * 2D 下飞行物收拢到中道显示：碰撞盒投影到中道，画在原车道会「看不见却会受击」。
 */
export class ProjectileView {
  private readonly root = new THREE.Group();
  private readonly slots: Slot[] = [];
  private readonly outline: THREE.LineBasicMaterial;

  constructor(scene: THREE.Scene, clipPlanes: THREE.Plane[]) {
    const palette = obstaclePaletteFor('3d');
    const { length, radius } = CONFIG.projectiles.missile;
    const { radius: meteorRadius, shockHeight } = CONFIG.projectiles.meteor;

    const clipped = <T extends THREE.Material>(material: T): T => {
      material.clippingPlanes = clipPlanes;
      return material;
    };
    const body = clipped(
      new THREE.MeshStandardMaterial({
        color: palette.slow,
        emissive: palette.slow,
        emissiveIntensity: 0.45,
        roughness: 0.4,
        metalness: 0.2,
      }),
    );
    const danger = clipped(
      new THREE.MeshStandardMaterial({
        color: palette.gapEdge,
        emissive: palette.gapEdge,
        emissiveIntensity: 0.5,
        roughness: 0.5,
        metalness: 0.1,
      }),
    );
    const rock = clipped(
      new THREE.MeshStandardMaterial({
        color: palette.frame,
        emissive: palette.gapEdge,
        emissiveIntensity: 0.25,
        roughness: 0.9,
        metalness: 0,
        flatShading: true,
      }),
    );
    const warn = clipped(
      new THREE.MeshBasicMaterial({
        color: palette.gapEdge,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    const shockMaterial = clipped(
      new THREE.MeshBasicMaterial({
        color: palette.gapEdge,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
      }),
    );
    this.outline = new THREE.LineBasicMaterial({ color: 0xffffff });

    const box = new THREE.BoxGeometry(1, 1, 1);
    const boxEdges = new THREE.EdgesGeometry(box);
    const plane = new THREE.PlaneGeometry(1, 1);
    const planeEdges = new THREE.EdgesGeometry(plane);
    const bodyGeometry = new THREE.CylinderGeometry(radius, radius, length - 0.4, 12).rotateX(
      Math.PI / 2,
    );
    const noseGeometry = new THREE.ConeGeometry(radius, 0.4, 12).rotateX(-Math.PI / 2);
    const meteorGeometry = new THREE.IcosahedronGeometry(0.5, 0);
    const ringGeometry = new THREE.RingGeometry(meteorRadius * 0.78, meteorRadius, 40).rotateX(
      -Math.PI / 2,
    );
    const discGeometry = new THREE.CircleGeometry(meteorRadius, 40).rotateX(-Math.PI / 2);

    const real = (mesh: THREE.Mesh): THREE.Mesh => {
      mesh.userData.part = 'real';
      return mesh;
    };
    const outlined = (mesh: THREE.Mesh, edges: THREE.BufferGeometry): void => {
      mesh.add(new THREE.LineSegments(edges, this.outline));
    };
    /** 切片内侧面 x = PROXY_X 上朝 −X 的扁平代理，一律带白色描边 */
    const proxy = (material: THREE.Material): THREE.Mesh => {
      const mesh = new THREE.Mesh(plane, material);
      mesh.rotation.y = -Math.PI / 2;
      mesh.userData.part = 'proxy';
      const edge = new THREE.LineSegments(planeEdges, this.outline);
      edge.position.z = 0.02;
      mesh.add(edge);
      return mesh;
    };

    for (let i = 0; i < CONFIG.projectiles.poolSize; i += 1) {
      const group = new THREE.Group();

      const missile = new THREE.Group();
      const bodyMesh = real(new THREE.Mesh(bodyGeometry, body));
      const nose = real(new THREE.Mesh(noseGeometry, danger));
      nose.position.z = -(length / 2 - 0.2);
      const fin = real(new THREE.Mesh(box, danger));
      fin.scale.set(0.06, 1, 0.5);
      fin.position.z = length / 2 - 0.25;
      const wing = real(new THREE.Mesh(box, danger));
      wing.scale.set(radius * 2, 0.06, 0.5);
      wing.position.z = length / 2 - 0.25;
      outlined(bodyMesh, new THREE.EdgesGeometry(bodyGeometry, 30));
      outlined(nose, new THREE.EdgesGeometry(noseGeometry, 30));
      outlined(fin, boxEdges);
      outlined(wing, boxEdges);
      missile.add(bodyMesh, nose, fin, wing);

      const meteor = real(new THREE.Mesh(meteorGeometry, rock));
      outlined(meteor, new THREE.EdgesGeometry(meteorGeometry, 1));

      group.add(missile, meteor);

      const shock = new THREE.Mesh(box, shockMaterial);
      shock.scale.set(meteorRadius * 2, shockHeight, meteorRadius * 2);
      shock.userData.part = 'real';

      const stripPositions = new THREE.BufferAttribute(
        new Float32Array((STRIP_SEGMENTS + 1) * 2 * 3),
        3,
      );
      const stripGeometry = new THREE.BufferGeometry();
      stripGeometry.setAttribute('position', stripPositions);
      const indices: number[] = [];
      for (let s = 0; s < STRIP_SEGMENTS; s += 1) {
        const a = s * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      stripGeometry.setIndex(indices);
      const strip = new THREE.Mesh(stripGeometry, warn);
      strip.frustumCulled = false;
      strip.userData.part = 'real';

      const ring = new THREE.Group();
      const ringMesh = new THREE.Mesh(ringGeometry, warn);
      const disc = new THREE.Mesh(discGeometry, warn);
      disc.position.y = -0.005;
      ring.add(ringMesh, disc);
      ring.position.y = 0.04;
      ring.userData.part = 'real';

      const proxyBand = proxy(warn);
      const proxyLanding = proxy(warn);

      this.root.add(group, shock, strip, ring, proxyBand, proxyLanding);
      this.slots.push({
        group,
        missile,
        fin,
        meteor,
        shock,
        strip,
        stripPositions,
        ring,
        proxyBand,
        proxyLanding,
      });
    }

    this.hideAll();
    scene.add(this.root);
  }

  /** 每帧同步：projectiles 是生成器的槽位数组（与本视图的槽位一一对应） */
  update(projectiles: readonly Projectile[], context: ProjectileViewContext): void {
    const { view2d, centerline, slopeAt, time } = context;
    const { radius } = CONFIG.projectiles.missile;
    const { radius: meteorRadius, shockHeight } = CONFIG.projectiles.meteor;
    const stripHalf = radius + CONFIG.player.radius;
    const pulse = 0.45 + 0.25 * (0.5 + 0.5 * Math.sin(time * 18));

    for (let i = 0; i < this.slots.length; i += 1) {
      const slot = this.slots[i];
      const projectile = projectiles[i];
      if (slot === undefined) continue;
      if (projectile === undefined || !projectile.active) {
        this.hide(slot);
        continue;
      }

      const isMeteor = projectile.kind === 'meteor';
      const impacting = projectile.phase === 'impact';
      const laneX = view2d ? 0 : projectile.x;
      const z = projectile.z;
      const progress = warningProgress(projectile.warning);

      // 弹体 / 陨石
      slot.group.visible = !impacting;
      slot.group.position.set(centerline(z) + laneX, projectile.y, z);
      slot.group.rotation.y = Math.atan(slopeAt(z));
      slot.missile.visible = !isMeteor;
      slot.meteor.visible = isMeteor;
      if (!isMeteor) {
        const band = missileBand(
          projectile.kind === 'missile_low' ? 'missile_low' : 'missile_high',
        );
        slot.fin.scale.y = band.height;
      } else {
        slot.meteor.rotation.set(time * 2.6, time * 1.7, 0);
      }

      // 冲击波体积：落地后显示到结束
      const meetX = centerline(projectile.meetZ) + laneX;
      slot.shock.visible = isMeteor && impacting;
      slot.shock.position.set(meetX, CONFIG.world.groundY + shockHeight / 2, projectile.meetZ);

      // 导弹预警：从弹体延伸到会合点之后的红色轨迹带
      const stripEnd = projectile.meetZ + STRIP_OVERRUN;
      const stripVisible = !isMeteor && !view2d && z > stripEnd;
      slot.strip.visible = stripVisible;
      if (stripVisible) this.updateStrip(slot, z, stripEnd, laneX, stripHalf, centerline, slopeAt);

      slot.proxyBand.visible = !isMeteor && view2d && z > stripEnd;
      if (slot.proxyBand.visible) {
        slot.proxyBand.scale.set(stripEnd - z, PROXY_BAND_HEIGHT, 1);
        slot.proxyBand.position.set(PROXY_X, projectile.y, (z + stripEnd) / 2);
      }

      // 陨石预警：落点圈（3D）/ 落点方块（2D）
      slot.ring.visible = isMeteor && !view2d;
      if (slot.ring.visible) {
        slot.ring.position.set(meetX, 0.04, projectile.meetZ);
        // 越接近落地越收缩：外圈固定，内圈按进度放大到与外圈重合
        const inner = Math.max(0.05, progress);
        slot.ring.children[1]?.scale.setScalar(inner);
      }
      slot.proxyLanding.visible = isMeteor && view2d;
      if (slot.proxyLanding.visible) {
        slot.proxyLanding.scale.set(meteorRadius * 2, shockHeight, 1);
        slot.proxyLanding.position.set(
          PROXY_X,
          CONFIG.world.groundY + shockHeight / 2,
          projectile.meetZ,
        );
      }

      // 预警越接近命中越亮
      this.setWarnOpacity(pulse + progress * 0.2);
    }
  }

  private setWarnOpacity(opacity: number): void {
    const material = this.slots[0]?.strip.material;
    if (material instanceof THREE.MeshBasicMaterial && material.opacity !== opacity) {
      material.opacity = opacity;
    }
  }

  private updateStrip(
    slot: Slot,
    fromZ: number,
    toZ: number,
    laneX: number,
    half: number,
    centerline: (z: number) => number,
    slopeAt: (z: number) => number,
  ): void {
    const positions = slot.stripPositions.array as Float32Array;
    for (let row = 0; row <= STRIP_SEGMENTS; row += 1) {
      const z = fromZ + ((toZ - fromZ) * row) / STRIP_SEGMENTS;
      const slope = slopeAt(z);
      const inv = 1 / Math.sqrt(1 + slope * slope);
      const center = centerline(z);
      const base = row * 6;
      for (let side = 0; side < 2; side += 1) {
        const offset = laneX + (side === 0 ? -half : half);
        positions[base + side * 3] = center + offset * inv;
        positions[base + side * 3 + 1] = 0.03;
        positions[base + side * 3 + 2] = z - offset * slope * inv;
      }
    }
    slot.stripPositions.needsUpdate = true;
  }

  private hide(slot: Slot): void {
    slot.group.visible = false;
    slot.shock.visible = false;
    slot.strip.visible = false;
    slot.ring.visible = false;
    slot.proxyBand.visible = false;
    slot.proxyLanding.visible = false;
  }

  private hideAll(): void {
    for (const slot of this.slots) this.hide(slot);
  }
}

import * as THREE from 'three';
import type { Pickup } from '../gameplay/pickups/PickupManager';
import { merge } from './models/paperKit';

/** 实例化容量：激活 chunk（≤ 16 个）里金币 / 星星的上限 */
const COIN_CAPACITY = 512;
const STAR_CAPACITY = 64;
/** 星星的外径缩放（金币车削轮廓的外径已是 0.3） */
const STAR_RADIUS = 0.48;
/** 自转速度（rad/s）与上下浮动幅度（m） */
const SPIN_SPEED = 3.2;
const BOB_AMPLITUDE = 0.06;

/**
 * 金币（2026-12-19 纸雕化）：16 边硬折面纪念币（轴向 +Z）——
 * 阶梯状外圈 / 内凹币面 / 凸起中心台 + 正反两面的菱形纸雕浮雕；硬法线让转动时逐面反光。
 */
function createCoinGeometry(): THREE.BufferGeometry {
  const profile = [
    new THREE.Vector2(0.001, 0.078),
    new THREE.Vector2(0.1, 0.078),
    new THREE.Vector2(0.115, 0.05),
    new THREE.Vector2(0.22, 0.05),
    new THREE.Vector2(0.252, 0.088),
    new THREE.Vector2(0.296, 0.076),
    new THREE.Vector2(0.3, 0.032),
    new THREE.Vector2(0.3, -0.032),
    new THREE.Vector2(0.296, -0.076),
    new THREE.Vector2(0.252, -0.088),
    new THREE.Vector2(0.22, -0.05),
    new THREE.Vector2(0.115, -0.05),
    new THREE.Vector2(0.1, -0.078),
    new THREE.Vector2(0.001, -0.078),
  ];
  const lathe = new THREE.LatheGeometry(profile, 16);
  const faceted = lathe.index === null ? lathe : lathe.toNonIndexed();
  faceted.computeVertexNormals();
  faceted.rotateX(Math.PI / 2);
  // 正反两面的菱形浮雕（八面体压扁成菱形纸钉）
  const boss = new THREE.OctahedronGeometry(0.105, 0);
  const merged = merge([
    { geometry: faceted },
    { geometry: boss, position: [0, 0, 0.088], scale: [1.05, 1.05, 0.42], rotation: [0, 0, 0] },
    { geometry: boss, position: [0, 0, -0.088], scale: [1.05, 1.05, 0.42], rotation: [0, 0, 0] },
  ]);
  lathe.dispose();
  faceted.dispose();
  boss.dispose();
  return merged;
}

/** 五角星：带倒角的立体星（外径 1、内径 0.47，正面朝 +Z） */
function createStarGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i += 1) {
    const radius = i % 2 === 0 ? 1 : 0.47;
    const angle = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.16,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.05,
    bevelSegments: 1,
    curveSegments: 1,
  });
  geometry.translate(0, 0, -0.08);
  return geometry;
}

/**
 * 金币 / 星星外观（P7 画质升级：立体造型 + 自发光材质，泛光下更醒目）：
 * 两个实例化网格（硬币绕竖轴自转并轻微脉动，星星是自转的立体五角星）。
 * 每帧按拾取物列表重写实例矩阵；已收集的不再绘制。不参与任何判定。
 */
export class PickupView {
  private readonly coins: THREE.InstancedMesh;
  private readonly stars: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();

  constructor(scene: THREE.Scene, clipPlanes: THREE.Plane[]) {
    const coinMaterial = new THREE.MeshStandardMaterial({
      color: 0xffce3a,
      emissive: 0xffb300,
      emissiveIntensity: 0.55,
      roughness: 0.35,
      metalness: 0.45,
      clippingPlanes: clipPlanes,
    });
    const starMaterial = new THREE.MeshStandardMaterial({
      color: 0x9be9ff,
      emissive: 0x4fd6ff,
      emissiveIntensity: 0.7,
      roughness: 0.3,
      metalness: 0.2,
      clippingPlanes: clipPlanes,
    });
    this.coins = new THREE.InstancedMesh(createCoinGeometry(), coinMaterial, COIN_CAPACITY);
    this.stars = new THREE.InstancedMesh(createStarGeometry(), starMaterial, STAR_CAPACITY);
    for (const mesh of [this.coins, this.stars]) {
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      scene.add(mesh);
    }
  }

  /** 每帧同步：未收集的拾取物按「中心线 + 车道偏移」摆放 */
  update(pickups: readonly Pickup[], centerline: (z: number) => number, time: number): void {
    const dummy = this.dummy;
    let coins = 0;
    let stars = 0;
    for (const pickup of pickups) {
      if (pickup.collected) continue;
      const isStar = pickup.kind === 'star';
      const index = isStar ? stars : coins;
      if (index >= (isStar ? STAR_CAPACITY : COIN_CAPACITY)) continue;
      const bob = Math.sin(time * 3 + pickup.z * 0.6) * BOB_AMPLITUDE;
      const pulse = 1 + Math.sin(time * 4.2 + pickup.z * 0.9) * 0.05;
      dummy.position.set(centerline(pickup.z) + pickup.x, pickup.y + bob, pickup.z);
      dummy.rotation.set(0, time * SPIN_SPEED + pickup.z * 0.35, 0);
      dummy.scale.setScalar((isStar ? STAR_RADIUS : 1) * pulse);
      dummy.updateMatrix();
      if (isStar) {
        this.stars.setMatrixAt(index, dummy.matrix);
        stars += 1;
      } else {
        this.coins.setMatrixAt(index, dummy.matrix);
        coins += 1;
      }
    }
    this.coins.count = coins;
    this.stars.count = stars;
    // 没有拾取物时不重传实例矩阵（每帧上传 512 × 16 float 会白白占用带宽）
    if (coins > 0) this.coins.instanceMatrix.needsUpdate = true;
    if (stars > 0) this.stars.instanceMatrix.needsUpdate = true;
  }
}

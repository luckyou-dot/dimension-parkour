import * as THREE from 'three';
import type { Pickup } from '../gameplay/pickups/PickupManager';
import { merge } from './models/paperKit';

/** 实例化容量：激活 chunk（≤ 16 个）里各类拾取物的上限 */
const COIN_CAPACITY = 512;
const STAR_CAPACITY = 64;
const GEM_CAPACITY = 48;
const SHIELD_CAPACITY = 24;
const MAGNET_CAPACITY = 24;
/** 星星的外径缩放（金币车削轮廓的外径已是 0.3） */
const STAR_RADIUS = 0.48;
/** 稀有道具（第二十四批）缩放 */
const GEM_SCALE = 1.0;
const SHIELD_SCALE = 1.0;
const MAGNET_SCALE = 1.0;
/** 自转速度（rad/s）与上下浮动幅度（m） */
const SPIN_SPEED = 3.2;
const BOB_AMPLITUDE = 0.06;

/**
 * 金币（2026-12-19 纸雕化；P8 减面）：硬折面纪念币（轴向 +Z）——
 * 阶梯状外圈 / 内凹币面 / 凸起中心台 + 正反两面的菱形纸雕浮雕；径向 16 → 12 段仍保留棱面反光，
 * 单币三角面约 432 → 328（金币实例最多，全场景约省 7–10k 三角面）。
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
  const lathe = new THREE.LatheGeometry(profile, 10);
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

/** 宝石：拉长的八面体（双锥切面），在灯光 / 自发光下像一枚折面水晶 */
function createGemGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.OctahedronGeometry(0.34, 0);
  geometry.scale(1, 1.32, 1);
  return geometry;
}

/** 护盾道具：带尖底的盾牌轮廓挤出（正面朝 +Z） */
function createShieldPickupGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.42);
  shape.lineTo(0.32, 0.27);
  shape.lineTo(0.32, -0.02);
  shape.quadraticCurveTo(0.3, -0.27, 0, -0.43);
  shape.quadraticCurveTo(-0.3, -0.27, -0.32, -0.02);
  shape.lineTo(-0.32, 0.27);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.12,
    bevelEnabled: true,
    bevelThickness: 0.035,
    bevelSize: 0.03,
    bevelSegments: 1,
    curveSegments: 6,
  });
  geometry.translate(0, 0, -0.06);
  geometry.computeVertexNormals();
  return geometry;
}

/** 磁铁道具：U 形马蹄磁铁（两条立腿 + 底横梁），正面朝 +Z 时呈 U 形 */
function createMagnetPickupGeometry(): THREE.BufferGeometry {
  const leg = new THREE.BoxGeometry(0.15, 0.5, 0.16);
  const bottom = new THREE.BoxGeometry(0.49, 0.16, 0.16);
  const merged = merge([
    { geometry: leg, position: [-0.17, 0.08, 0] },
    { geometry: leg, position: [0.17, 0.08, 0] },
    { geometry: bottom, position: [0, -0.16, 0] },
  ]);
  leg.dispose();
  bottom.dispose();
  return merged;
}

/**
 * 拾取物外观（P7 画质升级 + 第二十四批稀有道具）：
 * 五个实例化网格（金币 / 星星 / 宝石 / 护盾 / 磁铁），均绕竖轴自转、轻微上下浮动与脉动。
 * 每帧按拾取物列表重写实例矩阵；已收集的不再绘制。不参与任何判定。
 */
export class PickupView {
  private readonly coins: THREE.InstancedMesh;
  private readonly stars: THREE.InstancedMesh;
  private readonly gems: THREE.InstancedMesh;
  private readonly shields: THREE.InstancedMesh;
  private readonly magnets: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();

  constructor(scene: THREE.Scene, clipPlanes: THREE.Plane[]) {
    const standard = (
      color: number,
      emissive: number,
      emissiveIntensity: number,
      roughness: number,
      metalness: number,
    ): THREE.MeshStandardMaterial =>
      new THREE.MeshStandardMaterial({
        color,
        emissive,
        emissiveIntensity,
        roughness,
        metalness,
        clippingPlanes: clipPlanes,
      });
    const coinMaterial = standard(0xffce3a, 0xffb300, 0.55, 0.35, 0.45);
    const starMaterial = standard(0x9be9ff, 0x4fd6ff, 0.7, 0.3, 0.2);
    const gemMaterial = standard(0xe08bff, 0xb23dff, 0.95, 0.18, 0.35);
    const shieldMaterial = standard(0x7bd8ff, 0x1e90ff, 0.9, 0.22, 0.3);
    const magnetMaterial = standard(0xff6b7d, 0xd61f3c, 0.85, 0.28, 0.35);
    this.coins = new THREE.InstancedMesh(createCoinGeometry(), coinMaterial, COIN_CAPACITY);
    this.stars = new THREE.InstancedMesh(createStarGeometry(), starMaterial, STAR_CAPACITY);
    this.gems = new THREE.InstancedMesh(createGemGeometry(), gemMaterial, GEM_CAPACITY);
    this.shields = new THREE.InstancedMesh(
      createShieldPickupGeometry(),
      shieldMaterial,
      SHIELD_CAPACITY,
    );
    this.magnets = new THREE.InstancedMesh(
      createMagnetPickupGeometry(),
      magnetMaterial,
      MAGNET_CAPACITY,
    );
    for (const mesh of [this.coins, this.stars, this.gems, this.shields, this.magnets]) {
      mesh.count = 0;
      mesh.frustumCulled = false;
      // P8：拾取物是自发光小物件，不再重复投影到 2048² 阴影贴图（省 5 次阴影绘制 / 约 20000 三角面）
      mesh.castShadow = false;
      // 该类型当前没有拾取物时不提交绘制（空实例批次不再占 draw call）
      mesh.visible = false;
      scene.add(mesh);
    }
  }

  /** 每帧同步：未收集的拾取物按「中心线 + 车道偏移」摆放；传入 playerZ 时剔除绘制雾距以外的远处拾取物 */
  update(
    pickups: readonly Pickup[],
    centerline: (z: number) => number,
    time: number,
    playerZ?: number,
  ): void {
    const dummy = this.dummy;
    const drawBack = playerZ === undefined ? -Infinity : playerZ - 16;
    const drawAhead = playerZ === undefined ? Infinity : playerZ + 104;
    let coins = 0;
    let stars = 0;
    let gems = 0;
    let shields = 0;
    let magnets = 0;
    for (const pickup of pickups) {
      if (pickup.collected) continue;
      // 仅绘制裁剪：拾取物仍在玩法列表里、照常可拾取（远在雾外 / 身后，不可见）
      if (pickup.z < drawBack || pickup.z > drawAhead) continue;
      const bob = Math.sin(time * 3 + pickup.z * 0.6) * BOB_AMPLITUDE;
      const pulse = 1 + Math.sin(time * 4.2 + pickup.z * 0.9) * 0.05;
      dummy.position.set(centerline(pickup.z) + pickup.x, pickup.y + bob, pickup.z);
      dummy.rotation.set(0, time * SPIN_SPEED + pickup.z * 0.35, 0);
      switch (pickup.kind) {
        case 'star':
          if (stars >= STAR_CAPACITY) continue;
          dummy.scale.setScalar(STAR_RADIUS * pulse);
          dummy.updateMatrix();
          this.stars.setMatrixAt(stars, dummy.matrix);
          stars += 1;
          break;
        case 'gem':
          if (gems >= GEM_CAPACITY) continue;
          dummy.scale.setScalar(GEM_SCALE * (1 + (pulse - 1) * 1.6));
          dummy.rotation.y = time * SPIN_SPEED * 1.4 + pickup.z * 0.35;
          dummy.updateMatrix();
          this.gems.setMatrixAt(gems, dummy.matrix);
          gems += 1;
          break;
        case 'shield':
          if (shields >= SHIELD_CAPACITY) continue;
          dummy.scale.setScalar(SHIELD_SCALE * pulse);
          dummy.updateMatrix();
          this.shields.setMatrixAt(shields, dummy.matrix);
          shields += 1;
          break;
        case 'magnet':
          if (magnets >= MAGNET_CAPACITY) continue;
          dummy.scale.setScalar(MAGNET_SCALE * pulse);
          dummy.updateMatrix();
          this.magnets.setMatrixAt(magnets, dummy.matrix);
          magnets += 1;
          break;
        default:
          if (coins >= COIN_CAPACITY) continue;
          dummy.scale.setScalar(pulse);
          dummy.updateMatrix();
          this.coins.setMatrixAt(coins, dummy.matrix);
          coins += 1;
          break;
      }
    }
    this.coins.count = coins;
    this.stars.count = stars;
    this.gems.count = gems;
    this.shields.count = shields;
    this.magnets.count = magnets;
    // 空类型直接隐藏（省 2–4 次 draw call；重新出现时恢复可见）
    this.coins.visible = coins > 0;
    this.stars.visible = stars > 0;
    this.gems.visible = gems > 0;
    this.shields.visible = shields > 0;
    this.magnets.visible = magnets > 0;
    // 没有拾取物时不重传实例矩阵（每帧上传 512 × 16 float 会白白占用带宽）
    if (coins > 0) this.coins.instanceMatrix.needsUpdate = true;
    if (stars > 0) this.stars.instanceMatrix.needsUpdate = true;
    if (gems > 0) this.gems.instanceMatrix.needsUpdate = true;
    if (shields > 0) this.shields.instanceMatrix.needsUpdate = true;
    if (magnets > 0) this.magnets.instanceMatrix.needsUpdate = true;
  }
}

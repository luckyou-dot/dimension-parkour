import * as THREE from 'three';
import type { Pickup } from '../gameplay/pickups/PickupManager';

/** 实例化容量：激活 chunk（≤ 16 个）里金币 / 星星的上限 */
const COIN_CAPACITY = 512;
const STAR_CAPACITY = 64;
const COIN_RADIUS = 0.3;
const STAR_RADIUS = 0.48;
/** 自转速度（rad/s）与上下浮动幅度（m） */
const SPIN_SPEED = 3.2;
const BOB_AMPLITUDE = 0.06;

/** 五角星轮廓：外径 1、内径 0.45，位于 XY 平面 */
function createStarGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i += 1) {
    const radius = i % 2 === 0 ? 1 : 0.45;
    const angle = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
}

/**
 * 金币 / 星星外观：两个实例化网格（硬币绕竖轴自转，星星是自转的五角星）。
 * 每帧按拾取物列表重写实例矩阵；已收集的不再绘制。不参与任何判定。
 */
export class PickupView {
  private readonly coins: THREE.InstancedMesh;
  private readonly stars: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();

  constructor(scene: THREE.Scene, clipPlanes: THREE.Plane[]) {
    const coinGeometry = new THREE.CylinderGeometry(COIN_RADIUS, COIN_RADIUS, 0.08, 20).rotateX(
      Math.PI / 2,
    );
    const coinMaterial = new THREE.MeshBasicMaterial({
      color: 0xffd23f,
      clippingPlanes: clipPlanes,
    });
    const starMaterial = new THREE.MeshBasicMaterial({
      color: 0xa8f9ff,
      side: THREE.DoubleSide,
      clippingPlanes: clipPlanes,
    });
    this.coins = new THREE.InstancedMesh(coinGeometry, coinMaterial, COIN_CAPACITY);
    this.stars = new THREE.InstancedMesh(createStarGeometry(), starMaterial, STAR_CAPACITY);
    for (const mesh of [this.coins, this.stars]) {
      mesh.count = 0;
      mesh.frustumCulled = false;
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
      dummy.position.set(centerline(pickup.z) + pickup.x, pickup.y + bob, pickup.z);
      dummy.rotation.set(0, time * SPIN_SPEED + pickup.z * 0.35, 0);
      dummy.scale.setScalar(isStar ? STAR_RADIUS : 1);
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
    this.coins.instanceMatrix.needsUpdate = true;
    this.stars.count = stars;
    this.stars.instanceMatrix.needsUpdate = true;
  }
}

import * as THREE from 'three';
import { CONFIG } from '../app/config';

/**
 * 临时无限赛道（P2）：随玩家推进循环的地面 + 车道分隔虚线 + 横向速度带 + 边轨。
 * P5 起由 chunk 视图替代；这里的尺寸只是表现层参数，玩法数值仍在 app/config.ts。
 */
const TRACK = {
  /** 地面总长（m），足够覆盖相机视距与雾 */
  length: 240,
  /** 玩家身后保留的长度（m） */
  behind: 30,
  dashPeriod: 4,
  dashLength: 1.7,
  dashWidth: 0.1,
  dashCount: 66,
  bandPeriod: 6,
  bandThickness: 0.28,
  bandCount: 44,
  postPeriod: 12,
  postCount: 22,
  postHeight: 0.6,
  railWidth: 0.1,
  railHeight: 0.14,
} as const;

const PALETTE = {
  ground: 0x232b46,
  laneDash: 0xb9c7ee,
  band: 0x2c3557,
  edge: 0x2ee6c8,
} as const;

/**
 * 赛道视图：
 * - 地面与边轨是连续几何，紧跟玩家 z；
 * - 虚线、速度带、边柱按固定周期平铺，每帧把整组吸附到周期倍数上（图案自身重复，看不出跳变）。
 */
export class TrackView {
  private readonly ground: THREE.Mesh;
  private readonly dashes: THREE.InstancedMesh;
  private readonly bands: THREE.InstancedMesh;
  private readonly posts: THREE.InstancedMesh;
  private readonly rails: THREE.InstancedMesh;

  constructor(scene: THREE.Scene) {
    const { trackWidth, laneWidth } = CONFIG.world;
    const dummy = new THREE.Object3D();

    // 地面：单块长平面，纯色不依赖贴图，移动时不会出现接缝
    const groundGeometry = new THREE.PlaneGeometry(trackWidth, TRACK.length);
    groundGeometry.rotateX(-Math.PI / 2);
    this.ground = new THREE.Mesh(
      groundGeometry,
      new THREE.MeshStandardMaterial({ color: PALETTE.ground, roughness: 0.95, metalness: 0 }),
    );

    // 车道分隔虚线：两条分隔线合在一个 InstancedMesh 里，1 次 draw call
    const dashGeometry = new THREE.BoxGeometry(TRACK.dashWidth, 0.02, TRACK.dashLength);
    this.dashes = new THREE.InstancedMesh(
      dashGeometry,
      new THREE.MeshBasicMaterial({ color: PALETTE.laneDash }),
      TRACK.dashCount * 2,
    );
    const dividerX = laneWidth / 2;
    for (let i = 0; i < TRACK.dashCount; i += 1) {
      for (let side = 0; side < 2; side += 1) {
        dummy.position.set(side === 0 ? -dividerX : dividerX, 0.02, i * TRACK.dashPeriod);
        dummy.updateMatrix();
        this.dashes.setMatrixAt(i * 2 + side, dummy.matrix);
      }
    }
    this.finishInstances(this.dashes);

    // 横向速度带：低对比度细条，提供速度参照
    const bandGeometry = new THREE.BoxGeometry(trackWidth - 0.2, 0.012, TRACK.bandThickness);
    this.bands = new THREE.InstancedMesh(
      bandGeometry,
      new THREE.MeshBasicMaterial({ color: PALETTE.band }),
      TRACK.bandCount,
    );
    for (let i = 0; i < TRACK.bandCount; i += 1) {
      dummy.position.set(0, 0.006, i * TRACK.bandPeriod);
      dummy.updateMatrix();
      this.bands.setMatrixAt(i, dummy.matrix);
    }
    this.finishInstances(this.bands);

    // 边柱：两侧对称的短柱，进一步强化速度感与车道边界
    const postGeometry = new THREE.BoxGeometry(0.12, TRACK.postHeight, 0.12);
    this.posts = new THREE.InstancedMesh(
      postGeometry,
      new THREE.MeshBasicMaterial({ color: PALETTE.edge }),
      TRACK.postCount * 2,
    );
    const postX = trackWidth / 2 + 0.06;
    for (let i = 0; i < TRACK.postCount; i += 1) {
      for (let side = 0; side < 2; side += 1) {
        dummy.position.set(side === 0 ? -postX : postX, TRACK.postHeight / 2, i * TRACK.postPeriod);
        dummy.updateMatrix();
        this.posts.setMatrixAt(i * 2 + side, dummy.matrix);
      }
    }
    this.finishInstances(this.posts);

    // 边轨：两根连续长条，标出赛道边界
    const railGeometry = new THREE.BoxGeometry(TRACK.railWidth, TRACK.railHeight, TRACK.length);
    this.rails = new THREE.InstancedMesh(
      railGeometry,
      new THREE.MeshBasicMaterial({ color: PALETTE.edge }),
      2,
    );
    const railX = trackWidth / 2 - TRACK.railWidth / 2;
    const railZ = TRACK.length / 2 - TRACK.behind;
    for (let side = 0; side < 2; side += 1) {
      dummy.position.set(side === 0 ? -railX : railX, TRACK.railHeight / 2, railZ);
      dummy.updateMatrix();
      this.rails.setMatrixAt(side, dummy.matrix);
    }
    this.finishInstances(this.rails);

    scene.add(this.ground, this.dashes, this.bands, this.posts, this.rails);
    this.update(0);
  }

  update(playerZ: number): void {
    const groundCenterZ = playerZ - TRACK.behind + TRACK.length / 2;
    this.ground.position.z = groundCenterZ;
    this.rails.position.z = playerZ;

    // 周期平铺的元素：整组吸附到周期倍数，图案自身重复，玩家看不到切换
    this.dashes.position.z = this.snapBase(playerZ, TRACK.dashPeriod);
    this.bands.position.z = this.snapBase(playerZ, TRACK.bandPeriod);
    this.posts.position.z = this.snapBase(playerZ, TRACK.postPeriod);
  }

  private snapBase(playerZ: number, period: number): number {
    return Math.floor((playerZ - TRACK.behind) / period) * period;
  }

  private finishInstances(mesh: THREE.InstancedMesh): void {
    mesh.instanceMatrix.needsUpdate = true;
    // 实例分布范围远大于几何体本身的包围球，交给视锥剔除会误剔，直接关闭
    mesh.frustumCulled = false;
  }
}

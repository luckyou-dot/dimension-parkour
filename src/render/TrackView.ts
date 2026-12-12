import * as THREE from 'three';
import { CONFIG } from '../app/config';

/**
 * 临时无限赛道（P2/P4）：随玩家推进循环的地面 + 车道分隔虚线 + 横向速度带 + 边轨 / 边柱。
 * P5 起由 chunk 视图替代；这里的尺寸只是表现层参数，玩法数值仍在 app/config.ts。
 */
const TRACK = {
  /** 地面总长（m），足够覆盖相机视距与雾 */
  length: 240,
  /** 玩家身后保留的长度（m） */
  behind: 30,
  /** 地面厚度（m）：2D 侧视时形成画面底部的厚地面带，3D 时能看到地板侧壁 */
  thickness: CONFIG.world.floorThickness,
  /** 地面宽度：赛道 8m + 两侧各 11m 前廊，3D 追尾时填满镜头下方，2D 仍是一条地面带 */
  floorWidth: CONFIG.world.floorWidth,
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
  /** 棋盘格地砖的世界尺寸（m）：视频里的地板是一块块方格 */
  checkerTile: 8,
} as const;

const PALETTE = {
  groundTop: 0x232b46,
  groundSide: 0x141b2e,
  checkerLight: '#232b46',
  checkerDark: '#1b2238',
  laneDash: 0xb9c7ee,
  band: 0x2c3557,
  edge: 0x2ee6c8,
} as const;

/** 程序化棋盘格贴图：不引入外部资源，重复平铺在顶面上 */
function createCheckerTexture(): THREE.CanvasTexture {
  const size = 256;
  const cells = 8;
  const cell = size / cells;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (context !== null) {
    context.fillStyle = PALETTE.checkerLight;
    context.fillRect(0, 0, size, size);
    context.fillStyle = PALETTE.checkerDark;
    for (let y = 0; y < cells; y += 1) {
      for (let x = 0; x < cells; x += 1) {
        if ((x + y) % 2 === 0) context.fillRect(x * cell, y * cell, cell, cell);
      }
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(TRACK.floorWidth / TRACK.checkerTile, TRACK.length / TRACK.checkerTile);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * 赛道视图：
 * - 地面是**有厚度的实体**（顶面亮、侧壁暗），2D 侧视不再是一条虚线；
 * - 地面与边轨是连续几何，紧跟玩家 z；
 * - 虚线、速度带、边柱按固定周期平铺，每帧把整组吸附到周期倍数上（图案自身重复，看不出跳变）。
 *
 * 2D 切片裁剪只作用于车道装饰与障碍（localClipping），地面与走廊场景保持完整，
 * 这样侧视时仍能看到厚地面侧壁与背墙。
 */
export class TrackView {
  private readonly groundBody: THREE.Mesh;
  private readonly groundTop: THREE.Mesh;
  private readonly checkerTexture: THREE.CanvasTexture;
  private readonly dashes: THREE.InstancedMesh;
  private readonly bands: THREE.InstancedMesh;
  private readonly posts: THREE.InstancedMesh;
  private readonly rails: THREE.InstancedMesh;

  constructor(scene: THREE.Scene, clipPlanes: THREE.Plane[]) {
    const { laneWidth } = CONFIG.world;
    const dummy = new THREE.Object3D();

    /** 车道装饰与障碍参与 2D 切片裁剪；地面与体素房间不裁 */
    const clipped = <T extends THREE.Material>(material: T): T => {
      material.clippingPlanes = clipPlanes;
      return material;
    };

    // 地面实体：BoxGeometry 顶面在 y = 0，向下有 thickness 的侧壁。
    // 侧壁用 MeshBasicMaterial 固定为色板里的深蓝，不受光照影响，
    // 保证 2D 底部的地面带与 3D 的地板厚度都读得出来，而不会被灯光压成黑色。
    const bodyGeometry = new THREE.BoxGeometry(TRACK.floorWidth, TRACK.thickness, TRACK.length);
    this.groundBody = new THREE.Mesh(
      bodyGeometry,
      new THREE.MeshBasicMaterial({ color: PALETTE.groundSide }),
    );
    this.groundBody.position.y = -TRACK.thickness / 2;

    // 顶面单独一层：棋盘格贴图 + 比侧壁亮一档，视频里地板是有方格的
    this.checkerTexture = createCheckerTexture();
    const topGeometry = new THREE.PlaneGeometry(TRACK.floorWidth, TRACK.length);
    topGeometry.rotateX(-Math.PI / 2);
    this.groundTop = new THREE.Mesh(
      topGeometry,
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: this.checkerTexture,
        roughness: 0.95,
        metalness: 0,
      }),
    );
    this.groundTop.position.y = 0.001;

    // 车道分隔虚线：两条分隔线合在一个 InstancedMesh 里，1 次 draw call
    const dashGeometry = new THREE.BoxGeometry(TRACK.dashWidth, 0.02, TRACK.dashLength);
    this.dashes = new THREE.InstancedMesh(
      dashGeometry,
      clipped(new THREE.MeshBasicMaterial({ color: PALETTE.laneDash })),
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
    const bandGeometry = new THREE.BoxGeometry(
      CONFIG.world.trackWidth - 0.2,
      0.012,
      TRACK.bandThickness,
    );
    this.bands = new THREE.InstancedMesh(
      bandGeometry,
      clipped(new THREE.MeshBasicMaterial({ color: PALETTE.band })),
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
      clipped(new THREE.MeshBasicMaterial({ color: PALETTE.edge })),
      TRACK.postCount * 2,
    );
    const postX = CONFIG.world.trackWidth / 2 + 0.06;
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
      clipped(new THREE.MeshBasicMaterial({ color: PALETTE.edge })),
      2,
    );
    const railX = CONFIG.world.trackWidth / 2 - TRACK.railWidth / 2;
    const railZ = TRACK.length / 2 - TRACK.behind;
    for (let side = 0; side < 2; side += 1) {
      dummy.position.set(side === 0 ? -railX : railX, TRACK.railHeight / 2, railZ);
      dummy.updateMatrix();
      this.rails.setMatrixAt(side, dummy.matrix);
    }
    this.finishInstances(this.rails);

    scene.add(this.groundBody, this.groundTop, this.dashes, this.bands, this.posts, this.rails);

    this.update(0);
  }

  update(playerZ: number): void {
    const groundCenterZ = playerZ - TRACK.behind + TRACK.length / 2;
    this.groundBody.position.z = groundCenterZ;
    this.groundTop.position.z = groundCenterZ;
    this.rails.position.z = playerZ;
    // 地板跟着玩家平移，棋盘贴图反向滚动，才像世界固定在地上的方格
    this.checkerTexture.offset.y = -(playerZ / TRACK.checkerTile) % 1;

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

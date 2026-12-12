import * as THREE from 'three';
import { CONFIG } from '../app/config';
import { DEBUG_GEOMETRY, type DebugObstacle } from '../app/debugTrack';
import { laneCenterAt } from '../gameplay/LaneSystem';

const COLORS = {
  lowBar: 0xff8a3d,
  pillar: 0xff3b30,
  slow: 0xffd166,
  gap: 0x05070f,
  gapEdge: 0xff3b30,
} as const;

/** 轻障碍 2D 可读性代理的最小可视 z 厚度（m）：避免侧视下退化成小点 / 细线 */
const MIN_PROXY_DEPTH = 0.5;

/**
 * 临时调试轨道视图（P3）：把 DEBUG_OBSTACLES 渲染成低梁 / 立柱 / 断崖标记。
 * 只做可读性占位（红橙色 + 断崖黑面 + 红色边缘），正式障碍外观由 P6 的 ObstacleView 接管。
 * 本文件在 P6 完成后与 debugTrack.ts 一起删除。
 */
export class DebugTrackView {
  private readonly group = new THREE.Group();
  private readonly clipPlanes: THREE.Plane[];
  /** 只在 2D 显示的可读性代理（面朝 -X 的平面；3D 模式整体隐藏） */
  private readonly proxies: THREE.Object3D[] = [];
  /** 只在 3D 显示的真实网格：全宽横梁、侧车道障碍（2D 下由代理替代） */
  private readonly real3dOnly: THREE.Object3D[] = [];

  constructor(scene: THREE.Scene, obstacles: readonly DebugObstacle[], clipPlanes: THREE.Plane[]) {
    this.clipPlanes = clipPlanes;
    for (const obstacle of obstacles) {
      if (obstacle.kind === 'gap') {
        this.addGap(obstacle);
      } else if (obstacle.kind === 'low_bar') {
        this.addLowBar(obstacle);
      } else if (obstacle.kind === 'iron_frame') {
        this.addIronFrame(obstacle);
      } else if (obstacle.kind === 'guardrail') {
        this.addGuardrail(obstacle);
      } else {
        this.addPillar(obstacle);
      }
    }
    this.setView2d(false);
    scene.add(this.group);
  }

  /**
   * 2D / 3D 障碍显示切换：
   * - 2D 用扁平面代理呈现所有障碍的侧视轮廓；A/B/C 三车道的障碍都投影到中央 2D 道，
   *   显示与碰撞一致（2D 锁中道，靠跳跃 / 滑铲通过）；
   * - 3D 用真实几何；全宽横梁与侧车道真实网格在 2D 下隐藏，避免被切片裁成空壳。
   */
  setView2d(value: boolean): void {
    for (const proxy of this.proxies) proxy.visible = value;
    for (const mesh of this.real3dOnly) mesh.visible = !value;
  }

  /** 障碍参与 2D 切片裁剪：侧车道的障碍在 2D 下由代理替代 */
  private clipped<T extends THREE.Material>(material: T): T {
    material.clippingPlanes = this.clipPlanes;
    return material;
  }

  private isSideLane(obstacle: DebugObstacle): boolean {
    return obstacle.lane !== null && laneCenterAt(obstacle.lane) !== 0;
  }

  /**
   * 2D 侧视代理：在切片内侧面 x = sliceHalfWidth - 0.05 放一块朝 -X 的平面，
   * 高度 / z 厚度取障碍的真实轮廓。A/B/C 车道都投影到中央道，代理与 2D 碰撞一致。
   */
  private add2DProxy(obstacle: DebugObstacle, color: number, opacity: number): void {
    let height = 0;
    let centerY = 0;
    switch (obstacle.kind) {
      case 'low_bar':
        height = DEBUG_GEOMETRY.lowBarHeight;
        centerY = DEBUG_GEOMETRY.lowBarBottom + height / 2;
        break;
      case 'pillar':
        height = DEBUG_GEOMETRY.pillarHeight;
        centerY = CONFIG.world.groundY + height / 2;
        break;
      case 'guardrail':
        height = DEBUG_GEOMETRY.guardrailHeight;
        centerY = CONFIG.world.groundY + DEBUG_GEOMETRY.guardrailBottom + height / 2;
        break;
      case 'iron_frame':
        height = DEBUG_GEOMETRY.ironFrameHeight;
        centerY = CONFIG.world.groundY + height / 2;
        break;
      default:
        return;
    }

    const material = new THREE.MeshBasicMaterial({
      color,
      transparent: opacity < 1,
      opacity,
      depthWrite: opacity >= 1,
      side: THREE.FrontSide,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(obstacle.depth, height), material);
    mesh.rotation.y = -Math.PI / 2;
    mesh.position.set(CONFIG.world.sliceHalfWidth - 0.05, centerY, obstacle.z);
    this.proxies.push(mesh);
    this.group.add(mesh);
  }

  /**
   * 轻障碍（护栏杆 / 细铁架）2D 侧视可读性代理：在切片内侧面拼出「低栏 / 细高框」的轮廓，
   * 而不是用真实厚度（≈0.14–0.18m）的窄平面退化成小点 / 细线。
   * parts 为侧视矩形（z 偏移 / z 宽度、y 中心 / y 高度），整组最小可视 z 厚度 ≥ MIN_PROXY_DEPTH。
   * 每块都叠加白色高对比描边，保证 2D 暗背景下清晰可读；仅用于显示，碰撞与投影不变。
   */
  private addLightProxy(
    zCenter: number,
    parts: ReadonlyArray<{ z: number; zSize: number; y: number; ySize: number }>,
    color: number,
  ): void {
    const group = new THREE.Group();
    const x = CONFIG.world.sliceHalfWidth - 0.05;
    const fill = new THREE.MeshBasicMaterial({ color, side: THREE.FrontSide, depthWrite: false });
    const outline = new THREE.LineBasicMaterial({ color: 0xffffff });
    for (const part of parts) {
      const geometry = new THREE.PlaneGeometry(part.zSize, part.ySize);
      const mesh = new THREE.Mesh(geometry, fill);
      mesh.rotation.y = -Math.PI / 2;
      mesh.position.set(x, part.y, zCenter + part.z);
      group.add(mesh);

      const edge = new THREE.LineSegments(new THREE.EdgesGeometry(geometry), outline);
      edge.rotation.y = -Math.PI / 2;
      edge.position.set(x - 0.02, part.y, zCenter + part.z);
      group.add(edge);
    }
    this.proxies.push(group);
    this.group.add(group);
  }

  /** 护栏杆 2D 代理：低栏（横杆 + 两根立柱），覆盖地面 y=0 到栏顶 y≈0.71 */
  private addGuardrailProxy(obstacle: DebugObstacle): void {
    const groundY = CONFIG.world.groundY;
    const railBottom = groundY + DEBUG_GEOMETRY.guardrailBottom;
    const railTop = railBottom + DEBUG_GEOMETRY.guardrailHeight;
    const half = MIN_PROXY_DEPTH / 2;
    const postHalf = 0.05;
    this.addLightProxy(
      obstacle.z,
      [
        // 两根立柱：地面 → 栏顶
        { z: -half + postHalf, zSize: postHalf * 2, y: (groundY + railTop) / 2, ySize: railTop - groundY },
        { z: half - postHalf, zSize: postHalf * 2, y: (groundY + railTop) / 2, ySize: railTop - groundY },
        // 顶部横杆：横跨整组 z 宽度
        { z: 0, zSize: MIN_PROXY_DEPTH, y: (railBottom + railTop) / 2, ySize: railTop - railBottom },
      ],
      COLORS.slow,
    );
  }

  /** 细铁架 2D 代理：细高框架（两根立柱 + 顶部横梁），全高 1.7m */
  private addIronFrameProxy(obstacle: DebugObstacle): void {
    const groundY = CONFIG.world.groundY;
    const top = groundY + DEBUG_GEOMETRY.ironFrameHeight;
    const half = MIN_PROXY_DEPTH / 2;
    const postHalf = 0.05;
    this.addLightProxy(
      obstacle.z,
      [
        { z: -half + postHalf, zSize: postHalf * 2, y: (groundY + top) / 2, ySize: top - groundY },
        { z: half - postHalf, zSize: postHalf * 2, y: (groundY + top) / 2, ySize: top - groundY },
        { z: 0, zSize: MIN_PROXY_DEPTH, y: top - 0.06, ySize: 0.12 },
      ],
      COLORS.slow,
    );
  }

  private addLowBar(obstacle: DebugObstacle): void {    const geometry = new THREE.BoxGeometry(
      CONFIG.world.trackWidth,
      DEBUG_GEOMETRY.lowBarHeight,
      obstacle.depth,
    );
    const material = this.clipped(
      new THREE.MeshStandardMaterial({
        color: COLORS.lowBar,
        emissive: COLORS.gapEdge,
        emissiveIntensity: 0.35,
        roughness: 0.5,
        metalness: 0.1,
      }),
    );
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(0, DEBUG_GEOMETRY.lowBarBottom + DEBUG_GEOMETRY.lowBarHeight / 2, obstacle.z);
    this.group.add(mesh);
    // 全宽横梁在 2D 切片下会被裁掉朝向相机的近面，只剩空壳 → 3D 用真实几何，2D 用不透明代理
    this.real3dOnly.push(mesh);
    this.add2DProxy(obstacle, COLORS.lowBar, 1);
  }

  private addPillar(obstacle: DebugObstacle): void {
    const centerX = obstacle.lane === null ? 0 : laneCenterAt(obstacle.lane);
    const geometry = new THREE.BoxGeometry(
      DEBUG_GEOMETRY.pillarWidth,
      DEBUG_GEOMETRY.pillarHeight,
      obstacle.depth,
    );
    const material = this.clipped(
      new THREE.MeshStandardMaterial({
        color: COLORS.pillar,
        emissive: COLORS.pillar,
        emissiveIntensity: 0.3,
        roughness: 0.45,
        metalness: 0.1,
      }),
    );
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(centerX, CONFIG.world.groundY + DEBUG_GEOMETRY.pillarHeight / 2, obstacle.z);
    this.group.add(mesh);
    if (this.isSideLane(obstacle)) {
      this.real3dOnly.push(mesh);
      this.add2DProxy(obstacle, COLORS.pillar, 1);
    }
  }

  /** 细铁架：窄而高的浅色框架，碰到只减速，不阻挡 */
  private addIronFrame(obstacle: DebugObstacle): void {
    const centerX = obstacle.lane === null ? 0 : laneCenterAt(obstacle.lane);
    const material = this.clipped(
      new THREE.MeshStandardMaterial({
        color: COLORS.slow,
        emissive: COLORS.slow,
        emissiveIntensity: 0.35,
        roughness: 0.35,
        metalness: 0.4,
      }),
    );
    const postGeometry = new THREE.BoxGeometry(
      DEBUG_GEOMETRY.ironFrameWidth,
      DEBUG_GEOMETRY.ironFrameHeight,
      obstacle.depth,
    );
    const post = new THREE.Mesh(postGeometry, material);
    post.position.set(
      centerX,
      CONFIG.world.groundY + DEBUG_GEOMETRY.ironFrameHeight / 2,
      obstacle.z,
    );

    // 顶部横梁，读起来更像「铁架」而不是细柱
    const topGeometry = new THREE.BoxGeometry(0.7, 0.08, obstacle.depth);
    const top = new THREE.Mesh(topGeometry, material);
    top.position.set(
      centerX,
      CONFIG.world.groundY + DEBUG_GEOMETRY.ironFrameHeight - 0.05,
      obstacle.z,
    );

    this.group.add(post, top);
    if (this.isSideLane(obstacle)) {
      this.real3dOnly.push(post, top);
      this.addIronFrameProxy(obstacle);
    }
  }

  /** 车道护栏杆：低横杆 + 两根立柱，碰到只减速；可跳过 */
  private addGuardrail(obstacle: DebugObstacle): void {
    const centerX = obstacle.lane === null ? 0 : laneCenterAt(obstacle.lane);
    const material = this.clipped(
      new THREE.MeshStandardMaterial({
        color: COLORS.slow,
        emissive: COLORS.slow,
        emissiveIntensity: 0.3,
        roughness: 0.4,
        metalness: 0.3,
      }),
    );
    const railGeometry = new THREE.BoxGeometry(
      DEBUG_GEOMETRY.guardrailWidth,
      DEBUG_GEOMETRY.guardrailHeight,
      obstacle.depth,
    );
    const rail = new THREE.Mesh(railGeometry, material);
    rail.position.set(
      centerX,
      CONFIG.world.groundY + DEBUG_GEOMETRY.guardrailBottom + DEBUG_GEOMETRY.guardrailHeight / 2,
      obstacle.z,
    );

    const postGeometry = new THREE.BoxGeometry(0.08, 0.7, 0.08);
    const posts = [-1, 1].map((side) => {
      const post = new THREE.Mesh(postGeometry, material);
      post.position.set(
        centerX + side * (DEBUG_GEOMETRY.guardrailWidth / 2 - 0.1),
        CONFIG.world.groundY + 0.35,
        obstacle.z,
      );
      return post;
    });

    this.group.add(rail, ...posts);
    if (this.isSideLane(obstacle)) {
      this.real3dOnly.push(rail, ...posts);
      this.addGuardrailProxy(obstacle);
    }
  }

  private addGap(obstacle: DebugObstacle): void {
    // 断崖：贴地黑色面遮住赛道地面，玩家掉下去后由地面本身的遮挡表现「坠落」
    const halfDepth = obstacle.depth / 2;
    const holeGeometry = new THREE.PlaneGeometry(CONFIG.world.trackWidth, obstacle.depth);
    holeGeometry.rotateX(-Math.PI / 2);
    const hole = new THREE.Mesh(
      holeGeometry,
      this.clipped(new THREE.MeshBasicMaterial({ color: COLORS.gap, depthWrite: false })),
    );
    hole.position.set(0, 0.03, obstacle.z);
    hole.renderOrder = 1;

    // 前后红色边缘，提示断崖位置
    const edgeGeometry = new THREE.BoxGeometry(CONFIG.world.trackWidth, 0.02, 0.12);
    const edgeMaterial = this.clipped(new THREE.MeshBasicMaterial({ color: COLORS.gapEdge }));
    const edges = [obstacle.z - halfDepth, obstacle.z + halfDepth].map((z) => {
      const edge = new THREE.Mesh(edgeGeometry, edgeMaterial);
      edge.position.set(0, 0.045, z);
      return edge;
    });

    // 2D 正交侧视专用：贴在近侧地板侧壁、朝 -X 的黑色断面 + 红色上沿 / 竖边。
    // 断崖本身是水平地面上的洞，2D 侧视会把它压成一条边；没有这块断面就会出现
    // 「角色掉进看不见的坑」。单面材质朝 -X：2D 相机看得到，3D 追尾在 +X 侧看到背面被剔除。
    const sideX = -CONFIG.world.floorWidth / 2 - 0.04;
    const sideFace = new THREE.Mesh(
      new THREE.PlaneGeometry(obstacle.depth, CONFIG.world.floorThickness),
      new THREE.MeshBasicMaterial({ color: COLORS.gap }),
    );
    sideFace.rotation.y = -Math.PI / 2;
    sideFace.position.set(sideX, -CONFIG.world.floorThickness / 2, obstacle.z);

    const rim = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.08, obstacle.depth),
      new THREE.MeshBasicMaterial({ color: COLORS.gapEdge }),
    );
    rim.position.set(sideX - 0.02, 0.04, obstacle.z);

    const verticalEdgeGeometry = new THREE.BoxGeometry(0.05, CONFIG.world.floorThickness, 0.05);
    const verticalEdges = [obstacle.z - halfDepth, obstacle.z + halfDepth].map((z) => {
      const edge = new THREE.Mesh(
        verticalEdgeGeometry,
        new THREE.MeshBasicMaterial({ color: COLORS.gapEdge }),
      );
      edge.position.set(sideX - 0.02, -CONFIG.world.floorThickness / 2, z);
      return edge;
    });

    this.group.add(hole, ...edges, sideFace, rim, ...verticalEdges);
  }
}

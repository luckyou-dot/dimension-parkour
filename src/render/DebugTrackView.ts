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

/**
 * 临时调试轨道视图（P3）：把 DEBUG_OBSTACLES 渲染成低梁 / 立柱 / 断崖标记。
 * 只做可读性占位（红橙色 + 断崖黑面 + 红色边缘），正式障碍外观由 P6 的 ObstacleView 接管。
 * 本文件在 P6 完成后与 debugTrack.ts 一起删除。
 */
export class DebugTrackView {
  private readonly group = new THREE.Group();

  constructor(scene: THREE.Scene, obstacles: readonly DebugObstacle[]) {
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
    scene.add(this.group);
  }

  private addLowBar(obstacle: DebugObstacle): void {
    const geometry = new THREE.BoxGeometry(
      CONFIG.world.trackWidth,
      DEBUG_GEOMETRY.lowBarHeight,
      obstacle.depth,
    );
    const material = new THREE.MeshStandardMaterial({
      color: COLORS.lowBar,
      emissive: COLORS.gapEdge,
      emissiveIntensity: 0.35,
      roughness: 0.5,
      metalness: 0.1,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(0, DEBUG_GEOMETRY.lowBarBottom + DEBUG_GEOMETRY.lowBarHeight / 2, obstacle.z);
    this.group.add(mesh);
  }

  private addPillar(obstacle: DebugObstacle): void {
    const centerX = obstacle.lane === null ? 0 : laneCenterAt(obstacle.lane);
    const geometry = new THREE.BoxGeometry(
      DEBUG_GEOMETRY.pillarWidth,
      DEBUG_GEOMETRY.pillarHeight,
      obstacle.depth,
    );
    const material = new THREE.MeshStandardMaterial({
      color: COLORS.pillar,
      emissive: COLORS.pillar,
      emissiveIntensity: 0.3,
      roughness: 0.45,
      metalness: 0.1,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(centerX, CONFIG.world.groundY + DEBUG_GEOMETRY.pillarHeight / 2, obstacle.z);
    this.group.add(mesh);
  }

  /** 细铁架：窄而高的浅色框架，碰到只减速，不阻挡 */
  private addIronFrame(obstacle: DebugObstacle): void {
    const centerX = obstacle.lane === null ? 0 : laneCenterAt(obstacle.lane);
    const material = new THREE.MeshStandardMaterial({
      color: COLORS.slow,
      emissive: COLORS.slow,
      emissiveIntensity: 0.35,
      roughness: 0.35,
      metalness: 0.4,
    });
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
  }

  /** 车道护栏杆：低横杆 + 两根立柱，碰到只减速；可跳过 */
  private addGuardrail(obstacle: DebugObstacle): void {
    const centerX = obstacle.lane === null ? 0 : laneCenterAt(obstacle.lane);
    const material = new THREE.MeshStandardMaterial({
      color: COLORS.slow,
      emissive: COLORS.slow,
      emissiveIntensity: 0.3,
      roughness: 0.4,
      metalness: 0.3,
    });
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
  }

  private addGap(obstacle: DebugObstacle): void {
    // 断崖：贴地黑色面遮住赛道地面，玩家掉下去后由地面本身的遮挡表现「坠落」
    const halfDepth = obstacle.depth / 2;
    const holeGeometry = new THREE.PlaneGeometry(CONFIG.world.trackWidth, obstacle.depth);
    holeGeometry.rotateX(-Math.PI / 2);
    const hole = new THREE.Mesh(
      holeGeometry,
      new THREE.MeshBasicMaterial({ color: COLORS.gap, depthWrite: false }),
    );
    hole.position.set(0, 0.03, obstacle.z);
    hole.renderOrder = 1;

    // 前后红色边缘，提示断崖位置
    const edgeGeometry = new THREE.BoxGeometry(CONFIG.world.trackWidth, 0.02, 0.12);
    const edgeMaterial = new THREE.MeshBasicMaterial({ color: COLORS.gapEdge });
    const edges = [obstacle.z - halfDepth, obstacle.z + halfDepth].map((z) => {
      const edge = new THREE.Mesh(edgeGeometry, edgeMaterial);
      edge.position.set(0, 0.045, z);
      return edge;
    });

    this.group.add(hole, ...edges);
  }
}

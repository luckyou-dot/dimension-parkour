import * as THREE from 'three';
import { CONFIG } from '../app/config';

/**
 * P4 复审后的最小「体素房间」场景层：
 * - 一整面由 1.55m 方块组成的背墙，方块在 x 方向分 3 层错落，透视下产生真实厚度；
 * - 深色底板、顶部横梁、近侧低栏 / 悬浮块、远处凸出的平台；
 * - 全部是表现层几何：不进入碰撞、不参与玩法判定。
 *
 * 参考视频里的世界是一整面有厚度的 3D 体素墙，镜头在侧视与 3/4 环绕之间旋转时，
 * 墙面始终填满画面。这里用固定在世界 z 上的 2000m 墙面覆盖 P4/P5 验证距离；
 * P5 的主题化 chunk 场景会替换 / 扩展它。
 */
const ROOM = {
  /** 从角色身后 30m 铺到前方 2000m：覆盖 P4 冒烟与常规试玩，P5 由 chunk 接管 */
  startZ: -30,
  length: 2030,
  wallInnerX: 4.6,
  /** 方块边长与网格间距（留 10cm 缝） */
  block: 1.9,
  cellZ: 2.0,
  rowHeight: 2.0,
  rows: 5,
  /** 3 层深度，每层 0.8m：透视下墙面有凹凸 */
  layers: 3,
  layerStep: 0.8,
  fill: 0.9,
  backingX: 8.4,
  ceilingY: 10.25,
  ceilingPeriod: 12,
  ceilingHeight: 0.4,
  ceilingDepth: 0.55,
  /** 近侧前景：低栏（在画面底部形成剪影） */
  curbX: -5.72,
  curbPeriod: 20,
  curbLength: 5.5,
  curbHeight: 0.34,
  /** 远侧凸出的平台：在背墙前、赛道外，增加中景层次 */
  ledgeX: 4.35,
  ledgePeriod: 22,
  /** 地面近侧边缘的霓虹线（x = 地面半宽 − 0.03） */
  edgeLineX: -CONFIG.world.floorWidth / 2 + 0.03,
  edgeLineY: 0.03,
} as const;

const PALETTE = {
  /** 体素墙三档蓝灰，按层 / 行混合，透视下自然分层 */
  wallShades: [0x4a6690, 0x5c7cab, 0x3a5175],
  backing: 0x16213a,
  ceiling: 0x22304f,
  silhouette: 0x0b1220,
  edgeLine: 0x2ee6c8,
  wallBaseLine: 0x1f9e8b,
} as const;

/** 黄金比例散列：不引入随机源，每次启动的布局一致 */
function hash(index: number, seed: number): number {
  const value = (index + 1) * seed;
  return value - Math.floor(value);
}

/**
 * 体素房间视图：所有几何固定在世界 z 上，玩家前进时自然掠过。
 * 不参与碰撞，P5 由主题化 ChunkView 替换。
 */
export class CorridorView {
  constructor(scene: THREE.Scene) {
    scene.add(this.buildBacking(), this.buildWall(), ...this.buildDressing());
  }

  /** 深色底板：方块缝隙与墙面缺口后面不是纯背景色 */
  private buildBacking(): THREE.Mesh {
    const geometry = new THREE.BoxGeometry(0.3, ROOM.ceilingY + 0.6, ROOM.length);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: PALETTE.backing }));
    mesh.position.set(ROOM.backingX, (ROOM.ceilingY + 0.6) / 2, ROOM.startZ + ROOM.length / 2);
    return mesh;
  }

  /** 体素背墙：3 个 InstancedMesh（三档蓝色），每块在 x 方向随机落一层 */
  private buildWall(): THREE.Group {
    const group = new THREE.Group();
    const columns = Math.ceil(ROOM.length / ROOM.cellZ);
    const blocksByShade: Array<Array<{ x: number; y: number; z: number; scale: number }>> = [
      [],
      [],
      [],
    ];

    for (let col = 0; col < columns; col += 1) {
      for (let row = 0; row < ROOM.rows; row += 1) {
        const seed = col * 17 + row * 31;
        // 20% 的格子留空，形成视频里那种深色窗洞；底部一排保持更完整
        const filled = row === 0 || hash(seed, 0.61803398875) < ROOM.fill;
        if (!filled) continue;

        const layer = Math.floor(hash(seed, 0.75487766625) * ROOM.layers);
        const shade = (layer + Math.floor(hash(seed, 0.41421356237) * 3)) % 3;
        const z = ROOM.startZ + col * ROOM.cellZ + ROOM.cellZ / 2;
        const y = row * ROOM.rowHeight + ROOM.rowHeight / 2;
        const scale = 0.94 + hash(seed, 0.31830988618) * 0.1;
        const x = ROOM.wallInnerX + ROOM.block / 2 + layer * ROOM.layerStep;
        blocksByShade[shade]?.push({ x, y, z, scale });
      }
    }

    const geometry = new THREE.BoxGeometry(ROOM.block, ROOM.block, ROOM.block);
    for (let i = 0; i < 3; i += 1) {
      const instances = blocksByShade[i] ?? [];
      const color = PALETTE.wallShades[i] ?? PALETTE.wallShades[0];
      const material = new THREE.MeshStandardMaterial({
        color,
        roughness: 0.85,
        metalness: 0.05,
      });
      const mesh = new THREE.InstancedMesh(geometry, material, instances.length);
      const dummy = new THREE.Object3D();
      for (let j = 0; j < instances.length; j += 1) {
        const block = instances[j];
        if (block === undefined) continue;
        dummy.position.set(block.x, block.y, block.z);
        dummy.scale.setScalar(block.scale);
        dummy.updateMatrix();
        mesh.setMatrixAt(j, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.frustumCulled = false;
      group.add(mesh);
    }

    return group;
  }

  /** 顶部横梁、近侧低栏 / 悬浮块、远侧平台、地面与墙脚霓虹线 */
  private buildDressing(): THREE.Object3D[] {
    const result: THREE.Object3D[] = [];

    // 顶部横梁：每 12m 一根，填住 3D 画面的最上方
    const ceilings = new THREE.InstancedMesh(
      new THREE.BoxGeometry(9.6, ROOM.ceilingHeight, ROOM.ceilingDepth),
      new THREE.MeshStandardMaterial({ color: PALETTE.ceiling, roughness: 0.9, metalness: 0 }),
      Math.ceil(ROOM.length / ROOM.ceilingPeriod),
    );
    const dummy = new THREE.Object3D();
    for (let i = 0; i < ceilings.count; i += 1) {
      dummy.position.set(0, ROOM.ceilingY, ROOM.startZ + i * ROOM.ceilingPeriod);
      dummy.updateMatrix();
      ceilings.setMatrixAt(i, dummy.matrix);
    }
    ceilings.instanceMatrix.needsUpdate = true;
    ceilings.frustumCulled = false;
    result.push(ceilings);

    // 近侧低栏：分段长条，2D 中从脚前掠过，作为前景剪影与速度参照
    const curbCount = Math.ceil(ROOM.length / ROOM.curbPeriod);
    const curbs = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.14, ROOM.curbHeight, ROOM.curbLength),
      new THREE.MeshBasicMaterial({ color: PALETTE.silhouette }),
      curbCount,
    );
    for (let i = 0; i < curbCount; i += 1) {
      dummy.position.set(
        ROOM.curbX,
        CONFIG.world.groundY + ROOM.curbHeight / 2,
        ROOM.startZ + i * ROOM.curbPeriod,
      );
      dummy.updateMatrix();
      curbs.setMatrixAt(i, dummy.matrix);
    }
    curbs.instanceMatrix.needsUpdate = true;
    curbs.frustumCulled = false;
    result.push(curbs);

    // 远侧凸出平台：在背墙前、赛道外，3D 视角里形成中景层次
    const ledgeCount = Math.ceil(ROOM.length / ROOM.ledgePeriod);
    const ledges = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.3, 0.5, 2.4),
      new THREE.MeshStandardMaterial({
        color: PALETTE.wallShades[1],
        roughness: 0.85,
        metalness: 0,
      }),
      ledgeCount,
    );
    for (let i = 0; i < ledgeCount; i += 1) {
      dummy.position.set(
        ROOM.ledgeX,
        2.6 + hash(i, 0.7548) * 2.2,
        ROOM.startZ + i * ROOM.ledgePeriod,
      );
      dummy.scale.set(1, 1, 0.8 + hash(i, 0.4142) * 0.6);
      dummy.updateMatrix();
      ledges.setMatrixAt(i, dummy.matrix);
    }
    ledges.instanceMatrix.needsUpdate = true;
    ledges.frustumCulled = false;
    result.push(ledges);

    // 地面近侧边缘与墙脚的霓虹线：2D 中勾出地面带边界
    const edgeLine = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.05, ROOM.length),
      new THREE.MeshBasicMaterial({ color: PALETTE.edgeLine }),
    );
    edgeLine.position.set(ROOM.edgeLineX, ROOM.edgeLineY, ROOM.startZ + ROOM.length / 2);
    result.push(edgeLine);

    const baseLine = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.06, ROOM.length),
      new THREE.MeshBasicMaterial({ color: PALETTE.wallBaseLine }),
    );
    baseLine.position.set(ROOM.wallInnerX - 0.03, 0.04, ROOM.startZ + ROOM.length / 2);
    result.push(baseLine);

    return result;
  }
}

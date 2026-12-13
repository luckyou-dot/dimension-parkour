import * as THREE from 'three';
import { CONFIG } from '../app/config';
import type { ChunkRuntime } from '../gameplay/chunks/ChunkRuntime';
import { ObstacleVisualFactory, type ObstacleVisual } from './ObstacleVisual';

/** 渲染槽位数：覆盖「身后 40m + 前方 190m」内最短 20m 的 chunk（最多 12 个），留余量 */
const SLOT_COUNT = 16;
const SEGMENTS = Math.ceil(CONFIG.chunk.maxLength / CONFIG.chunk.sampleStep);
const ROWS = SEGMENTS + 1;

const DASH_PERIOD = 4;
const BAND_PERIOD = 6;
const POST_PERIOD = 12;
const MAX_DASHES = Math.ceil(CONFIG.chunk.maxLength / DASH_PERIOD) * 2 + 2;
const MAX_BANDS = Math.ceil(CONFIG.chunk.maxLength / BAND_PERIOD) + 2;
const MAX_POSTS = Math.ceil(CONFIG.chunk.maxLength / POST_PERIOD) * 2 + 2;

const COLORS = {
  floorTop: 0x1a2440,
  floorSide: 0x0b1124,
  dash: 0x58e6ff,
  band: 0x2c3d6b,
  rail: 0x3aa0d8,
  post: 0x7af0ff,
} as const;

interface Slot {
  readonly group: THREE.Group;
  readonly top: THREE.BufferGeometry;
  readonly nearWall: THREE.BufferGeometry;
  readonly farWall: THREE.BufferGeometry;
  readonly railA: THREE.BufferGeometry;
  readonly railB: THREE.BufferGeometry;
  readonly dashes: THREE.InstancedMesh;
  readonly bands: THREE.InstancedMesh;
  readonly posts: THREE.InstancedMesh;
  readonly obstacleRoot: THREE.Group;
  visuals: ObstacleVisual[];
  /** 当前占用该槽位的 chunk 序号；-1 表示空闲 */
  chunkIndex: number;
}

/**
 * chunk 场景视图（P5 第一段，占位外观）：按 `chunk.index % SLOT_COUNT` 复用槽位，
 * 每个槽位是一段沿中心线铺设的路面 ribbon（顶面 + 两侧地板侧壁 + 两条边线）
 * 加实例化的车道虚线 / 速度带 / 边柱；障碍由 `ObstacleVisualFactory` 创建。
 *
 * 路面用固定顶点数的缓冲区按 chunk 重写（不分配新几何体）；跨 chunk 的装饰按**绝对 z**
 * 的周期摆放，相邻 chunk 在边界处斜率相同，所以路面与装饰都无缝衔接。
 * 主题化外观、远景与路面细节在 P5 第二段补。
 */
export class ChunkView {
  private readonly root = new THREE.Group();
  private readonly factory: ObstacleVisualFactory;
  private readonly slots: Slot[] = [];
  private readonly dummy = new THREE.Object3D();
  private revision = -1;
  private view2d = false;

  constructor(scene: THREE.Scene, clipPlanes: THREE.Plane[]) {
    this.factory = new ObstacleVisualFactory(clipPlanes);

    const floorTop = new THREE.MeshStandardMaterial({
      color: COLORS.floorTop,
      roughness: 0.9,
      metalness: 0,
    });
    const floorSide = new THREE.MeshBasicMaterial({
      color: COLORS.floorSide,
      side: THREE.DoubleSide,
    });
    const overlay = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
    const dash = new THREE.MeshBasicMaterial({ color: COLORS.dash, ...overlay });
    const band = new THREE.MeshBasicMaterial({ color: COLORS.band, ...overlay });
    const rail = new THREE.MeshBasicMaterial({
      color: COLORS.rail,
      side: THREE.DoubleSide,
      ...overlay,
    });
    const post = new THREE.MeshBasicMaterial({ color: COLORS.post, clippingPlanes: clipPlanes });
    const box = new THREE.BoxGeometry(1, 1, 1);

    for (let i = 0; i < SLOT_COUNT; i += 1) {
      const group = new THREE.Group();
      group.visible = false;

      const top = createStripGeometry(true);
      const nearWall = createStripGeometry(false);
      const farWall = createStripGeometry(false);
      const railA = createStripGeometry(false);
      const railB = createStripGeometry(false);
      group.add(
        meshOf(top, floorTop),
        meshOf(nearWall, floorSide),
        meshOf(farWall, floorSide),
        meshOf(railA, rail),
        meshOf(railB, rail),
      );

      const dashes = instanced(box, dash, MAX_DASHES);
      const bands = instanced(box, band, MAX_BANDS);
      const posts = instanced(box, post, MAX_POSTS);
      group.add(dashes, bands, posts);

      const obstacleRoot = new THREE.Group();
      group.add(obstacleRoot);

      this.root.add(group);
      this.slots.push({
        group,
        top,
        nearWall,
        farWall,
        railA,
        railB,
        dashes,
        bands,
        posts,
        obstacleRoot,
        visuals: [],
        chunkIndex: -1,
      });
    }

    scene.add(this.root);
  }

  /** chunk 集合变化时（`spawner.revision` 变化）重建对应槽位 */
  sync(chunks: readonly ChunkRuntime[], revision: number): void {
    if (revision === this.revision) return;
    this.revision = revision;

    for (const slot of this.slots) slot.group.visible = false;
    for (const chunk of chunks) {
      const slot = this.slots[chunk.index % SLOT_COUNT];
      if (slot === undefined) continue;
      if (slot.chunkIndex !== chunk.index) this.assign(slot, chunk);
      slot.group.visible = true;
    }
  }

  setView2d(value: boolean): void {
    this.view2d = value;
    for (const slot of this.slots) {
      for (const visual of slot.visuals) visual.setView2d(value);
    }
  }

  private assign(slot: Slot, chunk: ChunkRuntime): void {
    slot.chunkIndex = chunk.index;
    slot.visuals = [];
    slot.obstacleRoot.clear();

    const half = CONFIG.world.floorWidth / 2;
    const groundY = CONFIG.world.groundY;
    const bottomY = groundY - CONFIG.world.floorThickness;
    updateStrip(slot.top, chunk, half, groundY, -half, groundY);
    updateStrip(slot.nearWall, chunk, -half, groundY, -half, bottomY);
    updateStrip(slot.farWall, chunk, half, groundY, half, bottomY);
    const railOffset = CONFIG.world.trackWidth / 2 - 0.05;
    updateStrip(slot.railA, chunk, railOffset + 0.05, 0.02, railOffset - 0.05, 0.02);
    updateStrip(slot.railB, chunk, -railOffset + 0.05, 0.02, -railOffset - 0.05, 0.02);

    const laneHalf = CONFIG.world.laneWidth / 2;
    this.fillAlong(slot.dashes, chunk, DASH_PERIOD, [laneHalf, -laneHalf], 0.02, 0.12, 0.02, 1.6);
    this.fillAlong(slot.bands, chunk, BAND_PERIOD, [0], 0.012, CONFIG.world.trackWidth, 0.02, 0.35);
    const postOffset = CONFIG.world.trackWidth / 2 + 0.06;
    this.fillAlong(slot.posts, chunk, POST_PERIOD, [postOffset, -postOffset], 0.25, 0.12, 0.5, 0.12);

    for (const obstacle of chunk.obstacles) {
      const visual = this.factory.create({
        kind: obstacle.kind,
        lane: obstacle.lane,
        depth: obstacle.depth,
      });
      // 障碍放在「中心线 + 车道偏移」处并绕 Y 旋转中心线切线角，碰撞中心与显示严格对齐
      visual.root.position.set(chunk.centerX(obstacle.z), 0, obstacle.z);
      visual.root.rotation.y = Math.atan(chunk.slopeAt(obstacle.z));
      visual.setView2d(this.view2d);
      slot.obstacleRoot.add(visual.root);
      slot.visuals.push(visual);
    }
  }

  /** 沿中心线按绝对 z 周期摆放实例：每个实例在 (中心线 + 横向偏移) 处、朝向取切线方向 */
  private fillAlong(
    mesh: THREE.InstancedMesh,
    chunk: ChunkRuntime,
    period: number,
    offsets: readonly number[],
    y: number,
    sizeX: number,
    sizeY: number,
    sizeZ: number,
  ): void {
    const capacity = mesh.instanceMatrix.count;
    const dummy = this.dummy;
    dummy.scale.set(sizeX, sizeY, sizeZ);
    let count = 0;
    for (
      let z = Math.ceil(chunk.startZ / period) * period;
      z < chunk.endZ && count < capacity;
      z += period
    ) {
      const yaw = Math.atan(chunk.slopeAt(z));
      const centerX = chunk.centerX(z);
      for (const offset of offsets) {
        if (count >= capacity) break;
        dummy.position.set(centerX + offset * Math.cos(yaw), y, z - offset * Math.sin(yaw));
        dummy.rotation.y = yaw;
        dummy.updateMatrix();
        mesh.setMatrixAt(count, dummy.matrix);
        count += 1;
      }
    }
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
  }
}

/** 固定顶点数的条带（ROWS × 2 个顶点）；几何体随 chunk 重写，不重新分配 */
function createStripGeometry(withNormals: boolean): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ROWS * 2 * 3), 3));
  if (withNormals) {
    const normals = new Float32Array(ROWS * 2 * 3);
    for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  }
  const indices: number[] = [];
  for (let i = 0; i < SEGMENTS; i += 1) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, c, b, d, c);
  }
  geometry.setIndex(indices);
  return geometry;
}

/**
 * 按 chunk 的中心线重写条带：每一行在 z 处取中心点与切线，
 * 两个顶点分别落在「横向偏移 A / B」上（垂直于切线的法向偏移，保证等宽）。
 */
function updateStrip(
  geometry: THREE.BufferGeometry,
  chunk: ChunkRuntime,
  offsetA: number,
  yA: number,
  offsetB: number,
  yB: number,
): void {
  const attribute = geometry.getAttribute('position') as THREE.BufferAttribute;
  const positions = attribute.array as Float32Array;
  for (let row = 0; row < ROWS; row += 1) {
    const z = chunk.startZ + ((chunk.endZ - chunk.startZ) * row) / SEGMENTS;
    const centerX = chunk.centerX(z);
    const slope = chunk.slopeAt(z);
    const inv = 1 / Math.sqrt(1 + slope * slope);
    const nx = inv;
    const nz = -slope * inv;
    const base = row * 6;
    positions[base] = centerX + offsetA * nx;
    positions[base + 1] = yA;
    positions[base + 2] = z + offsetA * nz;
    positions[base + 3] = centerX + offsetB * nx;
    positions[base + 4] = yB;
    positions[base + 5] = z + offsetB * nz;
  }
  attribute.needsUpdate = true;
}

function meshOf(geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  // 顶点每帧可能随 chunk 重写，包围球不维护
  mesh.frustumCulled = false;
  return mesh;
}

function instanced(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  capacity: number,
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.count = 0;
  mesh.frustumCulled = false;
  return mesh;
}

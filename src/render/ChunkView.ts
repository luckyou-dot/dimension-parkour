import * as THREE from 'three';
import { CONFIG } from '../app/config';
import { createRng, randomRange } from '../core/rng';
import type { ChunkRuntime } from '../gameplay/chunks/ChunkRuntime';
import type { TrackMaterials } from './ThemeManager';
import { ObstacleViewFactory, type ObstacleView } from './ObstacleView';
import { themeAt } from './themes';
import { createChevronGeometry } from './themes/geometry';
import type { ThemeDefinition } from './themes/types';

/**
 * 渲染槽位数：必须不小于任意时刻可能同时激活的 chunk 数，否则两个 chunk 会落到同一个
 * 槽位（`index % SLOT_COUNT` 冲突），后 sync 的那个会把前一个的障碍和路面覆盖掉。
 * 存活范围 = 前方 `chunk.lookAheadDistance` + 身后 `chunk.recycleBehindDistance`，最短 chunk
 * 是 `chunk.minLength`；再加 2 段余量（进场段 / 喘息段等内置 chunk 更短）。
 */
const SLOT_COUNT =
  Math.ceil(
    (CONFIG.chunk.lookAheadDistance + CONFIG.chunk.recycleBehindDistance) /
      CONFIG.chunk.minLength,
  ) + 2;
const SEGMENTS = Math.ceil(CONFIG.chunk.maxLength / CONFIG.chunk.sampleStep);
const ROWS = SEGMENTS + 1;

const DASH_PERIOD = 3;
const BAND_PERIOD = 6;
const POST_PERIOD = 12;
const MAX_DASHES = Math.ceil(CONFIG.chunk.maxLength / DASH_PERIOD) * 2 + 2;
const MAX_BANDS = Math.ceil(CONFIG.chunk.maxLength / BAND_PERIOD) + 2;
const MAX_POSTS = Math.ceil(CONFIG.chunk.maxLength / POST_PERIOD) * 2 + 2;

/**
 * 路侧元素：沿绝对 z 每 10m 一个槽位、两侧各一个；|offset| 始终 ≥ 10m。
 * 3D 相机水平半视角约 41°，元素进入画面边缘时距相机约 offset / 0.87：
 * 5.2m 时只有约 6m（贴脸、占满画面边缘），10m 起约 11.5m，尖塔 / 树只占画面高度的一半左右。
 * 仍不进入 |x| < 2 的中央切片；最远 13m + 元素半径仍在 30m 宽的地板内。
 */
const ROAD_PERIOD = 10;
const ROAD_MIN_OFFSET = 10;
const ROAD_MAX_OFFSET = 13;
const ROAD_SKIP = 0.25;
const ROAD_MIN_SCALE = 0.8;
const ROAD_MAX_SCALE = 1.25;
const MAX_ROADSIDE = Math.ceil(CONFIG.chunk.maxLength / ROAD_PERIOD) * 2;
/**
 * 近景低矮元素（花丛 / 草丛 / 栅栏 / 蘑菇）：比路侧更靠近赛道（|offset| 6.2–8.8m），
 * 每 6m 一个槽位、两侧各一个；只属表现层（不进碰撞、不占 |x| < 2，2D 下与路侧一起隐藏）。
 */
const FG_PERIOD = 6;
const FG_MIN_OFFSET = 6.2;
const FG_MAX_OFFSET = 8.8;
const FG_SKIP = 0.32;
const FG_MIN_SCALE = 0.78;
const FG_MAX_SCALE = 1.2;
const MAX_FOREGROUND = Math.ceil(CONFIG.chunk.maxLength / FG_PERIOD) * 2;
/** 路面细节贴图沿 z 的重复长度（m）：UV 的 v 取绝对 z / SURFACE_TILE，跨 chunk 无缝 */
const SURFACE_TILE = 30;

interface Slot {
  readonly group: THREE.Group;
  readonly top: THREE.BufferGeometry;
  readonly nearWall: THREE.BufferGeometry;
  readonly farWall: THREE.BufferGeometry;
  readonly railA: THREE.BufferGeometry;
  readonly railB: THREE.BufferGeometry;
  readonly surface: THREE.BufferGeometry;
  readonly surfaceMesh: THREE.Mesh;
  readonly dashes: THREE.InstancedMesh;
  readonly bands: THREE.InstancedMesh;
  readonly posts: THREE.InstancedMesh;
  /** 每类路侧元素一个实例化网格（几何 / 材质随 chunk 所属主题切换） */
  readonly roadside: readonly THREE.InstancedMesh[];
  /** 每类近景低矮元素一个实例化网格 */
  readonly foreground: readonly THREE.InstancedMesh[];
  readonly obstacleRoot: THREE.Group;
  visuals: ObstacleView[];
  /** 当前占用该槽位的 chunk 序号；-1 表示空闲 */
  chunkIndex: number;
}

/**
 * chunk 场景视图：按 `chunk.index % SLOT_COUNT` 复用槽位，冲突时线性探查到空闲槽位；
 * 每个槽位是一段沿中心线铺设的路面 ribbon（顶面 + 两侧地板侧壁 + 两条边线 + 路面细节 overlay）
 * 加实例化的车道虚线 / 速度带 / 边柱 / 路侧元素；障碍由 `ObstacleViewFactory` 创建。
 *
 * 路面用固定顶点数的缓冲区按 chunk 重写（不分配新几何体）；跨 chunk 的装饰按**绝对 z**
 * 的周期摆放，相邻 chunk 在边界处斜率相同，所以路面与装饰都无缝衔接。
 *
 * 主题（P5 第二段 → 2026-12-17 收敛为单一主题「纸雕白昼」）：
 * - 共享调色板材质（`TrackMaterials`）由 ThemeManager 持有；
 * - 路侧元素与路面细节取 `themeAt(0)`（纸雕白昼），按绝对 z 周期摆放；
 * - 路侧只属表现层：不进碰撞、不占用 |x| < 2，2D 切片视图下整体隐藏。
 */
export class ChunkView {
  private readonly root = new THREE.Group();
  private readonly factory: ObstacleViewFactory;
  private readonly slots: Slot[] = [];
  private readonly dummy = new THREE.Object3D();
  private revision = -1;
  private view2d = false;

  constructor(scene: THREE.Scene, clipPlanes: THREE.Plane[], track: TrackMaterials) {
    this.factory = new ObstacleViewFactory(clipPlanes);

    const box = new THREE.BoxGeometry(1, 1, 1);
    const firstTheme = themeAt(0);

    for (let i = 0; i < SLOT_COUNT; i += 1) {
      const group = new THREE.Group();
      group.visible = false;

      const top = createStripGeometry(true);
      const nearWall = createStripGeometry(false);
      const farWall = createStripGeometry(false);
      const railA = createStripGeometry(false);
      const railB = createStripGeometry(false);
      const surface = createStripGeometry(false, true);
      const surfaceMesh = meshOf(surface, firstTheme.surface);
      // 实时阴影（P7 画质升级）：路面积木接收阴影，路侧元素 / 边柱投射阴影
      const topMesh = meshOf(top, track.floorTop);
      topMesh.receiveShadow = true;
      group.add(
        topMesh,
        meshOf(nearWall, track.floorSide),
        meshOf(farWall, track.floorSide),
        meshOf(railA, track.rail),
        meshOf(railB, track.rail),
        surfaceMesh,
      );

      const dashes = instanced(box, track.dash, MAX_DASHES);
      // 速度带改为纸雕 V 形箭头（指向跑动方向 +Z），比横向条带更有速度感
      const bands = instanced(createChevronGeometry(), track.band, MAX_BANDS);
      const posts = instanced(box, track.post, MAX_POSTS);
      posts.castShadow = true;
      const roadside = firstTheme.roadside.map((element) => {
        const mesh = instanced(element.geometry, element.material, MAX_ROADSIDE);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        return mesh;
      });
      const foreground = firstTheme.foreground.map((element) => {
        const mesh = instanced(element.geometry, element.material, MAX_FOREGROUND);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        return mesh;
      });
      group.add(dashes, bands, posts, ...roadside, ...foreground);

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
        surface,
        surfaceMesh,
        dashes,
        bands,
        posts,
        roadside,
        foreground,
        obstacleRoot,
        visuals: [],
        chunkIndex: -1,
      });
    }

    scene.add(this.root);
  }

  /**
   * chunk 集合变化时（`spawner.revision` 变化）按差异更新槽位：
   * 不再「先全部隐藏、再逐个打开」——那会在每次生成 / 回收的那一帧把在场障碍整屏闪掉，
   * 而且槽位不够时后 sync 的 chunk 会覆盖前一个（障碍与路面一起消失）。
   * 这里只隐藏真正被回收的旧槽位，重复 chunk 不会重写。
   * 返回本次被隐藏 / 重写的槽位数（正常为 0；> 0 说明有旧 chunk 被回收）。
   */
  sync(chunks: readonly ChunkRuntime[], revision: number): number {
    if (revision === this.revision) return 0;
    this.revision = revision;

    // 当前帧占用表：槽位 → 本帧的 chunk；同槽位冲突时保留较靠前（贴近玩家）的 chunk
    const occupied = new Map<number, ChunkRuntime>();
    for (const chunk of chunks) {
      let slot = chunk.index % this.slots.length;
      let guard = 0;
      // 冲突时线性探查到空闲槽位；槽位表不小于最大同时激活数，正常不会探测失败
      while (occupied.has(slot) && guard < this.slots.length) {
        slot = (slot + 1) % this.slots.length;
        guard += 1;
      }
      if (guard >= this.slots.length) continue;
      occupied.set(slot, chunk);
    }

    let hidden = 0;
    for (let i = 0; i < this.slots.length; i += 1) {
      const slot = this.slots[i];
      if (slot === undefined) continue;
      const chunk = occupied.get(i);
      if (chunk === undefined) {
        if (slot.chunkIndex !== -1) {
          slot.group.visible = false;
          slot.chunkIndex = -1;
          hidden += 1;
        }
        continue;
      }
      if (slot.chunkIndex !== chunk.index) {
        if (slot.chunkIndex !== -1) hidden += 1;
        this.assign(slot, chunk);
      }
      slot.group.visible = true;
    }
    return hidden;
  }

  setView2d(value: boolean): void {
    // App 每帧都会调用；只有真正切换视图时才遍历槽位（避免逐帧重复设置可见性 / 触发动效复位）
    if (value === this.view2d) return;
    this.view2d = value;
    for (const slot of this.slots) {
      for (const visual of slot.visuals) visual.setView2d(value);
      for (const mesh of slot.roadside) mesh.visible = !value;
      for (const mesh of slot.foreground) mesh.visible = !value;
    }
  }

  /** 每帧同步动态障碍的外观（激光 / 摆锤 / 移动块 / 崩塌平台）；time 是玩法世界时间（s） */
  update(time: number): void {
    for (const slot of this.slots) {
      for (const visual of slot.visuals) visual.update(time);
    }
  }

  private assign(slot: Slot, chunk: ChunkRuntime): void {
    slot.chunkIndex = chunk.index;
    slot.visuals = [];
    slot.obstacleRoot.clear();

    const theme = themeAt(0);

    const half = CONFIG.world.floorWidth / 2;
    const groundY = CONFIG.world.groundY;
    const bottomY = groundY - CONFIG.world.floorThickness;
    updateStrip(slot.top, chunk, half, groundY, -half, groundY);
    updateStrip(slot.nearWall, chunk, -half, groundY, -half, bottomY);
    updateStrip(slot.farWall, chunk, half, groundY, half, bottomY);
    const railOffset = CONFIG.world.trackWidth / 2 - 0.05;
    updateStrip(slot.railA, chunk, railOffset + 0.05, 0.02, railOffset - 0.05, 0.02);
    updateStrip(slot.railB, chunk, -railOffset + 0.05, 0.02, -railOffset - 0.05, 0.02);
    // 路面细节：贴在顶面之上、虚线 / 速度带之下（polygonOffset 层级更低，对比度让给玩法提示）
    updateStrip(slot.surface, chunk, half, groundY + 0.006, -half, groundY + 0.006);
    slot.surfaceMesh.material = theme.surface;

    const laneHalf = CONFIG.world.laneWidth / 2;
    this.fillAlong(slot.dashes, chunk, DASH_PERIOD, [laneHalf, -laneHalf], 0.02, 0.12, 0.02, 1.6);
    // 纸雕箭头速度带：横跨赛道 86%、长 1.3m（几何是单位 V 形，按实例缩放）
    this.fillAlong(slot.bands, chunk, BAND_PERIOD, [0], 0.012, CONFIG.world.trackWidth * 0.86, 0.02, 1.3);
    const postOffset = CONFIG.world.trackWidth / 2 + 0.06;
    this.fillAlong(
      slot.posts,
      chunk,
      POST_PERIOD,
      [postOffset, -postOffset],
      0.25,
      0.12,
      0.5,
      0.12,
    );

    this.fillRoadside(slot, chunk, theme);
    this.fillForeground(slot, chunk, theme);

    const dimension = chunk.definition.dimension === '2d' ? '2d' : '3d';
    for (const obstacle of chunk.obstacles) {
      // 2D 段的障碍在 3D 视图里居中显示（切过去之后它们全部投影到中道），不按车道、不横移
      const visual = this.factory.create(obstacle, dimension, theme.id, dimension === '2d');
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

  /**
   * 路侧元素：每个槽位（绝对 z 每 10m、左右各一）用 chunk 序号派生的确定性随机数
   * 决定是否摆放、类型、横向距离与缩放；沿中心线法向偏移，|offset| ∈ [10, 13]。
   * 每类元素一个实例化网格，几何 / 材质随 chunk 所属主题切换。
   */
  private fillRoadside(slot: Slot, chunk: ChunkRuntime, theme: ThemeDefinition): void {
    const counts = slot.roadside.map(() => 0);
    const dummy = this.dummy;
    const groundY = CONFIG.world.groundY;
    let slotIndex = 0;
    for (
      let z = Math.ceil(chunk.startZ / ROAD_PERIOD) * ROAD_PERIOD;
      z < chunk.endZ;
      z += ROAD_PERIOD
    ) {
      const yaw = Math.atan(chunk.slopeAt(z));
      const centerX = chunk.centerX(z);
      for (const side of [-1, 1]) {
        const rng = createRng(chunk.index * 64 + slotIndex * 2 + (side > 0 ? 1 : 0));
        slotIndex += 1;
        if (rng() < ROAD_SKIP) continue;
        const type = Math.floor(rng() * slot.roadside.length);
        const mesh = slot.roadside[type];
        const count = counts[type];
        if (mesh === undefined || count === undefined) continue;
        const offset = side * randomRange(rng, ROAD_MIN_OFFSET, ROAD_MAX_OFFSET);
        dummy.position.set(centerX + offset * Math.cos(yaw), groundY, z - offset * Math.sin(yaw));
        dummy.rotation.set(0, yaw + randomRange(rng, -0.4, 0.4), 0);
        dummy.scale.setScalar(randomRange(rng, ROAD_MIN_SCALE, ROAD_MAX_SCALE));
        dummy.updateMatrix();
        mesh.setMatrixAt(count, dummy.matrix);
        counts[type] = count + 1;
      }
    }
    slot.roadside.forEach((mesh, type) => {
      const element = theme.roadside[type];
      const count = counts[type];
      if (element === undefined || count === undefined) return;
      mesh.geometry = element.geometry;
      mesh.material = element.material;
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.visible = !this.view2d;
    });
  }

  /** 近景低矮元素：每 6m 一个槽位、两侧各一个，|offset| ∈ [6.2, 8.8]，其余规则同路侧 */
  private fillForeground(slot: Slot, chunk: ChunkRuntime, theme: ThemeDefinition): void {
    const counts = slot.foreground.map(() => 0);
    const dummy = this.dummy;
    const groundY = CONFIG.world.groundY;
    let slotIndex = 0;
    for (
      let z = Math.ceil(chunk.startZ / FG_PERIOD) * FG_PERIOD;
      z < chunk.endZ;
      z += FG_PERIOD
    ) {
      const yaw = Math.atan(chunk.slopeAt(z));
      const centerX = chunk.centerX(z);
      for (const side of [-1, 1]) {
        const rng = createRng(chunk.index * 131 + slotIndex * 2 + (side > 0 ? 1 : 0) + 9973);
        slotIndex += 1;
        if (rng() < FG_SKIP) continue;
        const type = Math.floor(rng() * slot.foreground.length);
        const mesh = slot.foreground[type];
        const count = counts[type];
        if (mesh === undefined || count === undefined) continue;
        const offset = side * randomRange(rng, FG_MIN_OFFSET, FG_MAX_OFFSET);
        dummy.position.set(centerX + offset * Math.cos(yaw), groundY, z - offset * Math.sin(yaw));
        dummy.rotation.set(0, yaw + randomRange(rng, -0.5, 0.5), 0);
        dummy.scale.setScalar(randomRange(rng, FG_MIN_SCALE, FG_MAX_SCALE));
        dummy.updateMatrix();
        mesh.setMatrixAt(count, dummy.matrix);
        counts[type] = count + 1;
      }
    }
    slot.foreground.forEach((mesh, type) => {
      const element = theme.foreground[type];
      const count = counts[type];
      if (element === undefined || count === undefined) return;
      mesh.geometry = element.geometry;
      mesh.material = element.material;
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.visible = !this.view2d;
    });
  }
}

/** 固定顶点数的条带（ROWS × 2 个顶点）；几何体随 chunk 重写，不重新分配 */
function createStripGeometry(withNormals: boolean, withUvs = false): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ROWS * 2 * 3), 3));
  if (withNormals) {
    const normals = new Float32Array(ROWS * 2 * 3);
    for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  }
  if (withUvs) {
    geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(ROWS * 2 * 2), 2));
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
 * 带 uv 的条带：u 从 A 端 0 到 B 端 1，v 取绝对 z / SURFACE_TILE（跨 chunk 无缝平铺）。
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
  const uv = geometry.getAttribute('uv') as THREE.BufferAttribute | undefined;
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
    if (uv !== undefined) {
      const uvs = uv.array as Float32Array;
      uvs[row * 4] = 0;
      uvs[row * 4 + 1] = z / SURFACE_TILE;
      uvs[row * 4 + 2] = 1;
      uvs[row * 4 + 3] = z / SURFACE_TILE;
    }
  }
  attribute.needsUpdate = true;
  if (uv !== undefined) uv.needsUpdate = true;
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

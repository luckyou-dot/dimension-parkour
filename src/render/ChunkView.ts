import * as THREE from 'three';
import { CONFIG } from '../app/config';
import { createRng, randomRange } from '../core/rng';
import type { ChunkRuntime } from '../gameplay/chunks/ChunkRuntime';
import type { TrackMaterials } from './ThemeManager';
import { ObstacleViewFactory, type ObstacleView } from './ObstacleView';
import { themeAt } from './themes';
import { createChevronGeometry, createLanternPostGeometry } from './themes/geometry';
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
const ROAD_MAX_OFFSET = 13.4;
const ROAD_SKIP = 0.12;
const ROAD_MIN_SCALE = 0.8;
const ROAD_MAX_SCALE = 1.22;
/** 2D 侧视背景布局：路侧大件与近景小件都摆到赛道后方（+x），面向 -x 相机形成密集的纸雕村景 */
const ROAD_PERIOD_2D = 2.9;
const ROAD_SKIP_2D = 0.08;
const FG_PERIOD_2D = 2.15;
const FG_SKIP_2D = 0.12;
// 容量按最密的 2D 布局预留（40m / 2.15m ≈ 19 + 余量）
const MAX_ROADSIDE = Math.ceil(CONFIG.chunk.maxLength / ROAD_PERIOD_2D) + 2;
const MAX_FOREGROUND = Math.ceil(CONFIG.chunk.maxLength / FG_PERIOD_2D) + 2;
/**
 * 近景低矮元素（花丛 / 草丛 / 栅栏 / 蘑菇 / 灌木 / 岩石 / 向日葵）：比路侧更靠近赛道（|offset| 6.2–8.8m），
 * 每 6m 一个槽位、两侧各一个；只属表现层（不进碰撞、不占 |x| < 2）。
 */
const FG_PERIOD = 6;
const FG_MIN_OFFSET = 6.1;
const FG_MAX_OFFSET = 8.7;
const FG_SKIP = 0.2;
const FG_MIN_SCALE = 0.82;
const FG_MAX_SCALE = 1.28;
/** 路面细节贴图沿 z 的重复长度（m）：UV 的 v 取绝对 z / SURFACE_TILE，跨 chunk 无缝 */
const SURFACE_TILE = 30;
/** 2D 视角背景街景的「退后」配色：保留的饱和度比例与向暖白混合的比例（薄纸雾感） */
const BACKDROP_2D_SATURATION = 0.72;
const BACKDROP_2D_WARM_MIX = 0.16;
const BACKDROP_2D_WARM: readonly [number, number, number] = [0.95, 0.86, 0.72];

interface Slot {
  readonly group: THREE.Group;
  readonly top: THREE.BufferGeometry;
  readonly nearWall: THREE.BufferGeometry;
  readonly farWall: THREE.BufferGeometry;
  readonly railA: THREE.BufferGeometry;
  readonly railB: THREE.BufferGeometry;
  /** 赛道两侧草地与奶油路缘带（3D 可见、2D 隐藏） */
  readonly vergeA: THREE.Mesh;
  readonly vergeB: THREE.Mesh;
  readonly curbA: THREE.Mesh;
  readonly curbB: THREE.Mesh;
  readonly surface: THREE.BufferGeometry;
  readonly surfaceMesh: THREE.Mesh;
  readonly dashes: THREE.InstancedMesh;
  readonly bands: THREE.InstancedMesh;
  readonly posts: THREE.InstancedMesh;
  /** 每类路侧元素一个实例化网格（几何 / 材质随 chunk 所属主题切换；3D 摆在两侧、2D 换摆到赛道后方） */
  readonly roadside: readonly THREE.InstancedMesh[];
  /** 每类近景低矮元素一个实例化网格（同上） */
  readonly foreground: readonly THREE.InstancedMesh[];
  readonly obstacleRoot: THREE.Group;
  visuals: ObstacleView[];
  /** 当前占用该槽位的 chunk 序号；-1 表示空闲 */
  chunkIndex: number;
  /** 当前占用该槽位的 chunk 引用（2D↔3D 切换时重排路侧 / 近景布局用） */
  chunk: ChunkRuntime | null;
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
  /** 2D 视角街景退后变体缓存（原几何 → 降饱和 + 暖白混合的克隆） */
  private readonly backdrop2dCache = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

  constructor(scene: THREE.Scene, clipPlanes: THREE.Plane[], track: TrackMaterials) {
    this.factory = new ObstacleViewFactory(clipPlanes);

    const box = new THREE.BoxGeometry(1, 1, 1);
    const firstTheme = themeAt(0);

    for (let i = 0; i < SLOT_COUNT; i += 1) {
      const group = new THREE.Group();
      group.visible = false;

      // 路面与草地都带 uv（u 横跨宽度 0..1、v = 绝对 z / SURFACE_TILE），承载纸砖 / 草坪贴图
      const top = createStripGeometry(true, true);
      const nearWall = createStripGeometry(false, true);
      const farWall = createStripGeometry(false, true);
      const railA = createStripGeometry(false);
      const railB = createStripGeometry(false);
      const vergeA = meshOf(createStripGeometry(true, true), track.verge);
      const vergeB = meshOf(createStripGeometry(true, true), track.verge);
      const curbA = meshOf(createStripGeometry(false), track.curb);
      const curbB = meshOf(createStripGeometry(false), track.curb);
      vergeA.receiveShadow = true;
      vergeB.receiveShadow = true;
      const surface = createStripGeometry(false, true);
      const surfaceMesh = meshOf(surface, firstTheme.surface);
      // 实时阴影（P7 画质升级）：路面积木接收阴影，路侧元素 / 边柱投射阴影
      const topMesh = meshOf(top, track.floorTop);
      topMesh.receiveShadow = true;
      group.add(
        topMesh,
        meshOf(nearWall, track.floorSide),
        meshOf(farWall, track.floorSide),
        vergeA,
        vergeB,
        curbA,
        curbB,
        meshOf(railA, track.rail),
        meshOf(railB, track.rail),
        surfaceMesh,
      );

      const dashes = instanced(box, track.dash, MAX_DASHES);
      // 速度带改为纸雕 V 形箭头（指向跑动方向 +Z），比横向条带更有速度感
      const bands = instanced(createChevronGeometry(), track.band, MAX_BANDS);
      // 边柱：纸雕提灯柱（石座 + 藏青灯杆 + 朱红纸灯笼 + 杏黄顶饰）
      const posts = instanced(createLanternPostGeometry(), track.post, MAX_POSTS);
      posts.castShadow = true;
      posts.receiveShadow = true;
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
        vergeA,
        vergeB,
        curbA,
        curbB,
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
        chunk: null,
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
          slot.chunk = null;
          hidden += 1;
        }
        continue;
      }
      // 第三十一批修复：换局随机种子后 chunk 序号会从 0 重新开始，同一序号对应的是新轨道的新 chunk 对象；
      // 只比较 index 会跳过重建，导致路面 / 障碍仍是上一局的旧几何（跑道偏离、镜头与赛道对不上）
      if (slot.chunkIndex !== chunk.index || slot.chunk !== chunk) {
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
    const theme = themeAt(0);
    for (const slot of this.slots) {
      for (const visual of slot.visuals) visual.setView2d(value);
      // 路侧 / 近景在 3D 摆到赛道两侧，在 2D 换摆到赛道后方当纸雕街景（复用同一批实例化网格）
      if (slot.chunk !== null) {
        this.fillRoadside(slot, slot.chunk, theme);
        this.fillForeground(slot, slot.chunk, theme);
      }
      slot.vergeA.visible = !value;
      slot.vergeB.visible = !value;
      slot.curbA.visible = !value;
      slot.curbB.visible = !value;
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
    slot.chunk = chunk;
    slot.visuals = [];
    slot.obstacleRoot.clear();

    const theme = themeAt(0);

    const half = CONFIG.world.floorWidth / 2;
    const groundY = CONFIG.world.groundY;
    const bottomY = groundY - CONFIG.world.floorThickness;
    updateStrip(slot.top, chunk, half, groundY, -half, groundY);
    updateStrip(slot.nearWall, chunk, -half, groundY, -half, bottomY);
    updateStrip(slot.farWall, chunk, half, groundY, half, bottomY);
    // 草地与奶油路缘：赛道外侧留出一条纸雕草坡，路侧 / 近景元素都落在草地上
    const halfTrack = CONFIG.world.trackWidth / 2;
    const vergeInner = halfTrack + 0.48;
    const curbInner = halfTrack + 0.02;
    const curbOuter = halfTrack + 0.42;
    updateStrip(slot.vergeA.geometry, chunk, vergeInner, groundY + 0.012, half, groundY + 0.012);
    updateStrip(slot.vergeB.geometry, chunk, -vergeInner, groundY + 0.012, -half, groundY + 0.012);
    updateStrip(slot.curbA.geometry, chunk, curbInner, groundY + 0.018, curbOuter, groundY + 0.018);
    updateStrip(slot.curbB.geometry, chunk, -curbInner, groundY + 0.018, -curbOuter, groundY + 0.018);
    const railOffset = halfTrack - 0.05;
    updateStrip(slot.railA, chunk, railOffset + 0.05, 0.028, railOffset - 0.05, 0.028);
    updateStrip(slot.railB, chunk, -railOffset + 0.05, 0.028, -railOffset - 0.05, 0.028);
    // 路面细节：只铺在 8m 赛道顶面之上（不再盖到草地 / 路肩），虚线 / 速度带之下
    updateStrip(slot.surface, chunk, halfTrack, groundY + 0.006, -halfTrack, groundY + 0.006);
    slot.surfaceMesh.material = theme.surface;

    const laneHalf = CONFIG.world.laneWidth / 2;
    this.fillAlong(slot.dashes, chunk, DASH_PERIOD, [laneHalf, -laneHalf], 0.02, 0.13, 0.02, 1.6);
    // 纸雕双箭头速度带：横跨赛道 86%、长 1.7m（几何是单位双层 V 形，按实例缩放）
    this.fillAlong(slot.bands, chunk, BAND_PERIOD, [0], 0.012, CONFIG.world.trackWidth * 0.86, 0.02, 1.7);
    // 提灯边柱：立在路缘外的草地上，几何本身即 1.2m 高的成品
    const postOffset = halfTrack + 0.72;
    this.fillAlong(slot.posts, chunk, POST_PERIOD, [postOffset, -postOffset], 0, 1, 1, 1);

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
    if (this.view2d) {
      // 2D 侧视背景：大件纸雕沿赛道后方（+x 8.4–12.6m）排成一条街，正面朝 -x 相机，略微随机偏转
      let slotIndex = 0;
      for (
        let z = Math.ceil(chunk.startZ / ROAD_PERIOD_2D) * ROAD_PERIOD_2D;
        z < chunk.endZ;
        z += ROAD_PERIOD_2D
      ) {
        const rng = createRng(chunk.index * 197 + slotIndex * 3 + 5501);
        slotIndex += 1;
        if (rng() < ROAD_SKIP_2D) continue;
        const type = Math.floor(rng() * slot.roadside.length);
        const mesh = slot.roadside[type];
        const count = counts[type];
        if (mesh === undefined || count === undefined) continue;
        const offset = 8.6 + rng() * 4.2;
        dummy.position.set(chunk.centerX(z) + offset, groundY, z);
        dummy.rotation.set(0, Math.PI / 2 + randomRange(rng, -0.16, 0.16), 0);
        dummy.scale.setScalar(randomRange(rng, 0.56, 0.9));
        dummy.updateMatrix();
        mesh.setMatrixAt(count, dummy.matrix);
        counts[type] = count + 1;
      }
    } else {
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
          dummy.rotation.set(0, yaw + randomRange(rng, -0.38, 0.38), 0);
          dummy.scale.setScalar(randomRange(rng, ROAD_MIN_SCALE, ROAD_MAX_SCALE));
          dummy.updateMatrix();
          mesh.setMatrixAt(count, dummy.matrix);
          counts[type] = count + 1;
        }
      }
    }
    slot.roadside.forEach((mesh, type) => {
      const element = theme.roadside[type];
      const count = counts[type];
      if (element === undefined || count === undefined) return;
      mesh.geometry = this.backdropGeometry(element.geometry);
      mesh.material = element.material;
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.visible = true;
    });
  }

  /** 2D 视角下路侧 / 近景换成降饱和 + 暖白混合的顶点色变体，把街景退为柔和远景 */
  private backdropGeometry(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
    if (!this.view2d) return geometry;
    let variant = this.backdrop2dCache.get(geometry);
    if (variant === undefined) {
      variant = mutedBackdropGeometry(geometry);
      this.backdrop2dCache.set(geometry, variant);
    }
    return variant;
  }

  /** 近景低矮元素：3D 每 6m 槽位两侧散布（|offset| 6.1–8.7）；2D 换摆到赛道后方（+x 5.4–7.4）当街边花草 */
  private fillForeground(slot: Slot, chunk: ChunkRuntime, theme: ThemeDefinition): void {
    const counts = slot.foreground.map(() => 0);
    const dummy = this.dummy;
    const groundY = CONFIG.world.groundY;
    if (this.view2d) {
      let slotIndex = 0;
      for (
        let z = Math.ceil(chunk.startZ / FG_PERIOD_2D) * FG_PERIOD_2D;
        z < chunk.endZ;
        z += FG_PERIOD_2D
      ) {
        const rng = createRng(chunk.index * 251 + slotIndex * 3 + 8813);
        slotIndex += 1;
        if (rng() < FG_SKIP_2D) continue;
        const type = Math.floor(rng() * slot.foreground.length);
        const mesh = slot.foreground[type];
        const count = counts[type];
        if (mesh === undefined || count === undefined) continue;
        const offset = 5.3 + rng() * 1.8;
        dummy.position.set(chunk.centerX(z) + offset, groundY, z);
        dummy.rotation.set(0, Math.PI / 2 + randomRange(rng, -0.22, 0.22), 0);
        dummy.scale.setScalar(randomRange(rng, 0.72, 1.04));
        dummy.updateMatrix();
        mesh.setMatrixAt(count, dummy.matrix);
        counts[type] = count + 1;
      }
    } else {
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
    }
    slot.foreground.forEach((mesh, type) => {
      const element = theme.foreground[type];
      const count = counts[type];
      if (element === undefined || count === undefined) return;
      mesh.geometry = this.backdropGeometry(element.geometry);
      mesh.material = element.material;
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.visible = true;
    });
  }
}

/**
 * 2D 视角街景变体：把顶点色向亮度混合（降饱和）再向暖白混合（薄纸雾），
 * 让彩色纸雕街景退为柔和远景层，不与前景障碍抢对比。仅克隆几何并改写 color 属性。
 */
function mutedBackdropGeometry(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const source = geometry.getAttribute('color') as THREE.BufferAttribute | undefined;
  if (source === undefined) return geometry;
  const clone = geometry.clone();
  const colors = clone.getAttribute('color').array as Float32Array;
  const [warmR, warmG, warmB] = BACKDROP_2D_WARM;
  for (let i = 0; i < colors.length; i += 3) {
    const r = colors[i] ?? 0;
    const g = colors[i + 1] ?? 0;
    const b = colors[i + 2] ?? 0;
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const dr = lum + (r - lum) * BACKDROP_2D_SATURATION;
    const dg = lum + (g - lum) * BACKDROP_2D_SATURATION;
    const db = lum + (b - lum) * BACKDROP_2D_SATURATION;
    colors[i] = dr + (warmR - dr) * BACKDROP_2D_WARM_MIX;
    colors[i + 1] = dg + (warmG - dg) * BACKDROP_2D_WARM_MIX;
    colors[i + 2] = db + (warmB - db) * BACKDROP_2D_WARM_MIX;
  }
  clone.getAttribute('color').needsUpdate = true;
  return clone;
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

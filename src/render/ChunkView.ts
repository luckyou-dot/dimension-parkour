import * as THREE from 'three';
import { CONFIG } from '../app/config';
import { createRng, randomRange } from '../core/rng';
import type { ChunkRuntime } from '../gameplay/chunks/ChunkRuntime';
import type { TrackMaterials } from './ThemeManager';
import { ObstacleViewFactory, type ObstacleView } from './ObstacleView';
import { themeAt } from './themes';
import { createChevronGeometry, createLanternPostGeometry } from './themes/geometry';
import type { RoadsideElement } from './themes/types';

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
/** 跨槽位共享的路侧 / 近景实例批次容量（每个元素类型预留；裁剪后远小于该上限） */
const ROADSIDE_INSTANCES_PER_TYPE = 64;
const FOREGROUND_INSTANCES_PER_TYPE = 96;
/** 场景可见 z 范围（相对相机锚点，m）：3D 前方 140m（雾远端 185m 处已完全没入纸雾，更远的实例不绘制）；
 *  2D 侧视只看得到前后约 11m，留余量后大幅削减实例（P8 性能优化） */
const SCENERY_AHEAD_3D = 132;
const SCENERY_AHEAD_2D = 30;
const SCENERY_BEHIND_3D = 12;
const SCENERY_BEHIND_2D = 16;
/** 相机前进多少米后重算可见实例（避免每帧重写全部实例矩阵） */
const SCENERY_REBUILD_STEP = 4;
/**
 * 路面槽位可见范围（相对相机锚点，m）：3D 只保留前方 150m（雾远端 185m 处已完全没入纸雾，
 * 更远的整段路面不可见）与锚点身后 20m；2D 正交视野只有前后约 11m，留余量后同样裁剪（P8 性能优化）。
 * 注意：锚点是「角色 z（失败慢镜头时再加 lead）」，而 3D 追尾相机在锚点身后 10m、画面下缘看到
 * 锚点身后约 4m 的地面；3D→2D 转镜末尾相机前移至锚点前方约 10m、正交视野还会再覆盖身后约 1–6m。
 * 身后阈值必须留足余量（20m），否则跨 chunk 边界时会把仍在画面里的路段隐藏掉，露出底层田野（绿色）。
 */
const ROAD_AHEAD_3D = 150;
const ROAD_BEHIND_3D = 20;
const ROAD_AHEAD_2D = 34;
const ROAD_BEHIND_2D = 20;
/** 3D 障碍装饰件（警示条 / 徽记 / 包角等细节）的显示距离：更远处细节不足 1 像素，隐藏省 draw call */
const OBSTACLE_DETAIL_3D = 78;
const OBSTACLE_DETAIL_BEHIND_3D = 24;
/** 起跑前直线路面补丁的长度（m）：赛道从起点 z 开始，相机在起点身后 10m，补上身后这段路面 */
const APRON_LENGTH = 40;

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

/** 一段路面条带网格集合（槽位与起跑前补丁共用） */
interface RoadStrips {
  readonly group: THREE.Group;
  readonly top: THREE.BufferGeometry;
  /** 近侧 + 远侧地板侧壁（合并为一次绘制） */
  readonly walls: THREE.BufferGeometry;
  /** 两侧草地合并条带（3D 可见、2D 隐藏） */
  readonly verge: THREE.Mesh;
  /** 两侧奶油路缘带合并条带（3D 可见、2D 隐藏） */
  readonly curb: THREE.Mesh;
  /** 左右边轨合并条带 */
  readonly rail: THREE.BufferGeometry;
  readonly surface: THREE.BufferGeometry;
  readonly surfaceMesh: THREE.Mesh;
}

interface Slot extends RoadStrips {
  readonly obstacleRoot: THREE.Group;
  visuals: ObstacleView[];
  /** 当前占用该槽位的 chunk 序号；-1 表示空闲 */
  chunkIndex: number;
  /** 当前占用该槽位的 chunk 引用（2D↔3D 切换时重排路侧 / 近景布局用） */
  chunk: ChunkRuntime | null;
}

/** 条带采样所需的最小路径信息（ChunkRuntime 与起跑前直线补丁都满足） */
interface StripPath {
  readonly startZ: number;
  readonly endZ: number;
  centerX(z: number): number;
  slopeAt(z: number): number;
}

/** BatchedMesh 批次中每类元素的实例区间（同类型所有实例复用同一份几何，仅矩阵不同） */
interface SceneryTypeRef {
  readonly baseInstanceId: number;
  readonly capacity: number;
}

/** 路侧 / 近景的 BatchedMesh 批次（一个材质一次绘制，P8 性能优化：draw call 与元素类型 / 槽位数都解耦） */
interface SceneryBatched {
  readonly mesh: THREE.BatchedMesh;
  readonly types: SceneryTypeRef[];
  /** 当前本次重建已写入的实例数（每类） */
  readonly counts: number[];
  /** 上一次提交时可见的实例数（每类；用于隐藏旧实例） */
  readonly visibleCounts: number[];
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
  /** 全局装饰实例批次（车道虚线 / V 形速度带 / 提灯边柱）：跨槽位共享 3 次绘制 */
  private readonly decoDashes: THREE.InstancedMesh;
  private readonly decoBands: THREE.InstancedMesh;
  private readonly decoPosts: THREE.InstancedMesh;
  /** 全局路侧 / 近景 BatchedMesh：3D 原色 / 2D 降饱和变体各一套（每套同一材质只产生 1 次绘制） */
  private readonly roadsideNormal: SceneryBatched;
  private readonly roadsideMuted: SceneryBatched;
  private readonly foregroundNormal: SceneryBatched;
  private readonly foregroundMuted: SceneryBatched;
  /** 场景实例重排（chunk 变化 / 2D 切换 / 相机前进超过步长；P8 性能优化） */
  private sceneryDirty = true;
  private sceneryAnchorZ: number | null = null;
  private sceneryFrontLimit: number | null = null;
  private sceneryBackLimit: number | null = null;
  private sceneryBuiltZ: number | null = null;
  /** 起跑前直线路面补丁（隐藏时零绘制；起点 chunk 在可见后界内时显示） */
  private readonly apron: RoadStrips;
  /** 当前轨道的起点 chunk（index = 0）；用于生成 / 显示起跑前补丁 */
  private apronChunk: ChunkRuntime | null = null;

  constructor(scene: THREE.Scene, clipPlanes: THREE.Plane[], track: TrackMaterials) {
    this.factory = new ObstacleViewFactory(clipPlanes);

    const firstTheme = themeAt(0);

    for (let i = 0; i < SLOT_COUNT; i += 1) {
      const group = new THREE.Group();
      group.visible = false;
      this.root.add(group);
      const obstacleRoot = new THREE.Group();
      group.add(obstacleRoot);
      this.slots.push({
        ...this.createRoadStrips(group, track, firstTheme.surface),
        obstacleRoot,
        visuals: [],
        chunkIndex: -1,
        chunk: null,
      });
    }

    // 起跑前路面补丁：赛道从起点 z 开始，而 3D 相机在起点身后 10m，补上身后这段直线路面
    const apronGroup = new THREE.Group();
    apronGroup.visible = false;
    this.root.add(apronGroup);
    this.apron = this.createRoadStrips(apronGroup, track, firstTheme.surface);

    // 全局装饰批次：虚线（单位盒）/ 速度带（V 形箭头）/ 提灯边柱（指定几何）
    const box = new THREE.BoxGeometry(1, 1, 1);
    this.decoDashes = instanced(box, track.dash, SLOT_COUNT * MAX_DASHES);
    this.decoBands = instanced(createChevronGeometry(), track.band, SLOT_COUNT * MAX_BANDS);
    this.decoPosts = instanced(
      createLanternPostGeometry(),
      track.post,
      SLOT_COUNT * MAX_POSTS,
    );
    this.decoPosts.castShadow = true;
    this.decoPosts.receiveShadow = true;
    this.root.add(this.decoDashes, this.decoBands, this.decoPosts);

    // 全局路侧 / 近景：BatchedMesh 把每类元素几何打包进一次 multi-draw（3D 原色 / 2D 降饱和各一套）
    this.roadsideNormal = this.createSceneryBatched(
      firstTheme.roadside,
      ROADSIDE_INSTANCES_PER_TYPE,
      false,
      true,
    );
    this.roadsideMuted = this.createSceneryBatched(
      firstTheme.roadside,
      ROADSIDE_INSTANCES_PER_TYPE,
      true,
      true,
    );
    this.foregroundNormal = this.createSceneryBatched(
      firstTheme.foreground,
      FOREGROUND_INSTANCES_PER_TYPE,
      false,
      false,
    );
    this.foregroundMuted = this.createSceneryBatched(
      firstTheme.foreground,
      FOREGROUND_INSTANCES_PER_TYPE,
      true,
      false,
    );
    this.roadsideMuted.mesh.visible = false;
    this.foregroundMuted.mesh.visible = false;

    scene.add(this.root);
  }

  /** 为一个元素集合创建 BatchedMesh 批次（每类几何只存一份，实例各自持矩阵；muted = 2D 降饱和变体） */
  private createSceneryBatched(
    elements: readonly RoadsideElement[],
    capacityPerType: number,
    muted: boolean,
    castShadow: boolean,
  ): SceneryBatched {
    if (elements.length === 0) {
      throw new Error('纸雕白昼主题缺少路侧 / 近景元素');
    }
    const first = elements[0];
    if (first === undefined) throw new Error('纸雕白昼主题缺少路侧 / 近景元素');
    const geometries = elements.map((element) =>
      muted ? this.mutedGeometry(element.geometry) : element.geometry,
    );
    let maxVertexCount = 0;
    for (const geometry of geometries) {
      maxVertexCount += geometry.getAttribute('position').count;
    }
    const maxInstanceCount = elements.length * capacityPerType;
    const mesh = new THREE.BatchedMesh(
      maxInstanceCount,
      maxVertexCount,
      0,
      first.material,
    );
    mesh.frustumCulled = false;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    const types: SceneryTypeRef[] = [];
    for (const geometry of geometries) {
      const geometryId = mesh.addGeometry(geometry);
      let firstInstance = -1;
      for (let k = 0; k < capacityPerType; k += 1) {
        const id = mesh.addInstance(geometryId);
        if (firstInstance < 0) firstInstance = id;
        mesh.setVisibleAt(id, false);
      }
      types.push({ baseInstanceId: firstInstance, capacity: capacityPerType });
    }
    this.root.add(mesh);
    return {
      mesh,
      types,
      counts: elements.map(() => 0),
      visibleCounts: elements.map(() => 0),
    };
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
          this.sceneryDirty = true;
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
    if (this.sceneryDirty) this.rebuildScenery();
    return hidden;
  }

  setView2d(value: boolean): void {
    // App 每帧都会调用；只有真正切换视图时才遍历槽位（避免逐帧重复设置可见性 / 触发动效复位）
    if (value === this.view2d) return;
    this.view2d = value;
    for (const slot of this.slots) {
      for (const visual of slot.visuals) visual.setView2d(value);
      slot.verge.visible = !value;
      slot.curb.visible = !value;
    }
    this.apron.verge.visible = !value;
    this.apron.curb.visible = !value;
    // 路侧 / 近景实例在 3D 摆到赛道两侧，在 2D 换摆到赛道后方当纸雕街景（全局批次重排 + 降饱和变体）
    this.rebuildScenery();
  }

  /**
   * 每帧同步动态障碍的外观；可选传入相机锚点 z（相机 z）按雾距 / 视野裁剪场景实例：
   * 3D 保留前方 190m，2D 侧视只保留前后约 30m（超出正交视野的街景不再产生三角面）。
   * 不传锚点时保留全部激活 chunk 的实例（单测 / 旧调用兼容）。
   */
  update(time: number, anchorZ?: number): void {
    for (const slot of this.slots) {
      for (const visual of slot.visuals) visual.update(time);
    }
    if (anchorZ !== undefined) {
      const ahead = this.view2d ? SCENERY_AHEAD_2D : SCENERY_AHEAD_3D;
      const behind = this.view2d ? SCENERY_BEHIND_2D : SCENERY_BEHIND_3D;
      this.sceneryAnchorZ = anchorZ;
      this.sceneryFrontLimit = anchorZ + ahead;
      this.sceneryBackLimit = anchorZ - behind;
      // 路面槽位范围裁剪：超出可见范围（雾外 / 相机身后 / 2D 正交视野外）的整段槽位不提交绘制
      const roadAhead = this.view2d ? ROAD_AHEAD_2D : ROAD_AHEAD_3D;
      const roadBehind = this.view2d ? ROAD_BEHIND_2D : ROAD_BEHIND_3D;
      const roadFront = anchorZ + roadAhead;
      const roadBack = anchorZ - roadBehind;
      for (const slot of this.slots) {
        const chunk = slot.chunk;
        if (chunk === null) continue;
        slot.group.visible = chunk.endZ >= roadBack && chunk.startZ <= roadFront;
      }
      // 起跑前补丁：起点 chunk 仍在可见后界内时显示（覆盖起点身后的可见地面），跑离起点后隐藏
      if (this.apronChunk !== null) {
        this.apron.group.visible =
          this.apronChunk.startZ >= roadBack &&
          this.apronChunk.startZ - APRON_LENGTH <= roadFront;
      }
      // 远处（纸雾已基本吞没 / 2D 正交视野之外）的障碍不绘制：减少 draw call 与三角面
      const obstacleBack = anchorZ - behind - 14;
      const obstacleFront = anchorZ + ahead + 14;
      const detailFront = anchorZ + OBSTACLE_DETAIL_3D;
      const detailBack = anchorZ - OBSTACLE_DETAIL_BEHIND_3D;
      for (const slot of this.slots) {
        for (const visual of slot.visuals) {
          const z = visual.root.position.z;
          const visible = z >= obstacleBack && z <= obstacleFront;
          visual.root.visible = visible;
          // 3D 下远处障碍隐藏装饰件（只保留主体几何）；2D 代理的可见性由 setView2d 管理，不在此覆盖
          if (!this.view2d) {
            const detail = visible && z >= detailBack && z <= detailFront;
            const accents = visual.root.userData.accentMeshes as THREE.Object3D[] | undefined;
            if (accents !== undefined) {
              for (const mesh of accents) mesh.visible = detail;
            }
          }
        }
      }
      if (
        this.sceneryDirty ||
        !Number.isFinite(this.sceneryBuiltZ) ||
        Math.abs(anchorZ - (this.sceneryBuiltZ ?? anchorZ)) >= SCENERY_REBUILD_STEP
      ) {
        this.rebuildScenery();
      }
    } else if (this.sceneryDirty) {
      this.rebuildScenery();
    }
  }

  /** 创建一段路面条带网格集合（槽位与起跑前补丁共用，6 次绘制：顶面 / 侧壁 / 草地 / 路缘 / 边轨 / 细节） */
  private createRoadStrips(
    group: THREE.Group,
    track: TrackMaterials,
    surfaceMaterial: THREE.Material,
  ): RoadStrips {
    // 路面与草地都带 uv（u 横跨宽度 0..1、v = 绝对 z / SURFACE_TILE），承载纸砖 / 草坪贴图
    const top = createStripGeometry(true, true);
    // P8 合并成对条带（近 / 远侧壁、双侧草地、双侧路缘、双侧边轨各一次绘制）：每槽位路面绘制 10 → 6 次
    const walls = createPairedStripGeometry(false, true);
    const rail = createPairedStripGeometry(false, false);
    const verge = meshOf(createPairedStripGeometry(true, true), track.verge);
    const curb = meshOf(createPairedStripGeometry(false, false), track.curb);
    verge.receiveShadow = true;
    const surface = createStripGeometry(false, true);
    const surfaceMesh = meshOf(surface, surfaceMaterial);
    // 实时阴影（P7 画质升级）：路面积木接收阴影，路侧元素 / 边柱投射阴影
    const topMesh = meshOf(top, track.floorTop);
    topMesh.receiveShadow = true;
    group.add(
      topMesh,
      meshOf(walls, track.floorSide),
      verge,
      curb,
      meshOf(rail, track.rail),
      surfaceMesh,
    );
    return { group, top, walls, verge, curb, rail, surface, surfaceMesh };
  }

  /** 按路径重写一段路面条带的全部几何（中心线 / 弯道 / 绝对 z 平铺） */
  private writeRoadStrips(strips: RoadStrips, path: StripPath): void {
    const theme = themeAt(0);
    const half = CONFIG.world.floorWidth / 2;
    const groundY = CONFIG.world.groundY;
    const bottomY = groundY - CONFIG.world.floorThickness;
    updateStrip(strips.top, path, half, groundY, -half, groundY);
    updatePairedStrip(
      strips.walls,
      path,
      -half,
      groundY,
      -half,
      bottomY,
      half,
      groundY,
      half,
      bottomY,
    );
    // 草地与奶油路缘：赛道外侧留出一条纸雕草坡，路侧 / 近景元素都落在草地上
    const halfTrack = CONFIG.world.trackWidth / 2;
    const vergeInner = halfTrack + 0.48;
    const curbInner = halfTrack + 0.02;
    const curbOuter = halfTrack + 0.42;
    updatePairedStrip(
      strips.verge.geometry,
      path,
      vergeInner,
      groundY + 0.012,
      half,
      groundY + 0.012,
      -vergeInner,
      groundY + 0.012,
      -half,
      groundY + 0.012,
    );
    updatePairedStrip(
      strips.curb.geometry,
      path,
      curbInner,
      groundY + 0.018,
      curbOuter,
      groundY + 0.018,
      -curbInner,
      groundY + 0.018,
      -curbOuter,
      groundY + 0.018,
    );
    const railOffset = halfTrack - 0.05;
    updatePairedStrip(
      strips.rail,
      path,
      railOffset + 0.05,
      0.028,
      railOffset - 0.05,
      0.028,
      -railOffset + 0.05,
      0.028,
      -railOffset - 0.05,
      0.028,
    );
    // 路面细节：只铺在 8m 赛道顶面之上（不再盖到草地 / 路肩），虚线 / 速度带之下
    updateStrip(strips.surface, path, halfTrack, groundY + 0.006, -halfTrack, groundY + 0.006);
    strips.surfaceMesh.material = theme.surface;
  }

  /** 按起点 chunk 生成其身后的直线路面补丁（起点 chunk 必为无障碍直线） */
  private buildApron(chunk: ChunkRuntime): void {
    const straight: StripPath = {
      startZ: chunk.startZ - APRON_LENGTH,
      endZ: chunk.startZ,
      centerX: () => chunk.startX,
      slopeAt: () => 0,
    };
    this.writeRoadStrips(this.apron, straight);
    this.apronChunk = chunk;
  }

  private assign(slot: Slot, chunk: ChunkRuntime): void {
    slot.chunkIndex = chunk.index;
    slot.chunk = chunk;
    slot.visuals = [];
    slot.obstacleRoot.clear();

    const theme = themeAt(0);
    this.writeRoadStrips(slot, chunk);
    // 起点 chunk（序号 0）重新出现 = 新的一局 / 新起点：重建起跑前补丁
    if (chunk.index === 0) this.buildApron(chunk);

    // 路侧 / 近景 / 装饰实例由全局批次统一重排（见 rebuildScenery）；这里只标脏
    this.sceneryDirty = true;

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

  /**
   * 向全局批次追加一段沿中心线按绝对 z 周期摆放的装饰实例（车道虚线 / 速度带 / 边柱）。
   * `startCount` 是此前 chunk 已写入的实例数；返回追加后的总数。
   */
  private appendAlong(
    mesh: THREE.InstancedMesh,
    startCount: number,
    chunk: ChunkRuntime,
    period: number,
    offsets: readonly number[],
    y: number,
    sizeX: number,
    sizeY: number,
    sizeZ: number,
    backZ: number,
    frontZ: number,
  ): number {
    const capacity = mesh.instanceMatrix.count;
    const dummy = this.dummy;
    dummy.scale.set(sizeX, sizeY, sizeZ);
    let count = startCount;
    const from = Math.max(chunk.startZ, backZ);
    const to = Math.min(chunk.endZ, frontZ);
    for (
      let z = Math.ceil(from / period) * period;
      z < to && count < capacity;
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
    return count;
  }

  /** 每帧渲染前的场景实例重排（chunk 变化 / 2D 切换 / 相机前进超过步长） */
  private rebuildScenery(): void {
    this.sceneryDirty = false;
    const anchor = this.sceneryAnchorZ;
    const backZ = this.sceneryBackLimit ?? (anchor === null ? -Infinity : anchor - SCENERY_BEHIND_3D);
    const frontZ = this.sceneryFrontLimit ?? Infinity;
    this.sceneryBuiltZ = anchor === null ? Number.NaN : anchor;

    this.resetScenerySet(this.roadsideNormal);
    this.resetScenerySet(this.roadsideMuted);
    this.resetScenerySet(this.foregroundNormal);
    this.resetScenerySet(this.foregroundMuted);

    const halfTrack = CONFIG.world.trackWidth / 2;
    const laneHalf = CONFIG.world.laneWidth / 2;
    const postOffset = halfTrack + 0.72;
    let dashes = 0;
    let bands = 0;
    let posts = 0;
    for (const slot of this.slots) {
      const chunk = slot.chunk;
      if (chunk === null) continue;
      dashes = this.appendAlong(
        this.decoDashes,
        dashes,
        chunk,
        DASH_PERIOD,
        [laneHalf, -laneHalf],
        0.02,
        0.13,
        0.02,
        1.6,
        backZ,
        frontZ,
      );
      // 纸雕双箭头速度带：横跨赛道 86%、长 1.7m（几何是单位双层 V 形，按实例缩放）
      bands = this.appendAlong(
        this.decoBands,
        bands,
        chunk,
        BAND_PERIOD,
        [0],
        0.012,
        CONFIG.world.trackWidth * 0.86,
        0.02,
        1.7,
        backZ,
        frontZ,
      );
      // 提灯边柱：立在路缘外的草地上，几何本身即 1.2m 高的成品
      posts = this.appendAlong(
        this.decoPosts,
        posts,
        chunk,
        POST_PERIOD,
        [postOffset, -postOffset],
        0,
        1,
        1,
        1,
        backZ,
        frontZ,
      );
      this.appendRoadside(chunk, backZ, frontZ);
      this.appendForeground(chunk, backZ, frontZ);
    }
    this.finishBatch(this.decoDashes, dashes);
    this.finishBatch(this.decoBands, bands);
    this.finishBatch(this.decoPosts, posts);
    this.commitScenerySet(this.roadsideNormal, !this.view2d);
    this.commitScenerySet(this.roadsideMuted, this.view2d);
    this.commitScenerySet(this.foregroundNormal, !this.view2d);
    this.commitScenerySet(this.foregroundMuted, this.view2d);
  }

  private finishBatch(mesh: THREE.InstancedMesh, count: number): void {
    mesh.count = count;
    mesh.visible = count > 0;
    if (count > 0) mesh.instanceMatrix.needsUpdate = true;
  }

  /** 隐藏上一次提交的 BatchedMesh 实例并清空计数 */
  private resetScenerySet(set: SceneryBatched): void {
    for (let type = 0; type < set.types.length; type += 1) {
      const ref = set.types[type];
      const visible = set.visibleCounts[type] ?? 0;
      if (ref !== undefined && visible > 0) {
        for (let k = 0; k < visible; k += 1) {
          set.mesh.setVisibleAt(ref.baseInstanceId + k, false);
        }
      }
      if (set.visibleCounts[type] !== undefined) set.visibleCounts[type] = 0;
      if (set.counts[type] !== undefined) set.counts[type] = 0;
    }
    set.mesh.visible = false;
  }

  /** 提交本次写入的实例（仅当前视角变体 visible = true） */
  private commitScenerySet(set: SceneryBatched, active: boolean): void {
    if (!active) return;
    let total = 0;
    for (let type = 0; type < set.types.length; type += 1) {
      const ref = set.types[type];
      const count = set.counts[type] ?? 0;
      if (ref === undefined || count <= 0) continue;
      for (let k = 0; k < count; k += 1) {
        set.mesh.setVisibleAt(ref.baseInstanceId + k, true);
      }
      set.visibleCounts[type] = count;
      total += count;
    }
    set.mesh.visible = total > 0;
  }

  /**
   * 路侧元素：每个槽位（绝对 z 每 10m、左右各一）用 chunk 序号派生的确定性随机数
   * 决定是否摆放、类型、横向距离与缩放；沿中心线法向偏移，|offset| ∈ [10, 13]。
   * P8：写入全局 BatchedMesh 批次（3D 原色 / 2D 降饱和各一套），并按可见 z 范围裁剪。
   * 随机数调用顺序与旧每槽位实现完全一致，裁剪不会改变剩余元素的布局。
   */
  private appendRoadside(chunk: ChunkRuntime, backZ: number, frontZ: number): void {
    const set = this.view2d ? this.roadsideMuted : this.roadsideNormal;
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
        const type = Math.floor(rng() * set.types.length);
        if (set.types[type] === undefined) continue;
        const offset = 8.6 + rng() * 4.2;
        const yaw = Math.PI / 2 + randomRange(rng, -0.16, 0.16);
        const scale = randomRange(rng, 0.56, 0.9);
        if (z < backZ || z > frontZ) continue;
        dummy.position.set(chunk.centerX(z) + offset, groundY, z);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.setScalar(scale);
        dummy.updateMatrix();
        this.placeSceneryInstance(set, type, dummy.matrix);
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
          const type = Math.floor(rng() * set.types.length);
          if (set.types[type] === undefined) continue;
          const offset = side * randomRange(rng, ROAD_MIN_OFFSET, ROAD_MAX_OFFSET);
          const rotation = yaw + randomRange(rng, -0.38, 0.38);
          const scale = randomRange(rng, ROAD_MIN_SCALE, ROAD_MAX_SCALE);
          if (z < backZ || z > frontZ) continue;
          dummy.position.set(centerX + offset * Math.cos(yaw), groundY, z - offset * Math.sin(yaw));
          dummy.rotation.set(0, rotation, 0);
          dummy.scale.setScalar(scale);
          dummy.updateMatrix();
          this.placeSceneryInstance(set, type, dummy.matrix);
        }
      }
    }
  }

  /** 2D 视角下的降饱和 + 暖白混合变体（按原几何缓存，几何只需克隆一次） */
  private mutedGeometry(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
    let variant = this.backdrop2dCache.get(geometry);
    if (variant === undefined) {
      variant = mutedBackdropGeometry(geometry);
      this.backdrop2dCache.set(geometry, variant);
    }
    return variant;
  }

  /** 路侧 / 近景低矮元素：3D 每 6m 槽位两侧散布（|offset| 6.1–8.7）；2D 换摆到赛道后方（+x 5.4–7.4）当街边花草 */
  private appendForeground(chunk: ChunkRuntime, backZ: number, frontZ: number): void {
    const set = this.view2d ? this.foregroundMuted : this.foregroundNormal;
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
        const type = Math.floor(rng() * set.types.length);
        if (set.types[type] === undefined) continue;
        const offset = 5.3 + rng() * 1.8;
        const yaw = Math.PI / 2 + randomRange(rng, -0.22, 0.22);
        const scale = randomRange(rng, 0.72, 1.04);
        if (z < backZ || z > frontZ) continue;
        dummy.position.set(chunk.centerX(z) + offset, groundY, z);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.setScalar(scale);
        dummy.updateMatrix();
        this.placeSceneryInstance(set, type, dummy.matrix);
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
          const type = Math.floor(rng() * set.types.length);
          if (set.types[type] === undefined) continue;
          const offset = side * randomRange(rng, FG_MIN_OFFSET, FG_MAX_OFFSET);
          const rotation = yaw + randomRange(rng, -0.5, 0.5);
          const scale = randomRange(rng, FG_MIN_SCALE, FG_MAX_SCALE);
          if (z < backZ || z > frontZ) continue;
          dummy.position.set(centerX + offset * Math.cos(yaw), groundY, z - offset * Math.sin(yaw));
          dummy.rotation.set(0, rotation, 0);
          dummy.scale.setScalar(scale);
          dummy.updateMatrix();
          this.placeSceneryInstance(set, type, dummy.matrix);
        }
      }
    }
  }

  /** 写入一个场景实例的矩阵；超过该类预留容量时丢弃（容量按最坏情况预留，正常不会触发） */
  private placeSceneryInstance(
    set: SceneryBatched,
    type: number,
    matrix: THREE.Matrix4,
  ): void {
    const ref = set.types[type];
    if (ref === undefined) return;
    const index = set.counts[type] ?? 0;
    if (index >= ref.capacity) return;
    set.mesh.setMatrixAt(ref.baseInstanceId + index, matrix);
    set.counts[type] = index + 1;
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
  return createStripsGeometry(1, withNormals, withUvs);
}

/**
 * 成对条带几何（2 条并排，index 共用一套三角索引模式）：用于把近 / 远侧壁、左右草地、
 * 左右路缘、左右边轨各合并为一次绘制（每槽位路面绘制 10 → 6 次）。
 */
function createPairedStripGeometry(withNormals: boolean, withUvs = false): THREE.BufferGeometry {
  return createStripsGeometry(2, withNormals, withUvs);
}

function createStripsGeometry(
  stripCount: 1 | 2,
  withNormals: boolean,
  withUvs: boolean,
): THREE.BufferGeometry {
  const verticesPerStrip = ROWS * 2;
  const vertexCount = verticesPerStrip * stripCount;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vertexCount * 3), 3));
  if (withNormals) {
    const normals = new Float32Array(vertexCount * 3);
    for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  }
  if (withUvs) {
    geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(vertexCount * 2), 2));
  }
  const indices: number[] = [];
  for (let strip = 0; strip < stripCount; strip += 1) {
    const baseVertex = strip * verticesPerStrip;
    for (let i = 0; i < SEGMENTS; i += 1) {
      const a = baseVertex + i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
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
  chunk: StripPath,
  offsetA: number,
  yA: number,
  offsetB: number,
  yB: number,
): void {
  updateStripData(geometry, 0, chunk, offsetA, yA, offsetB, yB);
}

/** 重写成对条带的两个子条带（stripIndex 0 / 1） */
function updatePairedStrip(
  geometry: THREE.BufferGeometry,
  chunk: StripPath,
  offsetA1: number,
  yA1: number,
  offsetB1: number,
  yB1: number,
  offsetA2: number,
  yA2: number,
  offsetB2: number,
  yB2: number,
): void {
  updateStripData(geometry, 0, chunk, offsetA1, yA1, offsetB1, yB1);
  updateStripData(geometry, 1, chunk, offsetA2, yA2, offsetB2, yB2);
}

function updateStripData(
  geometry: THREE.BufferGeometry,
  stripIndex: number,
  chunk: StripPath,
  offsetA: number,
  yA: number,
  offsetB: number,
  yB: number,
): void {
  const attribute = geometry.getAttribute('position') as THREE.BufferAttribute;
  const positions = attribute.array as Float32Array;
  const uv = geometry.getAttribute('uv') as THREE.BufferAttribute | undefined;
  const vertexBase = stripIndex * ROWS * 2;
  for (let row = 0; row < ROWS; row += 1) {
    const z = chunk.startZ + ((chunk.endZ - chunk.startZ) * row) / SEGMENTS;
    const centerX = chunk.centerX(z);
    const slope = chunk.slopeAt(z);
    const inv = 1 / Math.sqrt(1 + slope * slope);
    const nx = inv;
    const nz = -slope * inv;
    const base = (vertexBase + row * 2) * 3;
    positions[base] = centerX + offsetA * nx;
    positions[base + 1] = yA;
    positions[base + 2] = z + offsetA * nz;
    positions[base + 3] = centerX + offsetB * nx;
    positions[base + 4] = yB;
    positions[base + 5] = z + offsetB * nz;
    if (uv !== undefined) {
      const uvs = uv.array as Float32Array;
      const uvBase = (vertexBase + row * 2) * 2;
      uvs[uvBase] = 0;
      uvs[uvBase + 1] = z / SURFACE_TILE;
      uvs[uvBase + 2] = 1;
      uvs[uvBase + 3] = z / SURFACE_TILE;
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

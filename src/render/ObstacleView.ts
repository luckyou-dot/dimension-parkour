import * as THREE from 'three';
import { CONFIG } from '../app/config';
import { obstacleWidth, obstacleX } from '../gameplay/chunks/obstacleGeometry';
import { CrumbleObstacle } from '../gameplay/chunks/obstacles/Crumble';
import { LaserGateObstacle } from '../gameplay/chunks/obstacles/LaserGate';
import { MovingBlockObstacle, movingBlockVariant } from '../gameplay/chunks/obstacles/MovingBlock';
import { phaseWallBand, phaseWallVariant } from '../gameplay/chunks/obstacles/PhaseWall';
import { pillarHeight } from '../gameplay/chunks/obstacles/Pillar';
import { SawObstacle } from '../gameplay/chunks/obstacles/Saw';
import type { ObstacleRuntime } from '../gameplay/chunks/obstacles/ObstacleTypes';
import {
  crumbleDecorGeometry,
  gapGeometries,
  guardrailGeometries,
  highPlatformGeometries,
  ironFrameGeometries,
  jumpPadGeometries,
  laserBeamGeometry,
  laserGateLintelGeometry,
  laserPylonsGeometry,
  lowBarGeometries,
  movingBlockGeometries,
  phaseWallAccentGeometry,
  pillarGeometries,
  sawArmAccentGeometry,
  sawArmGeometry,
  sawBladeCoreGeometry,
  sawBladeRimGeometry,
  sawGroundStripGeometry,
  sawHubGeometry,
  sawMountGeometry,
  spikeGeometries,
  type ObstacleGeometries,
} from './models/obstacleModels';
import {
  obstaclePaletteFor,
  OBSTACLE_THEME_STYLES,
  type ObstaclePalette,
} from './themes/obstaclePalette';
import { createPaperGrainTexture } from './themes/surfaceTextures';
import type { ThemeId } from './themes/types';

/** 轻障碍 2D 可读性代理的最小可视 z 厚度（m）：避免侧视下退化成小点 / 细线 */
const MIN_PROXY_DEPTH = 0.5;
/** 2D 代理所在的切片内侧面：朝 −X 的平面，位于中央切片内 */
const PROXY_X = CONFIG.world.sliceHalfWidth - 0.05;
/** 2D 断面贴在近侧地板侧壁之外（单面朝 −X，3D 追尾看到的是背面） */
const SIDE_X = -CONFIG.world.floorWidth / 2 - 0.04;
/** 2D 代理的加粗奶油白描边厚度（m）：WebGL 线宽只有 1px，改用几何外扩背板做厚描边 */
const PROXY_OUTLINE_WIDTH = 0.07;
/** 2D 代理的墨黑警示条带材质颜色（与 2D 调色板 gap 同色系） */
const PROXY_STRIPE_COLOR = 0x17121f;
/** 2D 代理的奶油白外框颜色（比主题奶油色更亮，压在街景上仍可读） */
const PROXY_HALO_COLOR = 0xfff8ea;
/** 2D 贴地警示带：高度 / 中心高度 / 比障碍本体每侧多出的长度（m） */
const GROUND_BAND_HEIGHT = 0.14;
const GROUND_BAND_Y = 0.075;
const GROUND_BAND_MARGIN = 0.22;
/** 崩塌平台下坠用的重力（仅表现） */
const CRUMBLE_FALL_GRAVITY = 30;
/** 锯片自转角速度（rad/s，仅表现） */
const SAW_SPIN_SPEED = 8.5;

/** chunk 所属维度：决定障碍的调色板与材质风格 */
export type ObstacleDimension = '3d' | '2d';

export interface ObstacleView {
  /**
   * 障碍的根节点：原点在「中心线上、地面高度、障碍中心 z」，
   * 子物体的 x 是相对中心线的车道偏移。调用方负责摆放（世界 x = 中心线 x，绕 Y 旋转中心线切线角）。
   */
  readonly root: THREE.Group;
  /** 2D / 3D 显示切换：3D 只显示真实几何，2D 只显示切片内的扁平代理 */
  setView2d(value: boolean): void;
  /** 每帧同步动态状态（激光 / 摆锤 / 移动块 / 崩塌平台） */
  update(time: number): void;
}

type Role =
  | 'lowBar'
  | 'pillar'
  | 'entity'
  | 'wall'
  | 'slow'
  | 'beam'
  | 'frame'
  | 'pad'
  | 'platform'
  | 'crumble'
  | 'gapEdge';

const ROLES: readonly Role[] = [
  'lowBar',
  'pillar',
  'entity',
  'wall',
  'slow',
  'beam',
  'frame',
  'pad',
  'platform',
  'crumble',
  'gapEdge',
];

/** 一个维度的整套障碍材质：真实几何（3D 显示）与 2D 代理各一套 */
interface ObstacleStyle {
  /** 2D 维度：扁平纸片材质 + 白色描边 */
  readonly flat: boolean;
  readonly palette: ObstaclePalette;
  readonly real: Readonly<Record<Role, THREE.Material>>;
  readonly proxy: Readonly<Record<Role, THREE.Material>>;
  /** 中性纸雕材质：顶点色承载多配色零件（条纹 / 徽记 / 装饰） */
  readonly paper: THREE.Material;
  /** 断崖 / 崩塌平台贴地的黑色洞面（不写深度，盖在赛道地面上） */
  readonly hole: THREE.Material;
  /** 2D 断面：朝 −X 的黑色面，不参与切片裁剪 */
  readonly section: THREE.Material;
  /** 代理用到的全部材质：盒体据此标记自己是真实几何还是代理（`userData.part`） */
  readonly proxyMaterials: ReadonlySet<THREE.Material>;
  /** 纸雕模型几何缓存（同一障碍类型 + 尺寸只合并一次） */
  readonly geometries: Map<string, THREE.BufferGeometry>;
  /** 多部件纸雕模型缓存（主色几何 + 辅助配色几何） */
  readonly models: Map<string, ObstacleGeometries>;
}

interface BuildResult {
  readonly real: THREE.Object3D[];
  readonly proxies: THREE.Object3D[];
  /** 动态障碍每帧同步（view2d = 当前是否为 2D 视图）；静态障碍不传 */
  readonly update?: (time: number, view2d: boolean) => void;
  /** 特殊可见性（如相位墙只在自身维度显示）；缺省 = 3D 真实几何 / 2D 代理 */
  readonly setView2d?: (value: boolean) => void;
}

/**
 * 障碍外观工厂：chunk 场景共用。几何体与材质全部共享
 * （纸雕模型合并成单个顶点色几何 + 每种障碍少量网格，创建障碍只分配 Object3D）。
 *
 * - 3D：纸雕真实几何（主色角色材质 + 中性纸雕材质承载多色零件），参与切片裁剪与实时阴影；
 * - 2D：切片内侧面上的扁平代理（白色描边），与 2D 碰撞投影一致——A/B/C 三车道的障碍
 *   投影到中央道后都会撞上，所以每个会碰撞的障碍在 2D 下都有可见代理；
 * - 2D 池的障碍在 3D 视图里以扁平纸片 + 白色描边显示（切过去之后的样子）；
 * - 主题变体（P6 第三段）：每个主题 × 维度一套调色板与自发光强度，语义色不变。
 */
export class ObstacleViewFactory {
  private readonly clipPlanes: THREE.Plane[];
  private readonly box = new THREE.BoxGeometry(1, 1, 1);
  private readonly boxEdges = new THREE.EdgesGeometry(this.box);
  private readonly plane = new THREE.PlaneGeometry(1, 1);
  private readonly planeEdges = new THREE.EdgesGeometry(this.plane);
  /** 摆锤锯的 2D 代理圆盘 */
  private readonly circle = new THREE.CircleGeometry(1, 24);
  private readonly circleEdges = new THREE.EdgesGeometry(this.circle);
  /** 单位三角形（底宽 1 在 y = 0、顶点在 y = 1）：地刺的 2D 代理 */
  private readonly triangle = createTriangleGeometry();
  private readonly triangleEdges = new THREE.EdgesGeometry(this.triangle);
  private readonly outline = new THREE.LineBasicMaterial({ color: 0xffffff });
  /** 2D 代理的奶油白厚描边背板 / 墨黑条带材质（所有样式共用） */
  private readonly haloMaterial = new THREE.MeshBasicMaterial({ color: PROXY_HALO_COLOR });
  private readonly stripeMaterial = new THREE.MeshBasicMaterial({ color: PROXY_STRIPE_COLOR });
  private readonly styles = new Map<string, ObstacleStyle>();
  private readonly edgeCache = new WeakMap<THREE.BufferGeometry, THREE.EdgesGeometry>();

  constructor(clipPlanes: THREE.Plane[]) {
    this.clipPlanes = clipPlanes;
  }

  create(
    obstacle: ObstacleRuntime,
    dimension: ObstacleDimension,
    theme: ThemeId,
    centered = false,
  ): ObstacleView {
    const style = this.styleOf(dimension, theme);
    const root = new THREE.Group();
    const built = this.build(root, style, obstacle, centered);
    // 实时阴影（P7 画质升级）：3D 真实几何投射 / 接收阴影；贴地洞面与 2D 代理不投影
    // P8 性能：多配色装饰件（style.paper：箭头 / 条带 / 警示边等）不重复进入阴影通道，只保留主体几何投影
    // P8 性能：收集可做远距 LOD 的装饰件（远处隐藏，ChunkView.update 按距离切换）
    const accentMeshes: THREE.Object3D[] = [];
    root.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      if (node.material === style.paper && node.userData.accentLod !== false) {
        accentMeshes.push(node);
      }
      const part = node.userData.part as string | undefined;
      if (part !== 'real' || node.material === style.hole) return;
      node.castShadow = node.material !== style.paper;
      node.receiveShadow = true;
    });
    root.userData.accentMeshes = accentMeshes;
    const applyVisibility =
      built.setView2d ??
      ((value: boolean): void => {
        for (const proxy of built.proxies) proxy.visible = value;
        for (const mesh of built.real) mesh.visible = !value;
      });
    const update = built.update;
    let view2d = false;
    const setView2d = (value: boolean): void => {
      view2d = value;
      applyVisibility(value);
      // 切换视图后立刻按当前状态同步一次，避免动态部件停在另一种视图的可见性上
      update?.(0, value);
    };
    setView2d(false);
    return {
      root,
      setView2d,
      update: (time: number): void => {
        update?.(time, view2d);
      },
    };
  }

  private build(
    root: THREE.Group,
    style: ObstacleStyle,
    obstacle: ObstacleRuntime,
    centered: boolean,
  ): BuildResult {
    switch (obstacle.kind) {
      case 'low_bar':
        return this.buildLowBar(root, style, obstacle.depth);
      case 'pillar':
        return this.buildPillar(root, style, obstacle, centered);
      case 'iron_frame':
        return this.buildIronFrame(root, style, obstacle, centered);
      case 'guardrail':
        return this.buildGuardrail(root, style, obstacle, centered);
      case 'gap':
        return this.buildGap(root, style, obstacle.depth);
      case 'spike':
        return this.buildSpike(root, style, obstacle, centered);
      case 'laser_gate':
        return obstacle instanceof LaserGateObstacle
          ? this.buildLaserGate(root, style, obstacle, centered)
          : EMPTY_BUILD;
      case 'saw':
        return obstacle instanceof SawObstacle
          ? this.buildSaw(root, style, obstacle, centered)
          : EMPTY_BUILD;
      case 'crumble':
        return obstacle instanceof CrumbleObstacle
          ? this.buildCrumble(root, style, obstacle)
          : EMPTY_BUILD;
      case 'phase_wall':
        return this.buildPhaseWall(root, style, obstacle, centered);
      case 'jump_pad':
        return this.buildJumpPad(root, style, obstacle, centered);
      case 'moving_block':
        return obstacle instanceof MovingBlockObstacle
          ? this.buildMovingBlock(root, style, obstacle, centered)
          : EMPTY_BUILD;
      case 'high_platform':
        return this.buildHighPlatform(root, style, obstacle, centered);
    }
  }

  /** 某个维度 × 主题的整套材质：首次用到时创建，之后复用 */
  private styleOf(dimension: ObstacleDimension, theme: ThemeId): ObstacleStyle {
    const key = `${theme}:${dimension}`;
    let style = this.styles.get(key);
    if (style === undefined) {
      style = this.createStyle(
        obstaclePaletteFor(dimension, theme),
        // 2D 代理在 2D 视角下压在纸雕街景前方：无论所属 chunk 是哪一维，代理一律用 2D 专属高可见调色板
        obstaclePaletteFor('2d', theme),
        dimension === '2d',
        OBSTACLE_THEME_STYLES[theme].emissive,
      );
      this.styles.set(key, style);
    }
    return style;
  }

  /** 3D 维度：纸雕哑光体积材质 + 自发光；2D 维度：不受光的扁平纸片（白色描边在 realMesh / boxMesh 里加） */
  private createStyle(
    palette: ObstaclePalette,
    proxyPalette: ObstaclePalette,
    flat: boolean,
    emissiveScale: number,
  ): ObstacleStyle {
    const real = {} as Record<Role, THREE.Material>;
    const proxy = {} as Record<Role, THREE.Material>;
    const emissiveBase: Record<Role, number> = {
      lowBar: 0.8,
      pillar: 0.8,
      entity: 0.8,
      wall: 1.2,
      slow: 0.8,
      beam: 5.6,
      frame: 0.3,
      pad: 2.6,
      platform: 0.6,
      crumble: 0.3,
      gapEdge: 1.6,
    };
    for (const role of ROLES) {
      const color = palette[role];
      const translucent = role === 'wall';
      const emissive = emissiveBase[role] * emissiveScale;
      real[role] = this.clipped(
        flat
          ? new THREE.MeshBasicMaterial({
              color,
              ...(translucent ? { transparent: true, opacity: 0.6 } : {}),
            })
          : new THREE.MeshStandardMaterial({
              color,
              emissive: color,
              emissiveIntensity: emissive,
              roughness: 0.8,
              metalness: 0.02,
              ...(translucent ? { transparent: true, opacity: 0.6, depthWrite: false } : {}),
            }),
      );
      // 2D 代理一律不透明实色（相位墙在 2D 下也要挡住背后的街景才读得清）
      proxy[role] = new THREE.MeshBasicMaterial({ color: proxyPalette[role] });
    }
    const paper: THREE.Material = this.clipped(
      flat
        ? new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true })
        : new THREE.MeshStandardMaterial({
            color: 0xffffff,
            vertexColors: true,
            map: createPaperGrainTexture(),
            roughness: 0.86,
            metalness: 0.01,
          }),
    );
    const section = new THREE.MeshBasicMaterial({ color: palette.gap });
    return {
      flat,
      palette,
      real,
      proxy,
      paper,
      hole: this.clipped(new THREE.MeshBasicMaterial({ color: palette.gap, depthWrite: false })),
      section,
      proxyMaterials: new Set<THREE.Material>([...Object.values(proxy), section]),
      geometries: new Map<string, THREE.BufferGeometry>(),
      models: new Map<string, ObstacleGeometries>(),
    };
  }

  /** 按 key 缓存多部件纸雕模型 */
  private model(
    style: ObstacleStyle,
    key: string,
    build: () => ObstacleGeometries,
  ): ObstacleGeometries {
    let model = style.models.get(key);
    if (model === undefined) {
      model = build();
      style.models.set(key, model);
    }
    return model;
  }

  /** 真实几何参与 2D 切片裁剪 */
  private clipped<T extends THREE.Material>(material: T): T {
    material.clippingPlanes = this.clipPlanes;
    return material;
  }

  /** 按 key 缓存合并后的纸雕几何（每个样式 / 维度各自一套调色板） */
  private geo(
    style: ObstacleStyle,
    key: string,
    build: () => THREE.BufferGeometry,
  ): THREE.BufferGeometry {
    let geometry = style.geometries.get(key);
    if (geometry === undefined) {
      geometry = build();
      style.geometries.set(key, geometry);
    }
    return geometry;
  }

  private edgesOf(geometry: THREE.BufferGeometry): THREE.EdgesGeometry {
    let edges = this.edgeCache.get(geometry);
    if (edges === undefined) {
      edges = new THREE.EdgesGeometry(geometry, 38);
      this.edgeCache.set(geometry, edges);
    }
    return edges;
  }

  /** 真实几何网格：3D 用体积材质；2D 池的扁平纸片带白色描边（与 3D 障碍区分） */
  private realMesh(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    style: ObstacleStyle,
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.userData.part = 'real';
    if (style.flat) mesh.add(new THREE.LineSegments(this.edgesOf(geometry), this.outline));
    return mesh;
  }

  /** 多配色纸雕零件（中性纸雕材质 + 顶点色） */
  private accentMesh(geometry: THREE.BufferGeometry, style: ObstacleStyle): THREE.Mesh {
    return this.realMesh(geometry, style.paper, style);
  }

  private boxMesh(
    style: ObstacleStyle,
    material: THREE.Material,
    width: number,
    height: number,
    depth: number,
    x: number,
    y: number,
    z: number,
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(this.box, material);
    mesh.scale.set(width, height, depth);
    mesh.position.set(x, y, z);
    const isProxy = style.proxyMaterials.has(material);
    mesh.userData.part = isProxy ? 'proxy' : 'real';
    // 2D 维度的扁平纸片加白色描边（和 3D 维度的体积感障碍区分开）；代理盒无论哪种风格都描边
    if (style.flat || isProxy) mesh.add(new THREE.LineSegments(this.boxEdges, this.outline));
    return mesh;
  }

  /**
   * 切片内侧面 x = PROXY_X 上朝 −X 的扁平代理（矩形 / 圆 / 三角形）：
   * 彩色面片 + 奶油白厚描边背板（代替 WebGL 下加不粗的 1px 线）+ 细白线勾内缘。
   * 返回组用于 2D / 3D 视图切换；`anchorY` 表示几何在单位空间里的纵向锚点
   * （0.5 = 居中平面 / 圆，0 = 贴地三角形）。
   */
  private proxyMesh(
    geometry: THREE.BufferGeometry,
    edges: THREE.BufferGeometry,
    material: THREE.Material,
    zSize: number,
    ySize: number,
    y: number,
    z = 0,
    outlined = true,
    anchorY = 0.5,
    halo = true,
  ): THREE.Group {
    const group = new THREE.Group();
    group.position.set(PROXY_X, y, z);
    const face = new THREE.Mesh(geometry, material);
    face.scale.set(zSize, ySize, 1);
    face.rotation.y = -Math.PI / 2;
    face.userData.part = 'proxy';
    if (outlined) this.addOutline(face, edges);
    if (outlined && halo) {
      const backing = new THREE.Mesh(this.plane, this.haloMaterial);
      backing.scale.set(zSize + PROXY_OUTLINE_WIDTH * 2, ySize + PROXY_OUTLINE_WIDTH * 2, 1);
      backing.rotation.y = -Math.PI / 2;
      // 组内坐标与世界同向：+x 远离相机 → 背板放在面片后方；纵向按锚点对齐几何范围
      backing.position.set(0.008, ySize * (0.5 - anchorY), 0);
      backing.userData.part = 'proxy';
      this.addOutline(backing);
      group.add(backing);
    }
    group.add(face);
    return group;
  }

  /** 描边往相机方向抬 0.02（局部 +Z 朝 −X），避免与面片深度冲突 */
  private addOutline(mesh: THREE.Mesh, edges: THREE.BufferGeometry = this.planeEdges): void {
    const edge = new THREE.LineSegments(edges, this.outline);
    edge.position.z = 0.02;
    mesh.add(edge);
  }

  private proxyRect(
    material: THREE.Material,
    zSize: number,
    ySize: number,
    y: number,
    z = 0,
    outlined = true,
  ): THREE.Group {
    return this.proxyMesh(this.plane, this.planeEdges, material, zSize, ySize, y, z, outlined);
  }

  /** 2D 代理面上的墨黑警示条带：略靠相机侧叠在彩色面片之上，带细白边 */
  private proxyBand(
    parent: THREE.Object3D,
    material: THREE.Material,
    zSize: number,
    ySize: number,
    y: number,
    z = 0,
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(this.plane, material);
    mesh.scale.set(zSize, ySize, 1);
    mesh.rotation.y = -Math.PI / 2;
    mesh.position.set(PROXY_X - 0.004, y, z);
    mesh.userData.part = 'proxy';
    this.addOutline(mesh);
    parent.add(mesh);
    return mesh;
  }

  /** 2D 贴地警示带：语义色短条 + 奶油白外框，锚定障碍在地面上的位置（街景杂物多时一眼锁定） */
  private groundBand(parent: THREE.Object3D, material: THREE.Material, span: number): THREE.Group {
    const band = this.proxyRect(material, span, GROUND_BAND_HEIGHT, GROUND_BAND_Y);
    // 放在主体面片前方（靠相机侧），避免被主体底部遮住
    band.position.x = PROXY_X - 0.03;
    parent.add(band);
    return band;
  }

  /** 断面类 2D 代理（断崖 / 崩塌平台）的奶油白外扩背板：贴在近侧地板侧壁上、位于断面后方 */
  private sectionHalo(
    parent: THREE.Object3D,
    spanZ: number,
    spanY: number,
    y: number,
    x: number,
  ): THREE.Mesh {
    const backing = new THREE.Mesh(this.plane, this.haloMaterial);
    backing.scale.set(spanZ + PROXY_OUTLINE_WIDTH * 2, spanY + PROXY_OUTLINE_WIDTH * 2, 1);
    backing.rotation.y = -Math.PI / 2;
    backing.position.set(x + 0.008, y, 0);
    backing.userData.part = 'proxy';
    this.addOutline(backing);
    parent.add(backing);
    return backing;
  }

  /** 由若干侧视矩形拼出的 2D 代理轮廓（细高框 / 低栏等），整组最小可视 z 厚度 ≥ MIN_PROXY_DEPTH */
  private proxyParts(
    material: THREE.Material,
    parts: ReadonlyArray<{ z: number; zSize: number; y: number; ySize: number }>,
  ): THREE.Group {
    const group = new THREE.Group();
    for (const part of parts) {
      group.add(this.proxyRect(material, part.zSize, part.ySize, part.y, part.z));
    }
    return group;
  }

  private buildLowBar(root: THREE.Group, style: ObstacleStyle, depth: number): BuildResult {
    const { lowBarBottom, lowBarHeight } = CONFIG.obstacle;
    const model = this.model(style, `low-bar:${depth}`, () =>
      lowBarGeometries(depth, style.palette),
    );
    const primary = this.realMesh(model.primary ?? EMPTY_GEOMETRY, style.real.lowBar, style);
    const accent = this.accentMesh(model.accent ?? EMPTY_GEOMETRY, style);
    // 全宽横梁在 2D 切片下会被裁掉朝向相机的近面，只剩空壳 → 2D 用不透明代理
    const yMid = lowBarBottom + lowBarHeight / 2;
    const proxy = this.proxyRect(style.proxy.lowBar, depth, lowBarHeight, yMid);
    // 墨黑竖条警示纹 + 贴地明黄定位带（2D 背景是彩色纸雕街景，纯深红横条会融进去）
    const stripes: THREE.Object3D[] = [];
    const stripeWidth = Math.min(0.1, depth * 0.13);
    for (const z of [-depth * 0.27, 0, depth * 0.27]) {
      stripes.push(
        this.proxyBand(root, this.stripeMaterial, stripeWidth, lowBarHeight - 0.06, yMid, z),
      );
    }
    const base = this.groundBand(root, style.proxy.lowBar, depth + GROUND_BAND_MARGIN);
    root.add(primary, accent, proxy);
    return { real: [primary, accent], proxies: [proxy, ...stripes, base] };
  }

  private buildPillar(
    root: THREE.Group,
    style: ObstacleStyle,
    obstacle: ObstacleRuntime,
    centered: boolean,
  ): BuildResult {
    const height = pillarHeight(obstacle.def);
    const groundY = CONFIG.world.groundY;
    const laneX = laneXOf(obstacle.lane, centered);
    const model = this.model(style, `pillar:${height}:${obstacle.depth}`, () =>
      pillarGeometries(height, obstacle.depth, style.palette),
    );
    const primary = this.realMesh(model.primary ?? EMPTY_GEOMETRY, style.real.pillar, style);
    primary.position.x = laneX;
    const accent = this.accentMesh(model.accent ?? EMPTY_GEOMETRY, style);
    accent.position.x = laneX;
    const proxy = this.proxyRect(style.proxy.pillar, obstacle.depth, height, groundY + height / 2);
    // 墨黑横向警示环（短柱两道、高柱四道）+ 贴地明黄定位带
    const stripes: THREE.Object3D[] = [];
    const ringCount = height > 2.5 ? 4 : 2;
    const ringHeight = Math.min(0.16, height * 0.09);
    for (let i = 0; i < ringCount; i += 1) {
      const t = (i + 0.5) / ringCount;
      const y = groundY + height * (0.14 + t * 0.7);
      stripes.push(
        this.proxyBand(root, this.stripeMaterial, obstacle.depth - 0.1, ringHeight, y),
      );
    }
    const base = this.groundBand(root, style.proxy.pillar, obstacle.depth + GROUND_BAND_MARGIN);
    root.add(primary, accent, proxy);
    return { real: [primary, accent], proxies: [proxy, ...stripes, base] };
  }

  private buildIronFrame(
    root: THREE.Group,
    style: ObstacleStyle,
    obstacle: ObstacleRuntime,
    centered: boolean,
  ): BuildResult {
    const { ironFrameHeight } = CONFIG.obstacle;
    const groundY = CONFIG.world.groundY;
    const laneX = laneXOf(obstacle.lane, centered);
    const model = this.model(style, `iron-frame:${ironFrameHeight}:${obstacle.depth}`, () =>
      ironFrameGeometries(ironFrameHeight, obstacle.depth, style.palette),
    );
    const primary = this.realMesh(model.primary ?? EMPTY_GEOMETRY, style.real.slow, style);
    primary.position.x = laneX;
    const accent = this.accentMesh(model.accent ?? EMPTY_GEOMETRY, style);
    accent.position.x = laneX;
    // 轻障碍在 2D 侧视下只有真实厚度（≈0.18m）那么宽，会退化成细线 → 2D 用加粗的桁架轮廓代理
    // （两立柱 + 顶横梁 + 中横档；构件加粗到 0.16m，避免被奶油白厚描边吃掉）
    const topY = groundY + ironFrameHeight;
    const postZ = 0.26;
    const postW = 0.16;
    const proxy = this.proxyParts(style.proxy.slow, [
      { z: -postZ, zSize: postW, y: (groundY + topY) / 2, ySize: topY - groundY },
      { z: postZ, zSize: postW, y: (groundY + topY) / 2, ySize: topY - groundY },
      { z: 0, zSize: postZ * 2 + postW, y: topY - postW / 2, ySize: postW },
      { z: 0, zSize: postZ * 2 - postW, y: groundY + ironFrameHeight * 0.5, ySize: 0.1 },
    ]);
    const base = this.groundBand(root, style.proxy.slow, postZ * 2 + postW + GROUND_BAND_MARGIN);
    root.add(primary, accent, proxy);
    return { real: [primary, accent], proxies: [proxy, base] };
  }

  private buildGuardrail(
    root: THREE.Group,
    style: ObstacleStyle,
    obstacle: ObstacleRuntime,
    centered: boolean,
  ): BuildResult {
    const { guardrailHeight, guardrailBottom } = CONFIG.obstacle;
    const groundY = CONFIG.world.groundY;
    const laneX = laneXOf(obstacle.lane, centered);
    const railBottom = groundY + guardrailBottom;
    const railTop = railBottom + guardrailHeight;
    const model = this.model(style, `guardrail:${obstacle.depth}`, () =>
      guardrailGeometries(obstacle.depth, style.palette),
    );
    const primary = this.realMesh(model.primary ?? EMPTY_GEOMETRY, style.real.slow, style);
    primary.position.x = laneX;
    const accent = this.accentMesh(model.accent ?? EMPTY_GEOMETRY, style);
    accent.position.x = laneX;
    // 2D 轮廓代理：加粗的横栏 + 两根立柱（视觉加宽到约 0.8m，构件加粗避免被厚描边吃掉）
    const postZ = 0.32;
    const postW = 0.15;
    const railSpan = 0.78;
    const railHeight = Math.max(guardrailHeight, 0.22);
    const proxy = this.proxyParts(style.proxy.slow, [
      {
        z: -postZ,
        zSize: postW,
        y: (groundY + railTop) / 2,
        ySize: railTop - groundY,
      },
      {
        z: postZ,
        zSize: postW,
        y: (groundY + railTop) / 2,
        ySize: railTop - groundY,
      },
      { z: 0, zSize: railSpan, y: (railBottom + railTop) / 2, ySize: railHeight },
    ]);
    // 横杆中央叠一条墨黑警示纹 + 贴地冷青定位带
    const railMark = this.proxyBand(
      root,
      this.stripeMaterial,
      0.3,
      Math.min(0.09, railHeight * 0.42),
      (railBottom + railTop) / 2,
    );
    const base = this.groundBand(root, style.proxy.slow, railSpan + GROUND_BAND_MARGIN);
    root.add(primary, accent, proxy);
    return { real: [primary, accent], proxies: [proxy, railMark, base] };
  }

  private buildGap(root: THREE.Group, style: ObstacleStyle, depth: number): BuildResult {
    const halfDepth = depth / 2;
    // 断崖：贴地黑色面遮住赛道地面，玩家掉下去后由地面本身的遮挡表现「坠落」
    const hole = new THREE.Mesh(this.plane, style.hole);
    hole.scale.set(CONFIG.world.trackWidth, depth, 1);
    hole.rotation.x = -Math.PI / 2;
    hole.position.set(0, 0.03, 0);
    hole.renderOrder = 1;
    hole.userData.part = 'real';

    const model = this.model(style, `gap:${depth}`, () => gapGeometries(depth, style.palette));
    const primary = this.realMesh(model.primary ?? EMPTY_GEOMETRY, style.real.gapEdge, style);
    const accent = this.accentMesh(model.accent ?? EMPTY_GEOMETRY, style);

    // 2D 正交侧视专用：贴在近侧地板侧壁、朝 −X 的黑色断面 + 两侧竖边（第三十三批：去掉顶部警示横条，
    // 断崖直接露出开口，不再像被一个方块盖住）。
    const section = new THREE.Mesh(this.plane, style.section);
    section.scale.set(depth, CONFIG.world.floorThickness, 1);
    section.rotation.y = -Math.PI / 2;
    section.position.set(SIDE_X, -CONFIG.world.floorThickness / 2, 0);
    section.userData.part = 'proxy';
    this.addOutline(section);
    const sectionHalo = this.sectionHalo(
      root,
      depth,
      CONFIG.world.floorThickness,
      -CONFIG.world.floorThickness / 2,
      SIDE_X,
    );

    const sectionSides = [-halfDepth, halfDepth].map((z) =>
      this.boxMesh(
        style,
        style.proxy.gapEdge,
        0.08,
        CONFIG.world.floorThickness,
        0.08,
        SIDE_X - 0.02,
        -CONFIG.world.floorThickness / 2,
        z,
      ),
    );
    root.add(hole, primary, accent, sectionHalo, section, ...sectionSides);
    return {
      real: [hole, primary, accent],
      proxies: [sectionHalo, section, ...sectionSides],
    };
  }

  private buildSpike(
    root: THREE.Group,
    style: ObstacleStyle,
    obstacle: ObstacleRuntime,
    centered: boolean,
  ): BuildResult {
    const height = CONFIG.obstacle.spikeHeight;
    const width = obstacleWidth(obstacle.lane);
    const laneX = laneXOf(obstacle.lane, centered);
    const model = this.model(style, `spike:${width}:${obstacle.depth}`, () =>
      spikeGeometries(width, obstacle.depth, style.palette),
    );
    const primary = this.realMesh(model.primary ?? EMPTY_GEOMETRY, style.real.slow, style);
    primary.position.x = laneX;
    const accent = this.accentMesh(model.accent ?? EMPTY_GEOMETRY, style);
    accent.position.x = laneX;
    // 2D 代理：并排三根加宽的锯齿尖刺（底宽 0.28m，避免细三角被奶油白厚外框吃掉）
    const proxies: THREE.Object3D[] = [];
    const spikeStep = 0.28;
    for (const z of [-spikeStep, 0, spikeStep]) {
      proxies.push(
        this.proxyMesh(
          this.triangle,
          this.triangleEdges,
          style.proxy.slow,
          spikeStep,
          height,
          CONFIG.world.groundY,
          z,
          true,
          0,
        ),
      );
    }
    proxies.push(
      this.groundBand(root, style.proxy.slow, spikeStep * 3 + GROUND_BAND_MARGIN - 0.1),
    );
    root.add(primary, accent, ...proxies);
    return { real: [primary, accent], proxies };
  }

  private buildLaserGate(
    root: THREE.Group,
    style: ObstacleStyle,
    gate: LaserGateObstacle,
    centered: boolean,
  ): BuildResult {
    const { bottom, height } = CONFIG.obstacle.laser;
    const width = obstacleWidth(gate.lane);
    const laneX = laneXOf(gate.lane, centered);
    const beamY = bottom + height / 2;
    const postHeight = bottom + height + 0.15;
    const pylonGeo = this.geo(style, `laser-pylons:${width}:${gate.depth}`, () =>
      laserPylonsGeometry(width, beamY, height, postHeight, gate.depth, style.palette),
    );
    const lintelGeo = this.geo(style, `laser-lintel:${width}:${gate.depth}`, () =>
      laserGateLintelGeometry(width, postHeight, gate.depth, style.palette),
    );
    const beamGeo = this.geo(style, `laser-beam:${width}:${gate.depth}`, () =>
      laserBeamGeometry(width, height, gate.depth),
    );
    const pylons = this.accentMesh(pylonGeo, style);
    pylons.position.x = laneX;
    const lintel = this.accentMesh(lintelGeo, style);
    lintel.position.x = laneX;
    const beam = this.realMesh(beamGeo, style.real.beam, style);
    beam.position.set(laneX, beamY, 0);

    const proxyFrame = this.proxyParts(style.proxy.frame, [
      { z: -0.28, zSize: 0.14, y: postHeight / 2, ySize: postHeight },
      { z: 0.28, zSize: 0.14, y: postHeight / 2, ySize: postHeight },
      { z: 0, zSize: 0.7, y: postHeight - 0.07, ySize: 0.14 },
    ]);
    const proxyBeam = this.proxyRect(style.proxy.beam, MIN_PROXY_DEPTH, height, beamY);
    // 即将点亮：细线闪烁预警（此时还没有判定）
    const preBeam = this.proxyRect(style.proxy.beam, MIN_PROXY_DEPTH, 0.08, beamY, 0, false);
    const base = this.groundBand(root, style.proxy.beam, 0.7 + GROUND_BAND_MARGIN);
    root.add(pylons, lintel, beam, proxyFrame, proxyBeam, preBeam);
    return {
      real: [pylons, lintel, beam],
      proxies: [proxyFrame, proxyBeam, preBeam, base],
      update: (time, view2d) => {
        beam.visible = gate.on && !view2d;
        proxyBeam.visible = view2d && gate.on;
        // 即将点亮：细线闪烁预警（此时还没有判定）
        preBeam.visible = view2d && gate.warn && Math.floor(time * 12) % 2 === 0;
      },
      setView2d: (value) => {
        pylons.visible = !value;
        lintel.visible = !value;
        proxyFrame.visible = value;
        base.visible = value;
      },
    };
  }

  private buildSaw(
    root: THREE.Group,
    style: ObstacleStyle,
    saw: SawObstacle,
    centered: boolean,
  ): BuildResult {
    const { pivotHeight, armLength, bladeRadius, bladeThickness } = saw.params;
    const laneX = laneXOf(saw.lane, centered);
    const span = saw.end - saw.start;
    // 3D 追尾相机在正后方：锯片做厚、加齿、加地面警示带；警示带长度 = 摆动占位、
    // 宽度 = 锯片厚度 + 玩家直径（都在碰撞盒之内，不改变判定）。
    const mountGeo = this.geo(style, 'saw-mount', () => sawMountGeometry(style.palette));
    const mount = this.accentMesh(mountGeo, style);
    mount.position.set(laneX, pivotHeight, 0);
    const stripWidth = bladeThickness + 2 * CONFIG.player.radius;
    const stripGeo = this.geo(style, `saw-strip:${span.toFixed(3)}:${stripWidth.toFixed(3)}`, () =>
      sawGroundStripGeometry(span, stripWidth, style.palette),
    );
    const strip = this.accentMesh(stripGeo, style);
    strip.position.x = laneX;

    const arm = new THREE.Group();
    arm.position.set(laneX, pivotHeight, 0);
    const armMesh = this.realMesh(
      this.geo(style, `saw-arm:${armLength}`, () => sawArmGeometry(armLength)),
      style.real.frame,
      style,
    );
    const armAccent = this.accentMesh(
      this.geo(style, `saw-arm-accent:${armLength}`, () =>
        sawArmAccentGeometry(armLength, style.palette),
      ),
      style,
    );
    const bladePivot = new THREE.Group();
    bladePivot.position.set(0, -armLength, 0);
    const coreMesh = this.realMesh(
      this.geo(style, `saw-core:${bladeRadius}:${bladeThickness}`, () =>
        sawBladeCoreGeometry(bladeRadius, bladeThickness),
      ),
      style.real.slow,
      style,
    );
    const rimMesh = this.accentMesh(
      this.geo(style, `saw-rim:${bladeRadius}:${bladeThickness}`, () =>
        sawBladeRimGeometry(bladeRadius, bladeThickness, style.palette),
      ),
      style,
    );
    const hubMesh = this.accentMesh(
      this.geo(style, `saw-hub:${bladeThickness}`, () =>
        sawHubGeometry(bladeThickness, style.palette),
      ),
      style,
    );
    bladePivot.add(coreMesh, rimMesh, hubMesh);
    arm.add(armMesh, armAccent, bladePivot);

    // 2D 代理：切片内侧面的摆臂 + 圆锯片，绕支点摆动（与碰撞同一角度）。
    const proxyArm = new THREE.Group();
    proxyArm.position.set(PROXY_X, pivotHeight, 0);
    const proxyMount = this.proxyRect(style.proxy.frame, 0.4, 0.4, pivotHeight);
    const proxyStrip = this.proxyRect(style.proxy.gapEdge, span, 0.12, 0.06);
    const proxyStick = this.proxyRect(style.proxy.frame, 0.14, armLength, -armLength / 2);
    // 摆臂上的明黄警示环（随摆臂一起转动）
    const proxyArmBands: THREE.Object3D[] = [];
    for (let i = 0; i < 3; i += 1) {
      const y = -armLength * (0.22 + i * 0.22);
      const band = this.proxyRect(style.proxy.gapEdge, 0.18, 0.1, y);
      band.position.x = PROXY_X - 0.03;
      proxyArmBands.push(band);
    }
    const proxyBlade = this.proxyMesh(
      this.circle,
      this.circleEdges,
      style.proxy.slow,
      bladeRadius,
      bladeRadius,
      -armLength,
    );
    proxyBlade.position.x = PROXY_X - 0.01;
    const proxyHub = this.proxyMesh(
      this.circle,
      this.circleEdges,
      style.proxy.gapEdge,
      0.1,
      0.1,
      -armLength,
      0,
      true,
      0.5,
      false,
    );
    proxyHub.position.x = PROXY_X - 0.02;
    proxyArm.add(proxyStick, ...proxyArmBands, proxyBlade, proxyHub);
    root.add(mount, strip, arm, proxyMount, proxyStrip, proxyArm);
    return {
      real: [mount, strip, arm],
      proxies: [proxyMount, proxyStrip, proxyArm],
      update: (time) => {
        arm.rotation.x = -saw.angle;
        proxyArm.rotation.x = -saw.angle;
        bladePivot.rotation.x = time * SAW_SPIN_SPEED;
      },
    };
  }

  private buildCrumble(
    root: THREE.Group,
    style: ObstacleStyle,
    crumble: CrumbleObstacle,
  ): BuildResult {
    const depth = crumble.depth;
    const slabThickness = 0.3;
    // 3D：贴地黑洞 + 盖在上面的承重板 + 顶面碎石纸板装饰
    const hole = new THREE.Mesh(this.plane, style.hole);
    hole.scale.set(CONFIG.world.trackWidth, depth, 1);
    hole.rotation.x = -Math.PI / 2;
    hole.position.set(0, 0.03, 0);
    hole.renderOrder = 1;
    hole.userData.part = 'real';
    const slabY = 0.04 - slabThickness / 2;
    const slab = this.boxMesh(
      style,
      style.real.crumble,
      CONFIG.world.trackWidth,
      slabThickness,
      depth - 0.24,
      0,
      slabY,
      0,
    );
    const decor = this.accentMesh(
      this.geo(style, `crumble-decor:${depth}`, () =>
        crumbleDecorGeometry(depth, style.palette),
      ),
      style,
    );
    // 崩塌平台坠落后装饰件会随平台隐藏，不参与远距 LOD（由 update 自己控制可见性）
    decor.userData.accentLod = false;
    // 2D 断面：近侧地板侧壁上的黑洞 + 平台板侧影 + 警示上沿
    const section = new THREE.Mesh(this.plane, style.section);
    section.scale.set(depth, CONFIG.world.floorThickness, 1);
    section.rotation.y = -Math.PI / 2;
    section.position.set(SIDE_X, -CONFIG.world.floorThickness / 2, 0);
    section.userData.part = 'proxy';
    this.addOutline(section);
    const sectionHalo = this.sectionHalo(
      root,
      depth,
      CONFIG.world.floorThickness,
      -CONFIG.world.floorThickness / 2,
      SIDE_X,
    );
    const proxySlab = new THREE.Mesh(this.plane, style.proxy.crumble);
    proxySlab.scale.set(depth - 0.24, slabThickness, 1);
    proxySlab.rotation.y = -Math.PI / 2;
    proxySlab.position.set(SIDE_X - 0.01, slabY, 0);
    proxySlab.userData.part = 'proxy';
    this.addOutline(proxySlab);
    const slabHalo = new THREE.Mesh(this.plane, this.haloMaterial);
    slabHalo.scale.set(
      depth - 0.24 + PROXY_OUTLINE_WIDTH * 2,
      slabThickness + PROXY_OUTLINE_WIDTH * 2,
      1,
    );
    slabHalo.rotation.y = -Math.PI / 2;
    slabHalo.position.set(SIDE_X - 0.002, slabY, 0);
    slabHalo.userData.part = 'proxy';
    this.addOutline(slabHalo);
    const sectionEdge = this.boxMesh(
      style,
      style.proxy.gapEdge,
      0.06,
      0.16,
      depth,
      SIDE_X - 0.02,
      0.08,
      0,
    );
    root.add(hole, slab, decor, sectionHalo, section, slabHalo, proxySlab, sectionEdge);
    return {
      real: [hole, slab, decor],
      proxies: [sectionHalo, section, slabHalo, proxySlab, sectionEdge],
      update: (time, view2d) => {
        let offset = 0;
        let visible = true;
        if (crumble.phase === 'shaking') {
          offset = Math.sin(time * 70) * 0.025;
        } else if (crumble.phase === 'fallen') {
          const drop = 0.5 * CRUMBLE_FALL_GRAVITY * crumble.timer * crumble.timer;
          offset = -drop;
          visible = drop < CONFIG.world.floorThickness + 1;
        }
        slab.position.y = slabY + offset;
        slab.visible = visible && !view2d;
        decor.position.y = offset;
        decor.visible = visible && !view2d;
        proxySlab.position.y = slabY + offset;
        proxySlab.visible = visible && view2d;
        slabHalo.position.y = slabY + offset;
        slabHalo.visible = visible && view2d;
      },
    };
  }

  private buildPhaseWall(
    root: THREE.Group,
    style: ObstacleStyle,
    obstacle: ObstacleRuntime,
    centered: boolean,
  ): BuildResult {
    const variant = phaseWallVariant(obstacle.def);
    const band = phaseWallBand(variant);
    const height = band.top - band.bottom;
    const centerY = (band.top + band.bottom) / 2;
    const width = obstacleWidth(obstacle.lane);
    const laneX = laneXOf(obstacle.lane, centered);
    const wall = this.boxMesh(
      style,
      style.real.wall,
      width,
      height,
      obstacle.depth,
      laneX,
      centerY,
      0,
    );
    const accent = this.accentMesh(
      this.geo(style, `phase-accent:${width}:${height}:${obstacle.depth}:${variant}`, () =>
        phaseWallAccentGeometry(width, height, obstacle.depth, variant, style.palette),
      ),
      style,
    );
    // 相位墙在另一维度整体隐藏，不参与远距 LOD（由 setView2d 控制可见性）
    accent.userData.accentLod = false;
    accent.position.set(laneX, centerY, 0);
    // 2D 代理：明黄实体面板 + 墨黑上下压边 / 中央警示条（高可见警示带样式）
    const proxy = this.proxyRect(style.proxy.wall, obstacle.depth, height, centerY);
    const proxyTrimTop = this.proxyBand(
      root,
      this.stripeMaterial,
      obstacle.depth,
      0.12,
      centerY + height / 2 - 0.06,
    );
    const proxyTrimBottom = this.proxyBand(
      root,
      this.stripeMaterial,
      obstacle.depth,
      0.12,
      centerY - height / 2 + 0.06,
    );
    const proxyTrimMid = this.proxyBand(root, this.stripeMaterial, obstacle.depth, 0.1, centerY);
    root.add(wall, accent, proxy);
    // 相位墙只在自身维度里是实体：另一个维度下完全不显示
    const solidIn2d = obstacle.def.phase === '2d';
    return {
      real: [wall, accent],
      proxies: [proxy, proxyTrimTop, proxyTrimBottom, proxyTrimMid],
      setView2d: (value) => {
        wall.visible = !value && !solidIn2d;
        accent.visible = !value && !solidIn2d;
        proxy.visible = value && solidIn2d;
        proxyTrimTop.visible = value && solidIn2d;
        proxyTrimBottom.visible = value && solidIn2d;
        proxyTrimMid.visible = value && solidIn2d;
      },
    };
  }

  private buildJumpPad(
    root: THREE.Group,
    style: ObstacleStyle,
    obstacle: ObstacleRuntime,
    centered: boolean,
  ): BuildResult {
    const width = obstacleWidth(obstacle.lane);
    const laneX = laneXOf(obstacle.lane, centered);
    const model = this.model(style, `jump-pad:${width}:${obstacle.depth}`, () =>
      jumpPadGeometries(width, obstacle.depth, style.palette),
    );
    const primary = this.realMesh(model.primary ?? EMPTY_GEOMETRY, style.real.pad, style);
    primary.position.x = laneX;
    const accent = this.accentMesh(model.accent ?? EMPTY_GEOMETRY, style);
    accent.position.x = laneX;
    const proxy = this.proxyRect(style.proxy.pad, obstacle.depth, 0.2, 0.1);
    root.add(primary, accent, proxy);
    return { real: [primary, accent], proxies: [proxy] };
  }

  /**
   * 高台（两段跳高度平台）：3D 纸雕浮空平台 + 2D 高位长条代理（蓝面 / 墨黑条纹 / 奶油白厚框 + 贴地定位细带）。
   * 代理高度与碰撞顶面一致：centerY = topY − thickness / 2。
   */
  private buildHighPlatform(
    root: THREE.Group,
    style: ObstacleStyle,
    obstacle: ObstacleRuntime,
    centered: boolean,
  ): BuildResult {
    const { topY, thickness } = CONFIG.obstacle.highPlatform;
    const width = obstacleWidth(obstacle.lane);
    const laneX = laneXOf(obstacle.lane, centered);
    const model = this.model(
      style,
      `high-platform:${width}:${obstacle.depth}:${topY}:${thickness}`,
      () => highPlatformGeometries(width, obstacle.depth, topY, thickness, style.palette),
    );
    // 第二十八批修复：不再做透明淡出（曾导致玩家靠近 / 跳上高台时台面几乎看不见）；
    // 恢复为与其他障碍一致的共享不透明材质，高台始终清晰显示
    const primary = this.realMesh(model.primary ?? EMPTY_GEOMETRY, style.real.platform, style);
    primary.position.x = laneX;
    const accent = this.accentMesh(model.accent ?? EMPTY_GEOMETRY, style);
    accent.position.x = laneX;
    root.add(primary, accent);

    const centerY = topY - thickness / 2;
    const proxy = this.proxyRect(style.proxy.platform, obstacle.depth, thickness, centerY);
    const stripes: THREE.Object3D[] = [];
    const stripeCount = Math.max(3, Math.round(obstacle.depth / 2.2));
    for (let i = 0; i < stripeCount; i += 1) {
      const z = -obstacle.depth / 2 + (obstacle.depth * (i + 0.5)) / stripeCount;
      stripes.push(this.proxyBand(root, this.stripeMaterial, 0.14, thickness - 0.1, centerY, z));
    }
    // 贴地定位细带：标出高台在地面上的前后范围，提示起跳 / 落点位置
    const base = this.proxyRect(style.proxy.platform, obstacle.depth, 0.08, 0.04);
    base.position.x = PROXY_X - 0.03;
    root.add(proxy, base);
    return { real: [primary, accent], proxies: [proxy, ...stripes, base] };
  }

  private buildMovingBlock(
    root: THREE.Group,
    style: ObstacleStyle,
    block: MovingBlockObstacle,
    centered: boolean,
  ): BuildResult {
    const { width, height, highBottom } = CONFIG.obstacle.movingBlock;
    const variant = movingBlockVariant(block.def);
    const bottom = variant === 'high' ? highBottom : CONFIG.world.groundY;
    const centerY = bottom + height / 2;
    const group = new THREE.Group();
    const model = this.model(style, `moving-block:${variant}:${block.depth}`, () =>
      movingBlockGeometries(bottom, width, height, block.depth, variant, style.palette),
    );
    const primary = this.realMesh(model.primary ?? EMPTY_GEOMETRY, style.real.entity, style);
    const accent = this.accentMesh(model.accent ?? EMPTY_GEOMETRY, style);
    group.add(primary, accent);
    // 真实几何组先入 root（测试按 root.children 里的首个 Group 取移动块本体）
    root.add(group);
    // 2D 投影后恒在中道：代理不随横移变化；明黄实体块 + 墨黑竖条警示纹 + 贴地定位带
    const proxy = this.proxyRect(style.proxy.entity, block.depth, height, centerY);
    const stripes: THREE.Object3D[] = [];
    for (const z of [-block.depth * 0.22, block.depth * 0.22]) {
      stripes.push(
        this.proxyBand(root, this.stripeMaterial, 0.14, height - 0.18, centerY, z),
      );
    }
    const base = this.groundBand(root, style.proxy.entity, block.depth + GROUND_BAND_MARGIN);
    root.add(proxy);
    return {
      real: [group],
      proxies: [proxy, ...stripes, base],
      update: () => {
        group.position.x = centered ? 0 : block.x;
      },
    };
  }
}

const EMPTY_BUILD: BuildResult = { real: [], proxies: [] };
const EMPTY_GEOMETRY = new THREE.BufferGeometry();

/** 真实几何的车道偏移；centered = 2D 段的障碍在 3D 视图里一律居中（切过去之后的样子） */
function laneXOf(lane: number | null, centered: boolean): number {
  return centered ? 0 : obstacleX(lane);
}

/** 单位三角形：底边 y = 0、宽 1，顶点 y = 1；正面朝 +Z（与 PlaneGeometry 一致） */
function createTriangleGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0, 1, 0], 3),
  );
  geometry.setIndex([0, 1, 2]);
  return geometry;
}

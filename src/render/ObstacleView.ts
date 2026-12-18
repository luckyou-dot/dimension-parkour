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
  obstaclePaletteFor,
  OBSTACLE_THEME_STYLES,
  type ObstaclePalette,
} from './themes/obstaclePalette';
import type { ThemeId } from './themes/types';

/** 轻障碍 2D 可读性代理的最小可视 z 厚度（m）：避免侧视下退化成小点 / 细线 */
const MIN_PROXY_DEPTH = 0.5;
/** 2D 代理所在的切片内侧面：朝 −X 的平面，位于中央切片内 */
const PROXY_X = CONFIG.world.sliceHalfWidth - 0.05;
/** 2D 断面贴在近侧地板侧壁之外（单面朝 −X，3D 追尾看到的是背面） */
const SIDE_X = -CONFIG.world.floorWidth / 2 - 0.04;
/** 崩塌平台下坠用的重力（仅表现） */
const CRUMBLE_FALL_GRAVITY = 30;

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
  'crumble',
  'gapEdge',
];

/** 一个维度的整套障碍材质：真实几何（3D 显示）与 2D 代理各一套 */
interface ObstacleStyle {
  /** 2D 维度：扁平纸片材质 + 白色描边 */
  readonly flat: boolean;
  readonly real: Readonly<Record<Role, THREE.Material>>;
  readonly proxy: Readonly<Record<Role, THREE.Material>>;
  /** 断崖 / 崩塌平台贴地的黑色洞面（不写深度，盖在赛道地面上） */
  readonly hole: THREE.Material;
  /** 2D 断面：朝 −X 的黑色面，不参与切片裁剪 */
  readonly section: THREE.Material;
  /** 代理用到的全部材质：盒体据此标记自己是真实几何还是代理（`userData.part`） */
  readonly proxyMaterials: ReadonlySet<THREE.Material>;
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
 * （单位盒 / 单位平面 / 单位圆锥按尺寸缩放），创建障碍只分配 Object3D。
 *
 * - 3D：真实几何（体积感材质 + 自发光），参与切片裁剪；
 * - 2D：切片内侧面上的扁平代理（白色描边），与 2D 碰撞投影一致——A/B/C 三车道的障碍
 *   投影到中央道后都会撞上，所以每个会碰撞的障碍在 2D 下都有可见代理；
 * - 主题变体（P6 第三段）：每个主题 × 维度一套调色板与自发光强度，语义色不变。
 */
export class ObstacleViewFactory {
  private readonly clipPlanes: THREE.Plane[];
  private readonly box = new THREE.BoxGeometry(1, 1, 1);
  private readonly boxEdges = new THREE.EdgesGeometry(this.box);
  private readonly plane = new THREE.PlaneGeometry(1, 1);
  private readonly planeEdges = new THREE.EdgesGeometry(this.plane);
  private readonly cone = new THREE.ConeGeometry(1, 1, 4);
  /** 轴线沿 x 的单位圆柱：摆锤锯的锯片 */
  private readonly disc = new THREE.CylinderGeometry(1, 1, 1, 24).rotateZ(Math.PI / 2);
  private readonly circle = new THREE.CircleGeometry(1, 24);
  private readonly circleEdges = new THREE.EdgesGeometry(this.circle);
  /** 单位三角形（底宽 1 在 y = 0、顶点在 y = 1）：地刺的 2D 代理 */
  private readonly triangle = createTriangleGeometry();
  private readonly triangleEdges = new THREE.EdgesGeometry(this.triangle);
  private readonly outline = new THREE.LineBasicMaterial({ color: 0xffffff });
  private readonly styles = new Map<string, ObstacleStyle>();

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
    root.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      const part = node.userData.part as string | undefined;
      if (part !== 'real' || node.material === style.hole) return;
      node.castShadow = true;
      node.receiveShadow = true;
    });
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
    }
  }

  /** 某个维度 × 主题的整套材质：首次用到时创建，之后复用 */
  private styleOf(dimension: ObstacleDimension, theme: ThemeId): ObstacleStyle {
    const key = `${theme}:${dimension}`;
    let style = this.styles.get(key);
    if (style === undefined) {
      style = this.createStyle(
        obstaclePaletteFor(dimension, theme),
        dimension === '2d',
        OBSTACLE_THEME_STYLES[theme].emissive,
      );
      this.styles.set(key, style);
    }
    return style;
  }

  /** 3D 维度：体积感着色 + 自发光；2D 维度：不受光的扁平纸片（白色描边在 boxMesh 里加） */
  private createStyle(
    palette: ObstaclePalette,
    flat: boolean,
    emissiveScale: number,
  ): ObstacleStyle {
    const real = {} as Record<Role, THREE.Material>;
    const proxy = {} as Record<Role, THREE.Material>;
    for (const role of ROLES) {
      const color = palette[role];
      const translucent = role === 'wall';
      const emissive = (role === 'beam' ? 0.9 : role === 'pad' ? 0.6 : 0.3) * emissiveScale;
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
              roughness: 0.5,
              metalness: 0.1,
              ...(translucent ? { transparent: true, opacity: 0.6, depthWrite: false } : {}),
            }),
      );
      proxy[role] = new THREE.MeshBasicMaterial({
        color,
        ...(translucent ? { transparent: true, opacity: 0.6 } : {}),
      });
    }
    const section = new THREE.MeshBasicMaterial({ color: palette.gap });
    return {
      flat,
      real,
      proxy,
      hole: this.clipped(new THREE.MeshBasicMaterial({ color: palette.gap, depthWrite: false })),
      section,
      proxyMaterials: new Set<THREE.Material>([...Object.values(proxy), section]),
    };
  }

  /** 真实几何参与 2D 切片裁剪 */
  private clipped<T extends THREE.Material>(material: T): T {
    material.clippingPlanes = this.clipPlanes;
    return material;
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
   * 切片内侧面 x = PROXY_X 上朝 −X 的扁平代理（矩形 / 圆 / 三角形），**一律带白色描边**。
   * 2D 背景可能是深色远景（霓虹主题）或浅色纸面（纸雕 / 水墨），深色填充 + 白描边在两者上都读得出来；
   * 2026-12-14 修复：摆锤锯与地刺的代理此前没有描边，在深蓝远景上等于隐身，却照样触发 Stumble。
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
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.scale.set(zSize, ySize, 1);
    mesh.rotation.y = -Math.PI / 2;
    mesh.position.set(PROXY_X, y, z);
    mesh.userData.part = 'proxy';
    if (outlined) this.addOutline(mesh, edges);
    return mesh;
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
  ): THREE.Mesh {
    return this.proxyMesh(this.plane, this.planeEdges, material, zSize, ySize, y, z, outlined);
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
    const mesh = this.boxMesh(
      style,
      style.real.lowBar,
      CONFIG.world.trackWidth,
      lowBarHeight,
      depth,
      0,
      lowBarBottom + lowBarHeight / 2,
      0,
    );
    // 全宽横梁在 2D 切片下会被裁掉朝向相机的近面，只剩空壳 → 2D 用不透明代理
    const proxy = this.proxyRect(
      style.proxy.lowBar,
      depth,
      lowBarHeight,
      lowBarBottom + lowBarHeight / 2,
    );
    root.add(mesh, proxy);
    return { real: [mesh], proxies: [proxy] };
  }

  private buildPillar(
    root: THREE.Group,
    style: ObstacleStyle,
    obstacle: ObstacleRuntime,
    centered: boolean,
  ): BuildResult {
    const height = pillarHeight(obstacle.def);
    const groundY = CONFIG.world.groundY;
    const mesh = this.boxMesh(
      style,
      style.real.pillar,
      CONFIG.obstacle.pillarWidth,
      height,
      obstacle.depth,
      laneXOf(obstacle.lane, centered),
      groundY + height / 2,
      0,
    );
    const proxy = this.proxyRect(style.proxy.pillar, obstacle.depth, height, groundY + height / 2);
    root.add(mesh, proxy);
    return { real: [mesh], proxies: [proxy] };
  }

  private buildIronFrame(
    root: THREE.Group,
    style: ObstacleStyle,
    obstacle: ObstacleRuntime,
    centered: boolean,
  ): BuildResult {
    const { ironFrameWidth, ironFrameHeight } = CONFIG.obstacle;
    const groundY = CONFIG.world.groundY;
    const laneX = laneXOf(obstacle.lane, centered);
    const post = this.boxMesh(
      style,
      style.real.slow,
      ironFrameWidth,
      ironFrameHeight,
      obstacle.depth,
      laneX,
      groundY + ironFrameHeight / 2,
      0,
    );
    // 顶部横梁，读起来更像「铁架」而不是细柱
    const top = this.boxMesh(
      style,
      style.real.slow,
      0.7,
      0.08,
      obstacle.depth,
      laneX,
      groundY + ironFrameHeight - 0.05,
      0,
    );
    // 轻障碍在 2D 侧视下只有真实厚度（≈0.18m）那么宽，会退化成细线 → 2D 用拼出轮廓的代理
    const topY = groundY + ironFrameHeight;
    const half = MIN_PROXY_DEPTH / 2;
    const postHalf = 0.05;
    const proxy = this.proxyParts(style.proxy.slow, [
      { z: -half + postHalf, zSize: postHalf * 2, y: (groundY + topY) / 2, ySize: topY - groundY },
      { z: half - postHalf, zSize: postHalf * 2, y: (groundY + topY) / 2, ySize: topY - groundY },
      { z: 0, zSize: MIN_PROXY_DEPTH, y: topY - 0.06, ySize: 0.12 },
    ]);
    root.add(post, top, proxy);
    return { real: [post, top], proxies: [proxy] };
  }

  private buildGuardrail(
    root: THREE.Group,
    style: ObstacleStyle,
    obstacle: ObstacleRuntime,
    centered: boolean,
  ): BuildResult {
    const { guardrailWidth, guardrailHeight, guardrailBottom } = CONFIG.obstacle;
    const groundY = CONFIG.world.groundY;
    const laneX = laneXOf(obstacle.lane, centered);
    const railBottom = groundY + guardrailBottom;
    const railTop = railBottom + guardrailHeight;
    const rail = this.boxMesh(
      style,
      style.real.slow,
      guardrailWidth,
      guardrailHeight,
      obstacle.depth,
      laneX,
      railBottom + guardrailHeight / 2,
      0,
    );
    const posts = [-1, 1].map((side) =>
      this.boxMesh(
        style,
        style.real.slow,
        0.08,
        0.7,
        0.08,
        laneX + side * (guardrailWidth / 2 - 0.1),
        groundY + 0.35,
        0,
      ),
    );
    const half = MIN_PROXY_DEPTH / 2;
    const postHalf = 0.05;
    const proxy = this.proxyParts(style.proxy.slow, [
      // 两根立柱：地面 → 栏顶
      {
        z: -half + postHalf,
        zSize: postHalf * 2,
        y: (groundY + railTop) / 2,
        ySize: railTop - groundY,
      },
      {
        z: half - postHalf,
        zSize: postHalf * 2,
        y: (groundY + railTop) / 2,
        ySize: railTop - groundY,
      },
      // 顶部横杆：横跨整组 z 宽度
      { z: 0, zSize: MIN_PROXY_DEPTH, y: (railBottom + railTop) / 2, ySize: railTop - railBottom },
    ]);
    root.add(rail, ...posts, proxy);
    return { real: [rail, ...posts], proxies: [proxy] };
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

    // 前后警示边缘，提示断崖位置
    const edges = [-halfDepth, halfDepth].map((z) =>
      this.boxMesh(style, style.real.gapEdge, CONFIG.world.trackWidth, 0.02, 0.12, 0, 0.045, z),
    );

    // 2D 正交侧视专用：贴在近侧地板侧壁、朝 −X 的黑色断面 + 警示上沿 / 竖边。
    // 断崖本身是水平地面上的洞，2D 侧视会把它压成一条边；没有这块断面就会出现
    // 「角色掉进看不见的坑」。单面材质朝 −X：2D 相机看得到，3D 追尾在 +X 侧看到背面被剔除。
    const section = new THREE.Mesh(this.plane, style.section);
    section.scale.set(depth, CONFIG.world.floorThickness, 1);
    section.rotation.y = -Math.PI / 2;
    section.position.set(SIDE_X, -CONFIG.world.floorThickness / 2, 0);
    section.userData.part = 'proxy';
    this.addOutline(section);

    const sectionEdge = this.boxMesh(
      style,
      style.proxy.gapEdge,
      0.06,
      0.08,
      depth,
      SIDE_X - 0.02,
      0.04,
      0,
    );
    const sectionSides = [-halfDepth, halfDepth].map((z) =>
      this.boxMesh(
        style,
        style.proxy.gapEdge,
        0.05,
        CONFIG.world.floorThickness,
        0.05,
        SIDE_X - 0.02,
        -CONFIG.world.floorThickness / 2,
        z,
      ),
    );
    root.add(hole, ...edges, section, sectionEdge, ...sectionSides);
    return {
      real: [hole, ...edges],
      proxies: [section, sectionEdge, ...sectionSides],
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
    const count = Math.max(2, Math.round(width / 0.42));
    const real: THREE.Object3D[] = [];
    for (let i = 0; i < count; i++) {
      const x = laneX - width / 2 + ((i + 0.5) * width) / count;
      const cone = new THREE.Mesh(this.cone, style.real.slow);
      cone.scale.set(0.2, height, obstacle.depth / 2);
      cone.position.set(x, CONFIG.world.groundY + height / 2, 0);
      cone.userData.part = 'real';
      real.push(cone);
    }
    // 2D 代理：并排三根带白描边的尖刺，侧视读作一排锯齿
    const proxies: THREE.Object3D[] = [];
    for (const z of [-0.2, 0, 0.2]) {
      proxies.push(
        this.proxyMesh(
          this.triangle,
          this.triangleEdges,
          style.proxy.slow,
          0.2,
          height,
          CONFIG.world.groundY,
          z,
        ),
      );
    }
    root.add(...real, ...proxies);
    return { real, proxies };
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
    const edge = width / 2 - 0.06;
    // 发射架：立在障碍两端的立柱 + 顶梁（纯装饰，不参与判定）
    const posts = [-1, 1].map((side) =>
      this.boxMesh(
        style,
        style.real.frame,
        0.12,
        postHeight,
        Math.max(gate.depth, 0.12),
        laneX + side * edge,
        CONFIG.world.groundY + postHeight / 2,
        0,
      ),
    );
    const beam = this.boxMesh(style, style.real.beam, width, height, gate.depth, laneX, beamY, 0);
    const proxyFrame = this.proxyParts(style.proxy.frame, [
      { z: -0.25, zSize: 0.1, y: postHeight / 2, ySize: postHeight },
      { z: 0.25, zSize: 0.1, y: postHeight / 2, ySize: postHeight },
      { z: 0, zSize: 0.6, y: postHeight - 0.05, ySize: 0.1 },
    ]);
    const proxyBeam = this.proxyRect(style.proxy.beam, MIN_PROXY_DEPTH, height, beamY);
    // 即将点亮：细线闪烁预警（此时还没有判定）
    const preBeam = this.proxyRect(style.proxy.beam, MIN_PROXY_DEPTH, 0.06, beamY, 0, false);
    root.add(...posts, beam, proxyFrame, proxyBeam, preBeam);
    return {
      real: [...posts, beam],
      proxies: [proxyFrame, proxyBeam, preBeam],
      update: (time, view2d) => {
        beam.visible = gate.on && !view2d;
        proxyBeam.visible = view2d && gate.on;
        // 即将点亮：细线闪烁预警（此时还没有判定）
        preBeam.visible = view2d && gate.warn && Math.floor(time * 12) % 2 === 0;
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
    // 3D 追尾相机在正后方：锯片是法线沿 x 的圆盘，从正后方看正好是一条细线（2026-12-14 用户反馈「3D 下不显形」）。
    // 所以 3D 下把锯片做成有厚度的鼓形（黄面 + 红边 + 红轴心）、加粗摆臂，并在地面铺一条红色警示带：
    // 警示带的长度 = 摆动占位（start–end），宽度 = 锯片厚度 + 玩家直径（即「身体压上去就会被打到」的宽度），
    // 都在碰撞盒之内，不改变判定，也不会出现「画出来的比实际判定大」。
    const mount = this.boxMesh(style, style.real.frame, 0.4, 0.4, 0.4, laneX, pivotHeight, 0);
    const stripWidth = bladeThickness + 2 * CONFIG.player.radius;
    const strip = this.boxMesh(style, style.real.gapEdge, stripWidth, 0.02, span, laneX, 0.02, 0);
    const arm = new THREE.Group();
    arm.position.set(laneX, pivotHeight, 0);
    const armMesh = this.boxMesh(
      style,
      style.real.frame,
      0.16,
      armLength,
      0.16,
      0,
      -armLength / 2,
      0,
    );
    const rim = new THREE.Mesh(this.disc, style.real.gapEdge);
    rim.scale.set(bladeThickness - 0.02, bladeRadius, bladeRadius);
    rim.position.set(0, -armLength, 0);
    rim.userData.part = 'real';
    const blade = new THREE.Mesh(this.disc, style.real.slow);
    blade.scale.set(bladeThickness, bladeRadius - 0.06, bladeRadius - 0.06);
    blade.position.set(0, -armLength, 0);
    blade.userData.part = 'real';
    const hub = new THREE.Mesh(this.disc, style.real.gapEdge);
    hub.scale.set(bladeThickness + 0.04, 0.1, 0.1);
    hub.position.set(0, -armLength, 0);
    hub.userData.part = 'real';
    arm.add(armMesh, rim, blade, hub);

    // 2D 代理：切片内侧面的摆臂 + 圆锯片，绕支点摆动（与碰撞同一角度）。
    // 锯片用轻障碍色 + 白描边 + 红色轴心：之前用深灰且无描边，在深蓝远景上等于隐身。
    const proxyArm = new THREE.Group();
    proxyArm.position.set(PROXY_X, pivotHeight, 0);
    const proxyMount = this.proxyRect(style.proxy.frame, 0.4, 0.4, pivotHeight);
    const proxyStrip = this.proxyRect(style.proxy.gapEdge, span, 0.06, 0.03);
    const proxyStick = this.proxyRect(style.proxy.frame, 0.14, armLength, -armLength / 2);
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
    );
    proxyHub.position.x = PROXY_X - 0.02;
    proxyArm.add(proxyStick, proxyBlade, proxyHub);
    root.add(mount, strip, arm, proxyMount, proxyStrip, proxyArm);
    return {
      real: [mount, strip, arm],
      proxies: [proxyMount, proxyStrip, proxyArm],
      update: () => {
        arm.rotation.x = -saw.angle;
        proxyArm.rotation.x = -saw.angle;
      },
    };
  }

  private buildCrumble(
    root: THREE.Group,
    style: ObstacleStyle,
    crumble: CrumbleObstacle,
  ): BuildResult {
    const depth = crumble.depth;
    const halfDepth = depth / 2;
    const slabThickness = 0.3;
    // 3D：贴地黑洞 + 盖在上面的平台板 + 前后警示边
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
    const edges = [-halfDepth, halfDepth].map((z) =>
      this.boxMesh(style, style.real.gapEdge, CONFIG.world.trackWidth, 0.02, 0.12, 0, 0.045, z),
    );
    // 2D 断面：近侧地板侧壁上的黑洞 + 平台板侧影 + 警示上沿
    const section = new THREE.Mesh(this.plane, style.section);
    section.scale.set(depth, CONFIG.world.floorThickness, 1);
    section.rotation.y = -Math.PI / 2;
    section.position.set(SIDE_X, -CONFIG.world.floorThickness / 2, 0);
    section.userData.part = 'proxy';
    this.addOutline(section);
    const proxySlab = new THREE.Mesh(this.plane, style.proxy.crumble);
    proxySlab.scale.set(depth - 0.24, slabThickness, 1);
    proxySlab.rotation.y = -Math.PI / 2;
    proxySlab.position.set(SIDE_X - 0.01, slabY, 0);
    proxySlab.userData.part = 'proxy';
    this.addOutline(proxySlab);
    const sectionEdge = this.boxMesh(
      style,
      style.proxy.gapEdge,
      0.06,
      0.08,
      depth,
      SIDE_X - 0.02,
      0.04,
      0,
    );
    root.add(hole, slab, ...edges, section, proxySlab, sectionEdge);
    return {
      real: [hole, slab, ...edges],
      proxies: [section, proxySlab, sectionEdge],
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
        proxySlab.position.y = slabY + offset;
        proxySlab.visible = visible && view2d;
      },
    };
  }

  private buildPhaseWall(
    root: THREE.Group,
    style: ObstacleStyle,
    obstacle: ObstacleRuntime,
    centered: boolean,
  ): BuildResult {
    const band = phaseWallBand(phaseWallVariant(obstacle.def));
    const height = band.top - band.bottom;
    const centerY = (band.top + band.bottom) / 2;
    const wall = this.boxMesh(
      style,
      style.real.wall,
      obstacleWidth(obstacle.lane),
      height,
      obstacle.depth,
      laneXOf(obstacle.lane, centered),
      centerY,
      0,
    );
    const proxy = this.proxyRect(style.proxy.wall, obstacle.depth, height, centerY);
    root.add(wall, proxy);
    // 相位墙只在自身维度里是实体：另一个维度下完全不显示
    const solidIn2d = obstacle.def.phase === '2d';
    return {
      real: [wall],
      proxies: [proxy],
      setView2d: (value) => {
        wall.visible = !value && !solidIn2d;
        proxy.visible = value && solidIn2d;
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
    const pad = this.boxMesh(
      style,
      style.real.pad,
      width - 0.2,
      0.12,
      obstacle.depth,
      laneX,
      0.06,
      0,
    );
    // 顶面的箭头标记：读作「向上弹」
    const chevron = this.boxMesh(style, style.real.frame, width * 0.45, 0.02, 0.12, laneX, 0.13, 0);
    const proxy = this.proxyRect(style.proxy.pad, obstacle.depth, 0.2, 0.1);
    root.add(pad, chevron, proxy);
    return { real: [pad, chevron], proxies: [proxy] };
  }

  private buildMovingBlock(
    root: THREE.Group,
    style: ObstacleStyle,
    block: MovingBlockObstacle,
    centered: boolean,
  ): BuildResult {
    const { width, height, highBottom } = CONFIG.obstacle.movingBlock;
    const bottom = movingBlockVariant(block.def) === 'high' ? highBottom : CONFIG.world.groundY;
    const centerY = bottom + height / 2;
    const group = new THREE.Group();
    group.add(this.boxMesh(style, style.real.entity, width, height, block.depth, 0, centerY, 0));
    // 2D 投影后恒在中道：代理不随横移变化
    const proxy = this.proxyRect(style.proxy.entity, block.depth, height, centerY);
    root.add(group, proxy);
    return {
      real: [group],
      proxies: [proxy],
      update: () => {
        group.position.x = centered ? 0 : block.x;
      },
    };
  }
}

const EMPTY_BUILD: BuildResult = { real: [], proxies: [] };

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

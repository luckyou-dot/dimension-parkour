import * as THREE from 'three';
import { CONFIG } from '../app/config';
import type { ObstacleKind } from '../gameplay/chunks/ChunkTypes';
import { laneCenterAt } from '../gameplay/LaneSystem';
import { obstaclePaletteFor, type ObstaclePalette } from './themes/obstaclePalette';

/** 轻障碍 2D 可读性代理的最小可视 z 厚度（m）：避免侧视下退化成小点 / 细线 */
const MIN_PROXY_DEPTH = 0.5;

/** chunk 所属维度：决定障碍的调色板与材质风格 */
export type ObstacleDimension = '3d' | '2d';

export interface ObstacleVisualInput {
  readonly kind: ObstacleKind;
  /** 车道序号；null 表示横跨整条赛道 */
  readonly lane: number | null;
  /** 沿 z 的厚度；gap 时表示断崖长度 */
  readonly depth: number;
  /**
   * 维度风格（P5 第二段）：3D 维度 = 体积感着色 + 自发光；
   * 2D 维度 = 扁平纸片材质 + 白色描边 + 另一套调色板（致命色仍最醒目）。
   */
  readonly dimension: ObstacleDimension;
}

export interface ObstacleVisual {
  /**
   * 障碍的根节点：原点在「中心线上、地面高度、障碍中心 z」，
   * 子物体的 x 是相对中心线的车道偏移。调用方负责摆放（世界 x = 中心线 x，绕 Y 旋转中心线切线角）。
   */
  readonly root: THREE.Group;
  /** 2D / 3D 显示切换（切片裁剪由材质上的 clipPlanes 负责） */
  setView2d(value: boolean): void;
}

/** 一个维度的整套障碍材质（3D 与 2D 各一套，互不共用） */
interface ObstacleStyle {
  readonly flat: boolean;
  readonly lowBar: THREE.Material;
  readonly pillar: THREE.Material;
  readonly slow: THREE.Material;
  readonly gapHole: THREE.Material;
  readonly gapEdge: THREE.Material;
  readonly gapSide: THREE.Material;
  readonly gapSideEdge: THREE.Material;
  readonly lowBarProxy: THREE.Material;
  readonly pillarProxy: THREE.Material;
  readonly slowFill: THREE.Material;
}

/**
 * 障碍外观工厂：调试轨道与 chunk 场景共用同一套外观、同一套尺寸（`CONFIG.obstacle`）。
 * 几何体与材质全部共享（单位盒 / 单位平面按尺寸缩放），创建障碍只分配 Object3D。
 */
export class ObstacleVisualFactory {
  private readonly clipPlanes: THREE.Plane[];
  private readonly box = new THREE.BoxGeometry(1, 1, 1);
  private readonly boxEdges = new THREE.EdgesGeometry(this.box);
  private readonly plane = new THREE.PlaneGeometry(1, 1);
  private readonly planeEdges = new THREE.EdgesGeometry(this.plane);
  private readonly outline = new THREE.LineBasicMaterial({ color: 0xffffff });
  private readonly styles: Record<ObstacleDimension, ObstacleStyle>;

  constructor(clipPlanes: THREE.Plane[]) {
    this.clipPlanes = clipPlanes;
    this.styles = {
      '3d': this.createStyle(obstaclePaletteFor('3d'), false),
      '2d': this.createStyle(obstaclePaletteFor('2d'), true),
    };
  }

  create(obstacle: ObstacleVisualInput): ObstacleVisual {
    const style = this.styles[obstacle.dimension];
    const root = new THREE.Group();
    /** 只在 2D 显示的可读性代理（面朝 -X 的平面；3D 模式整体隐藏） */
    const proxies: THREE.Object3D[] = [];
    /** 只在 3D 显示的真实网格：全宽横梁、侧车道立柱、轻障碍（2D 下由代理替代） */
    const real3dOnly: THREE.Object3D[] = [];
    const laneX = obstacle.lane === null ? 0 : laneCenterAt(obstacle.lane);
    const isSideLane = obstacle.lane !== null && laneX !== 0;

    switch (obstacle.kind) {
      case 'gap':
        this.addGap(root, style, obstacle.depth);
        break;
      case 'low_bar': {
        const { lowBarBottom, lowBarHeight } = CONFIG.obstacle;
        const mesh = this.boxMesh(
          style,
          style.lowBar,
          CONFIG.world.trackWidth,
          lowBarHeight,
          obstacle.depth,
          0,
          lowBarBottom + lowBarHeight / 2,
          0,
        );
        root.add(mesh);
        // 全宽横梁在 2D 切片下会被裁掉朝向相机的近面，只剩空壳 → 3D 用真实几何，2D 用不透明代理
        real3dOnly.push(mesh);
        proxies.push(
          this.addProxy(root, obstacle.depth, lowBarHeight, lowBarBottom + lowBarHeight / 2, style.lowBarProxy),
        );
        break;
      }
      case 'pillar': {
        const { pillarWidth, pillarHeight } = CONFIG.obstacle;
        const mesh = this.boxMesh(
          style,
          style.pillar,
          pillarWidth,
          pillarHeight,
          obstacle.depth,
          laneX,
          CONFIG.world.groundY + pillarHeight / 2,
          0,
        );
        root.add(mesh);
        if (isSideLane) {
          real3dOnly.push(mesh);
          proxies.push(
            this.addProxy(
              root,
              obstacle.depth,
              pillarHeight,
              CONFIG.world.groundY + pillarHeight / 2,
              style.pillarProxy,
            ),
          );
        }
        break;
      }
      case 'iron_frame': {
        const { ironFrameWidth, ironFrameHeight } = CONFIG.obstacle;
        const groundY = CONFIG.world.groundY;
        const post = this.boxMesh(
          style,
          style.slow,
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
          style.slow,
          0.7,
          0.08,
          obstacle.depth,
          laneX,
          groundY + ironFrameHeight - 0.05,
          0,
        );
        root.add(post, top);
        // 轻障碍在 2D 侧视下不论哪条车道都只有真实厚度（≈0.18m）那么宽，会退化成细线；
        // 而 2D 下所有车道都投影到中央道、都会撞上 → 真实几何只在 3D 显示，2D 一律用代理
        real3dOnly.push(post, top);
        const top2 = groundY + ironFrameHeight;
        const half = MIN_PROXY_DEPTH / 2;
        const postHalf = 0.05;
        proxies.push(
          this.addLightProxy(root, style, [
            { z: -half + postHalf, zSize: postHalf * 2, y: (groundY + top2) / 2, ySize: top2 - groundY },
            { z: half - postHalf, zSize: postHalf * 2, y: (groundY + top2) / 2, ySize: top2 - groundY },
            { z: 0, zSize: MIN_PROXY_DEPTH, y: top2 - 0.06, ySize: 0.12 },
          ]),
        );
        break;
      }
      case 'guardrail': {
        const { guardrailWidth, guardrailHeight, guardrailBottom } = CONFIG.obstacle;
        const groundY = CONFIG.world.groundY;
        const railBottom = groundY + guardrailBottom;
        const railTop = railBottom + guardrailHeight;
        const rail = this.boxMesh(
          style,
          style.slow,
          guardrailWidth,
          guardrailHeight,
          obstacle.depth,
          laneX,
          railBottom + guardrailHeight / 2,
          0,
        );
        const posts3d = [-1, 1].map((side) =>
          this.boxMesh(
            style,
            style.slow,
            0.08,
            0.7,
            0.08,
            laneX + side * (guardrailWidth / 2 - 0.1),
            groundY + 0.35,
            0,
          ),
        );
        root.add(rail, ...posts3d);
        // 同 iron_frame：中央道的护栏杆在 2D 侧视下只有 0.14m 宽，几乎看不见却照样会撞上
        real3dOnly.push(rail, ...posts3d);
        const half = MIN_PROXY_DEPTH / 2;
        const postHalf = 0.05;
        proxies.push(
          this.addLightProxy(root, style, [
            // 两根立柱：地面 → 栏顶
            { z: -half + postHalf, zSize: postHalf * 2, y: (groundY + railTop) / 2, ySize: railTop - groundY },
            { z: half - postHalf, zSize: postHalf * 2, y: (groundY + railTop) / 2, ySize: railTop - groundY },
            // 顶部横杆：横跨整组 z 宽度
            { z: 0, zSize: MIN_PROXY_DEPTH, y: (railBottom + railTop) / 2, ySize: railTop - railBottom },
          ]),
        );
        break;
      }
    }

    return {
      root,
      setView2d(value: boolean): void {
        for (const proxy of proxies) proxy.visible = value;
        for (const mesh of real3dOnly) mesh.visible = !value;
      },
    };
  }

  /** 3D 维度：体积感着色 + 自发光；2D 维度：不受光的扁平纸片（白色描边在 boxMesh 里加） */
  private createStyle(palette: ObstaclePalette, flat: boolean): ObstacleStyle {
    if (flat) {
      const lowBar = this.clipped(new THREE.MeshBasicMaterial({ color: palette.lowBar }));
      const pillar = this.clipped(new THREE.MeshBasicMaterial({ color: palette.pillar }));
      const slow = this.clipped(new THREE.MeshBasicMaterial({ color: palette.slow }));
      return {
        flat,
        lowBar,
        pillar,
        slow,
        gapHole: this.clipped(new THREE.MeshBasicMaterial({ color: palette.gap, depthWrite: false })),
        gapEdge: this.clipped(new THREE.MeshBasicMaterial({ color: palette.gapEdge })),
        gapSide: new THREE.MeshBasicMaterial({ color: palette.gap }),
        gapSideEdge: new THREE.MeshBasicMaterial({ color: palette.gapEdge }),
        lowBarProxy: lowBar,
        pillarProxy: pillar,
        slowFill: new THREE.MeshBasicMaterial({ color: palette.slow }),
      };
    }
    return {
      flat,
      lowBar: this.clipped(
        new THREE.MeshStandardMaterial({
          color: palette.lowBar,
          emissive: palette.gapEdge,
          emissiveIntensity: 0.35,
          roughness: 0.5,
          metalness: 0.1,
        }),
      ),
      pillar: this.clipped(
        new THREE.MeshStandardMaterial({
          color: palette.pillar,
          emissive: palette.pillar,
          emissiveIntensity: 0.3,
          roughness: 0.45,
          metalness: 0.1,
        }),
      ),
      slow: this.clipped(
        new THREE.MeshStandardMaterial({
          color: palette.slow,
          emissive: palette.slow,
          emissiveIntensity: 0.3,
          roughness: 0.4,
          metalness: 0.3,
        }),
      ),
      gapHole: this.clipped(new THREE.MeshBasicMaterial({ color: palette.gap, depthWrite: false })),
      gapEdge: this.clipped(new THREE.MeshBasicMaterial({ color: palette.gapEdge })),
      gapSide: new THREE.MeshBasicMaterial({ color: palette.gap }),
      gapSideEdge: new THREE.MeshBasicMaterial({ color: palette.gapEdge }),
      lowBarProxy: new THREE.MeshBasicMaterial({ color: palette.lowBar }),
      pillarProxy: new THREE.MeshBasicMaterial({ color: palette.pillar }),
      slowFill: new THREE.MeshBasicMaterial({ color: palette.slow }),
    };
  }

  /** 障碍参与 2D 切片裁剪：切片外的真实几何在 2D 下由代理替代 */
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
    // 2D 维度的扁平纸片：加白色描边，和 3D 维度的体积感障碍区分开
    if (style.flat) mesh.add(new THREE.LineSegments(this.boxEdges, this.outline));
    return mesh;
  }

  /**
   * 2D 侧视代理：在切片内侧面 x = sliceHalfWidth - 0.05 放一块朝 -X 的平面，
   * 高度 / z 厚度取障碍的真实轮廓。A/B/C 车道都投影到中央道，代理与 2D 碰撞一致。
   * 带白色描边（与轻障碍代理一致），保证暗背景下也读得出来。
   */
  private addProxy(
    root: THREE.Group,
    depth: number,
    height: number,
    centerY: number,
    material: THREE.Material,
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(this.plane, material);
    mesh.scale.set(depth, height, 1);
    mesh.rotation.y = -Math.PI / 2;
    mesh.position.set(CONFIG.world.sliceHalfWidth - 0.05, centerY, 0);
    // 局部 +Z 朝相机（-X）：描边往相机方向抬 0.02，避免与面片深度冲突
    const edge = new THREE.LineSegments(this.planeEdges, this.outline);
    edge.position.z = 0.02;
    mesh.add(edge);
    root.add(mesh);
    return mesh;
  }

  /**
   * 轻障碍（护栏杆 / 细铁架）2D 侧视可读性代理：在切片内侧面拼出「低栏 / 细高框」的轮廓，
   * 而不是用真实厚度（≈0.14–0.18m）的窄平面退化成小点 / 细线。
   * parts 为侧视矩形（z 偏移 / z 宽度、y 中心 / y 高度），整组最小可视 z 厚度 ≥ MIN_PROXY_DEPTH。
   * 每块都叠加白色高对比描边，保证 2D 暗背景下清晰可读；仅用于显示，碰撞与投影不变。
   */
  private addLightProxy(
    root: THREE.Group,
    style: ObstacleStyle,
    parts: ReadonlyArray<{ z: number; zSize: number; y: number; ySize: number }>,
  ): THREE.Group {
    const group = new THREE.Group();
    const x = CONFIG.world.sliceHalfWidth - 0.05;
    for (const part of parts) {
      const mesh = new THREE.Mesh(this.plane, style.slowFill);
      mesh.scale.set(part.zSize, part.ySize, 1);
      mesh.rotation.y = -Math.PI / 2;
      mesh.position.set(x, part.y, part.z);
      group.add(mesh);

      const edge = new THREE.LineSegments(this.planeEdges, this.outline);
      edge.scale.set(part.zSize, part.ySize, 1);
      edge.rotation.y = -Math.PI / 2;
      edge.position.set(x - 0.02, part.y, part.z);
      group.add(edge);
    }
    root.add(group);
    return group;
  }

  private addGap(root: THREE.Group, style: ObstacleStyle, depth: number): void {
    const halfDepth = depth / 2;
    // 断崖：贴地黑色面遮住赛道地面，玩家掉下去后由地面本身的遮挡表现「坠落」
    const hole = new THREE.Mesh(this.plane, style.gapHole);
    hole.scale.set(CONFIG.world.trackWidth, depth, 1);
    hole.rotation.x = -Math.PI / 2;
    hole.position.set(0, 0.03, 0);
    hole.renderOrder = 1;
    root.add(hole);

    // 前后红色边缘，提示断崖位置
    for (const z of [-halfDepth, halfDepth]) {
      root.add(this.boxMesh(style, style.gapEdge, CONFIG.world.trackWidth, 0.02, 0.12, 0, 0.045, z));
    }

    // 2D 正交侧视专用：贴在近侧地板侧壁、朝 -X 的黑色断面 + 红色上沿 / 竖边。
    // 断崖本身是水平地面上的洞，2D 侧视会把它压成一条边；没有这块断面就会出现
    // 「角色掉进看不见的坑」。单面材质朝 -X：2D 相机看得到，3D 追尾在 +X 侧看到背面被剔除。
    const sideX = -CONFIG.world.floorWidth / 2 - 0.04;
    const sideFace = new THREE.Mesh(this.plane, style.gapSide);
    sideFace.scale.set(depth, CONFIG.world.floorThickness, 1);
    sideFace.rotation.y = -Math.PI / 2;
    sideFace.position.set(sideX, -CONFIG.world.floorThickness / 2, 0);
    root.add(sideFace);

    root.add(this.boxMesh(style, style.gapSideEdge, 0.06, 0.08, depth, sideX - 0.02, 0.04, 0));
    for (const z of [-halfDepth, halfDepth]) {
      root.add(
        this.boxMesh(
          style,
          style.gapSideEdge,
          0.05,
          CONFIG.world.floorThickness,
          0.05,
          sideX - 0.02,
          -CONFIG.world.floorThickness / 2,
          z,
        ),
      );
    }
  }
}

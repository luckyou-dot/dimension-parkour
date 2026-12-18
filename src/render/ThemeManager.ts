import * as THREE from 'three';
import { lerp } from '../core/math';
import type { GameScene } from './SceneBuilder';
import { PAPER_DAYLIGHT } from './themes/PaperDaylight';
import { BACKDROP_LENGTH, type BackdropLayer } from './themes/types';

/**
 * 2D 侧视下远景剪影的纵向缩放：正交画面只有约 10m 高，不缩放的话剪影会占满整屏、
 * 看不到天际线；缩放后基线仍在地面以下（被地板侧壁挡住），看上去像从地平线后升起。
 */
const BACKDROP_SCALE_2D = 0.3;

/** 主题共享的赛道材质：ChunkView 只负责摆放 */
export interface TrackMaterials {
  readonly floorTop: THREE.MeshStandardMaterial;
  readonly floorSide: THREE.MeshBasicMaterial;
  readonly dash: THREE.MeshBasicMaterial;
  readonly band: THREE.MeshBasicMaterial;
  readonly rail: THREE.MeshBasicMaterial;
  readonly post: THREE.MeshBasicMaterial;
}

interface BackdropEntry {
  readonly layer: BackdropLayer;
  readonly material: THREE.MeshBasicMaterial;
  /** 依次为：-X 侧两份副本、+X 侧两份副本 */
  readonly meshes: readonly THREE.Mesh[];
}

/**
 * 主题管理（P5 第二段 → 2026-12-17 收敛为单一主题「纸雕白昼」）：
 * - 调色板、天空渐变贴图、雾、灯光与共享赛道材质在构造时一次性应用（不再有主题切换与过渡）；
 * - 远景剪影（纸山三层）按视差系数循环平移，2D 侧视下纵向压扁；
 * - 路侧元素与路面细节按绝对 z 由 ChunkView 摆放（提前出现在前方），2D 下隐藏路侧。
 */
export class ThemeManager {
  /** 赛道共享材质：ChunkView 构造时传入 */
  public readonly track: TrackMaterials;

  private readonly game: GameScene;
  private readonly entries: BackdropEntry[] = [];
  private readonly theme = PAPER_DAYLIGHT;

  constructor(game: GameScene, clipPlanes: THREE.Plane[]) {
    this.game = game;
    const overlay = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
    this.track = {
      floorTop: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0 }),
      floorSide: new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }),
      dash: new THREE.MeshBasicMaterial({ color: 0xffffff, ...overlay }),
      band: new THREE.MeshBasicMaterial({ color: 0xffffff, ...overlay }),
      rail: new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, ...overlay }),
      post: new THREE.MeshBasicMaterial({ color: 0xffffff, clippingPlanes: clipPlanes }),
    };

    for (const layer of this.theme.backdrop) {
      // 远景不进雾：颜色已按主题背景预混（越远越接近背景色），靠透明度叠加
      const material = new THREE.MeshBasicMaterial({
        color: layer.color,
        transparent: true,
        opacity: layer.opacity,
        side: THREE.DoubleSide,
        depthWrite: false,
        fog: false,
      });
      const meshes: THREE.Mesh[] = [];
      for (let i = 0; i < 4; i += 1) {
        const mesh = new THREE.Mesh(layer.geometry, material);
        mesh.frustumCulled = false;
        game.scene.add(mesh);
        meshes.push(mesh);
      }
      this.entries.push({ layer, material, meshes });
    }

    this.applyStatic();
  }

  /** 当前主题名（调试面板用） */
  get label(): string {
    return this.theme.label;
  }

  /** 主题过渡进度：单主题恒为 1（调试面板字段保持兼容） */
  get blend(): number {
    return 1;
  }

  /** 重开 / 起步：调色板与天空是静态的，这里只需重新应用一次（保留参数以兼容调用方） */
  reset(_distance = 0): void {
    this.applyStatic();
  }

  /**
   * @param cameraZ 相机 z（远景层循环平移与横向跟随用）
   * @param centerline 中心线 x(z)
   * @param view2d 2D 程度 0..1（转镜进度；1 = 稳定 2D 侧视）
   */
  update(cameraZ: number, centerline: (z: number) => number, view2d: number): void {
    this.updateBackdrop(cameraZ, centerline, view2d);
  }

  /** 一次性应用调色板：背景天空贴图 / 雾 / 半球光 / 太阳光 / 赛道共享材质 */
  private applyStatic(): void {
    const p = this.theme.palette;
    const { scene, hemisphere, sun } = this.game;
    if (this.theme.sky !== undefined) {
      scene.background = this.theme.sky;
    } else {
      (scene.background as THREE.Color).setHex(p.background);
    }
    const fog = scene.fog as THREE.Fog;
    fog.color.setHex(p.fog);
    fog.near = p.fogNear;
    fog.far = p.fogFar;
    hemisphere.color.setHex(p.hemiSky);
    hemisphere.groundColor.setHex(p.hemiGround);
    hemisphere.intensity = p.hemiIntensity;
    sun.color.setHex(p.sunColor);
    sun.intensity = p.sunIntensity;

    const { floorTop, floorSide, dash, band, rail, post } = this.track;
    floorTop.color.setHex(p.floorTop);
    floorSide.color.setHex(p.floorSide);
    dash.color.setHex(p.dash);
    band.color.setHex(p.band);
    rail.color.setHex(p.rail);
    post.color.setHex(p.post);
  }

  private updateBackdrop(
    cameraZ: number,
    centerline: (z: number) => number,
    view2d: number,
  ): void {
    const centerX = centerline(cameraZ);
    const length = BACKDROP_LENGTH;
    const scaleY = lerp(1, BACKDROP_SCALE_2D, view2d);
    for (const entry of this.entries) {
      const { layer, meshes } = entry;
      const elevation = layer.elevation ?? 0;
      // 剪影相对相机以 (1 - parallax) 的速度后退：偏移量按 length 循环，两份副本首尾相接
      const wrap = (((layer.parallax * cameraZ) % length) + length) % length;
      const z0 = cameraZ - length / 2 - wrap;
      meshes.forEach((mesh, i) => {
        const side = i < 2 ? -1 : 1;
        mesh.position.set(centerX + side * layer.offset, elevation * scaleY, z0 + (i % 2) * length);
        mesh.scale.y = scaleY;
      });
    }
  }
}

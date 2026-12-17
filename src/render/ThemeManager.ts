import * as THREE from 'three';
import { CONFIG } from '../app/config';
import { lerp } from '../core/math';
import type { GameScene } from './SceneBuilder';
import { themeBlendAt, themeIndexAt } from '../gameplay/themeCycle';
import { THEMES, themeAt } from './themes';
import { BACKDROP_LENGTH, type BackdropLayer } from './themes/types';

/**
 * 2D 侧视下远景剪影的纵向缩放：正交画面只有约 10m 高，不缩放的话剪影会占满整屏、
 * 看不到天际线；缩放后基线仍在地面以下（被地板侧壁挡住），看上去像从地平线后升起。
 */
const BACKDROP_SCALE_2D = 0.3;

/** 主题共享的赛道材质：颜色随主题过渡，ChunkView 只负责摆放 */
export interface TrackMaterials {
  readonly floorTop: THREE.MeshStandardMaterial;
  readonly floorSide: THREE.MeshBasicMaterial;
  readonly dash: THREE.MeshBasicMaterial;
  readonly band: THREE.MeshBasicMaterial;
  readonly rail: THREE.MeshBasicMaterial;
  readonly post: THREE.MeshBasicMaterial;
}

interface BackdropEntry {
  readonly themeIndex: number;
  readonly layer: BackdropLayer;
  readonly material: THREE.MeshBasicMaterial;
  /** 依次为：-X 侧两份副本、+X 侧两份副本 */
  readonly meshes: readonly THREE.Mesh[];
}

/**
 * 主题管理（P5 第二段）：
 * - 主题按玩家所在 chunk 的 `startZ` 判定（`themeIndexAt`，边界吸附 chunk 边界）；
 * - 进入新主题后在 `CONFIG.theme.transitionDuration`（0.5s）内线性过渡
 *   背景 / 雾 / 灯光 / 共享赛道材质的调色板；
 * - 远景剪影不按 z 归属，在边界处做 0.5s 透明度交叉淡入淡出，并按视差系数循环平移。
 *
 * 路侧元素与路面细节按**绝对 z** 归属主题，由 ChunkView 负责（提前出现在前方）。
 */
export class ThemeManager {
  /** 赛道共享材质：ChunkView 构造时传入 */
  public readonly track: TrackMaterials;

  private readonly game: GameScene;
  private readonly entries: BackdropEntry[] = [];
  private readonly fromColor = new THREE.Color();
  private readonly toColor = new THREE.Color();
  private readonly skyColor = new THREE.Color();
  private currentIndex = 0;
  private previousIndex = 0;
  private elapsed: number = CONFIG.theme.transitionDuration;

  constructor(game: GameScene, clipPlanes: THREE.Plane[]) {
    this.game = game;
    const overlay = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
    this.track = {
      floorTop: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 }),
      floorSide: new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }),
      dash: new THREE.MeshBasicMaterial({ color: 0xffffff, ...overlay }),
      band: new THREE.MeshBasicMaterial({ color: 0xffffff, ...overlay }),
      rail: new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, ...overlay }),
      post: new THREE.MeshBasicMaterial({ color: 0xffffff, clippingPlanes: clipPlanes }),
    };

    THEMES.forEach((theme, themeIndex) => {
      for (const layer of theme.backdrop) {
        // 远景不进雾：颜色已按主题背景预混（越远越接近背景色），靠透明度做主题交叉淡入
        const material = new THREE.MeshBasicMaterial({
          color: layer.color,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
          fog: false,
        });
        const meshes: THREE.Mesh[] = [];
        for (let i = 0; i < 4; i += 1) {
          const mesh = new THREE.Mesh(layer.geometry, material);
          mesh.frustumCulled = false;
          mesh.visible = false;
          game.scene.add(mesh);
          meshes.push(mesh);
        }
        this.entries.push({ themeIndex, layer, material, meshes });
      }
    });

    this.reset(0);
  }

  /** 当前主题序号（0 霓虹折纸 / 1 纸雕白昼 / 2 水墨宣纸） */
  get index(): number {
    return this.currentIndex;
  }

  /** 当前主题名（调试面板用） */
  get label(): string {
    return themeAt(this.currentIndex).label;
  }

  /** 当前过渡进度 0..1（1 = 已完全进入当前主题） */
  get blend(): number {
    return themeBlendAt(this.elapsed);
  }

  /** 重开 / 起步：直接落到该距离所在的主题，不做过渡 */
  reset(distance: number): void {
    this.currentIndex = themeIndexAt(distance);
    this.previousIndex = this.currentIndex;
    this.elapsed = CONFIG.theme.transitionDuration;
  }

  /**
   * @param chunkStartZ 玩家所在 chunk 的起点 z（主题边界吸附到 chunk 边界）
   * @param cameraZ 相机 z（远景层循环平移与横向跟随用）
   * @param frameDelta 渲染帧间隔（秒）
   * @param centerline 中心线 x(z)
   * @param view2d 2D 程度 0..1（转镜进度；1 = 稳定 2D 侧视）
   */
  update(
    chunkStartZ: number,
    cameraZ: number,
    frameDelta: number,
    centerline: (z: number) => number,
    view2d: number,
  ): void {
    const index = themeIndexAt(chunkStartZ);
    if (index !== this.currentIndex) {
      this.previousIndex = this.currentIndex;
      this.currentIndex = index;
      this.elapsed = 0;
    }
    this.elapsed += Math.max(0, frameDelta);

    const blend = themeBlendAt(this.elapsed);
    this.applyPalette(blend, view2d);
    this.updateBackdrop(blend, cameraZ, centerline, view2d);
  }

  private applyPalette(blend: number, view2d: number): void {
    const from = themeAt(this.previousIndex).palette;
    const to = themeAt(this.currentIndex).palette;
    const { scene, hemisphere, sun } = this.game;

    const background = scene.background as THREE.Color;
    this.mixColor(background, from.background, to.background, blend);
    if (view2d > 0) {
      this.mixColor(this.skyColor, from.sky2d, to.sky2d, blend);
      background.lerp(this.skyColor, view2d);
    }
    const fog = scene.fog as THREE.Fog;
    this.mixColor(fog.color, from.fog, to.fog, blend);
    fog.near = lerp(from.fogNear, to.fogNear, blend);
    fog.far = lerp(from.fogFar, to.fogFar, blend);

    this.mixColor(hemisphere.color, from.hemiSky, to.hemiSky, blend);
    this.mixColor(hemisphere.groundColor, from.hemiGround, to.hemiGround, blend);
    hemisphere.intensity = lerp(from.hemiIntensity, to.hemiIntensity, blend);
    this.mixColor(sun.color, from.sunColor, to.sunColor, blend);
    sun.intensity = lerp(from.sunIntensity, to.sunIntensity, blend);

    const { floorTop, floorSide, dash, band, rail, post } = this.track;
    this.mixColor(floorTop.color, from.floorTop, to.floorTop, blend);
    this.mixColor(floorSide.color, from.floorSide, to.floorSide, blend);
    this.mixColor(dash.color, from.dash, to.dash, blend);
    this.mixColor(band.color, from.band, to.band, blend);
    this.mixColor(rail.color, from.rail, to.rail, blend);
    this.mixColor(post.color, from.post, to.post, blend);
  }

  private mixColor(target: THREE.Color, from: number, to: number, blend: number): void {
    this.fromColor.setHex(from);
    this.toColor.setHex(to);
    target.lerpColors(this.fromColor, this.toColor, blend);
  }

  private updateBackdrop(
    blend: number,
    cameraZ: number,
    centerline: (z: number) => number,
    view2d: number,
  ): void {
    const centerX = centerline(cameraZ);
    const length = BACKDROP_LENGTH;
    const scaleY = lerp(1, BACKDROP_SCALE_2D, view2d);
    for (const entry of this.entries) {
      const weight =
        entry.themeIndex === this.currentIndex
          ? blend
          : entry.themeIndex === this.previousIndex
            ? 1 - blend
            : 0;
      entry.material.opacity = entry.layer.opacity * weight;
      const visible = weight > 0;
      // 剪影相对相机以 (1 - parallax) 的速度后退：偏移量按 length 循环，两份副本首尾相接
      const wrap = (((entry.layer.parallax * cameraZ) % length) + length) % length;
      const z0 = cameraZ - length / 2 - wrap;
      entry.meshes.forEach((mesh, i) => {
        mesh.visible = visible;
        if (!visible) return;
        const side = i < 2 ? -1 : 1;
        mesh.position.set(centerX + side * entry.layer.offset, 0, z0 + (i % 2) * length);
        mesh.scale.y = scaleY;
      });
    }
  }
}

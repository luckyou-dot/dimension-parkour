import * as THREE from 'three';
import { lerp } from '../core/math';
import { createRng } from '../core/rng';
import type { GameScene } from './SceneBuilder';
import { mergeParts, type GeometryPart } from './themes/geometry';
import { PAPER_DAYLIGHT } from './themes/PaperDaylight';
import {
  createFloorStrataTexture,
  createMeadowTexture,
  createOuterFieldTexture,
  createPaperGrainTexture,
  createRoadTexture,
} from './themes/surfaceTextures';
import { BACKDROP_LENGTH, type BackdropLayer } from './themes/types';

/**
 * 2D 侧视下远景剪影的纵向缩放：正交画面只有约 10m 高，不缩放的话剪影会占满整屏、
 * 看不到天际线；缩放后基线仍在地面以下（被地板侧壁挡住），看上去像从地平线后升起。
 */
const BACKDROP_SCALE_2D = 0.36;

/**
 * 2D 侧视的暖白「纸雾」雾效范围（m）：相机在赛道外侧 16m，切片内的赛道 / 障碍距相机约 17–18m，
 * 背景街景在 +x 5.3–12.8m 处（距相机约 21–29m）。把雾压到 20.4–44m 后：
 * 障碍完全不受雾影响，近景花草约 5–10% 纸雾、后排房屋约 20–35% 纸雾，形成纸雕层叠的景深分离。
 */
const FOG_2D_NEAR = 20.4;
const FOG_2D_FAR = 44;

/** 3D 纸云数量与循环跨度（m） */
const CLOUD_COUNT = 10;
const CLOUD_SPAN = 230;

interface CloudDef {
  x: number;
  y: number;
  z: number;
  scale: number;
  rot: number;
}

/** 主题共享的赛道材质：ChunkView 只负责摆放 */
export interface TrackMaterials {
  readonly floorTop: THREE.MeshStandardMaterial;
  readonly floorSide: THREE.MeshBasicMaterial;
  /** 赛道两侧草地（纸雕草坪贴图，3D 下可见、2D 隐藏） */
  readonly verge: THREE.MeshStandardMaterial;
  /** 赛道外沿奶油色路缘带（3D 下可见、2D 隐藏） */
  readonly curb: THREE.MeshBasicMaterial;
  readonly dash: THREE.MeshBasicMaterial;
  readonly band: THREE.MeshBasicMaterial;
  readonly rail: THREE.MeshBasicMaterial;
  /** 提灯边柱：几何自带顶点色，材质用纸纹相乘 */
  readonly post: THREE.MeshStandardMaterial;
}

interface BackdropEntry {
  readonly layer: BackdropLayer;
  readonly material: THREE.MeshBasicMaterial;
  /** P8 合并为每层 1 份（几何内含左右两侧 × 两份首尾相接副本）：每层 1 次绘制 */
  readonly mesh: THREE.Mesh;
}

/**
 * 把远景层几何复制成「左右两侧 × 前后两份」（x 平移 ±offset、z 平移 length）：
 * 每层只需 1 次绘制（原 4 次 → 1 次：每侧各两份首尾相接，再合并两侧）。
 */
function pairBackdropGeometry(
  source: THREE.BufferGeometry,
  length: number,
  offset: number,
): THREE.BufferGeometry {
  const position = source.getAttribute('position') as THREE.BufferAttribute;
  const src = position.array as Float32Array;
  const vertexCount = position.count;
  const copies = 4;
  const merged = new Float32Array(src.length * copies);
  for (let copy = 0; copy < copies; copy += 1) {
    const side = copy % 2 === 0 ? -1 : 1;
    const zShift = copy < 2 ? 0 : length;
    const base = copy * src.length;
    merged.set(src, base);
    for (let i = 0; i < vertexCount; i += 1) {
      const offsetIndex = base + i * 3;
      merged[offsetIndex] = (merged[offsetIndex] ?? 0) + side * offset;
      merged[offsetIndex + 2] = (merged[offsetIndex + 2] ?? 0) + zShift;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(merged, 3));
  return geometry;
}

/** 纸云几何：多团压扁的折面球紧密叠成一朵团云，顶点色烘出亮面奶油白与底面淡蓝灰 */
function createCloudGeometry(): THREE.BufferGeometry {
  const lobes: ReadonlyArray<readonly [number, number, number, number, number, number]> = [
    // x, y, z, radius, 高宽比, 颜色（紧密重叠成单体团云，底部略偏蓝灰）
    [-1.9, 0.06, 0.06, 1.42, 0.66, 0xf9fcff],
    [-0.55, 0.32, -0.05, 1.7, 0.72, 0xfdfeff],
    [0.95, 0.36, 0.08, 1.78, 0.74, 0xfffdf9],
    [2.35, 0.08, -0.04, 1.42, 0.64, 0xf8fcff],
    [0.15, -0.1, 0.22, 2.3, 0.54, 0xe4edf8],
    [-2.75, -0.14, 0, 1.05, 0.46, 0xe1ebf7],
    [3.0, -0.16, 0.06, 1.0, 0.44, 0xe1ebf7],
  ];
  const geometry = new THREE.IcosahedronGeometry(0.5, 1);
  const parts: GeometryPart[] = lobes.map(([x, y, z, radius, aspect, color]) => ({
    geometry,
    position: [x, y, z],
    scale: [radius * 2, radius * 2 * aspect, radius * 2 * 0.8],
    color,
  }));
  return mergeParts(parts);
}

/** 天空 3D 纸云配置（确定性随机，左右两侧与上方都有，制造视差与纵深） */
function createCloudDefs(): CloudDef[] {
  const rng = createRng(0xc10d5eed);
  const defs: CloudDef[] = [];
  for (let i = 0; i < CLOUD_COUNT; i += 1) {
    const side = i % 2 === 0 ? -1 : 1;
    defs.push({
      x: side * (20 + rng() * 52),
      y: 15 + rng() * 12,
      z: rng() * CLOUD_SPAN,
      scale: 1.15 + rng() * 1.25,
      rot: (rng() - 0.5) * 0.5,
    });
  }
  return defs;
}

/**
 * 主题管理（唯一主题「纸雕白昼」）：
 * - 调色板、天空渐变贴图、雾、灯光与共享赛道材质在构造时一次性应用；
 * - 远景剪影（六层纸雕山景）按视差系数循环平移，2D 侧视下纵向压扁；
 * - 赛道两侧远景田野平面 + 3D 纸云跟随镜头，消除地板外的空洞感；
 * - 路侧元素与路面细节按绝对 z 由 ChunkView 摆放（提前出现在前方），2D 下隐藏路侧。
 */
export class ThemeManager {
  /** 赛道共享材质：ChunkView 构造时传入 */
  public readonly track: TrackMaterials;

  private readonly game: GameScene;
  private readonly entries: BackdropEntry[] = [];
  private readonly theme = PAPER_DAYLIGHT;
  /** 地板外一直延伸到地平线的纸雕田野大平面（3D 可见、2D 隐藏） */
  private readonly fieldMesh: THREE.Mesh;
  /** 天空中的 3D 纸云（实例化，随镜头缓慢后退循环） */
  private readonly clouds: THREE.InstancedMesh;
  private readonly cloudDefs: readonly CloudDef[];
  private readonly cloudDummy = new THREE.Object3D();

  constructor(game: GameScene, clipPlanes: THREE.Plane[]) {
    this.game = game;
    const overlay = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
    const roadTex = createRoadTexture();
    roadTex.repeat.set(7.5, 7.5);
    const grain = createPaperGrainTexture();
    this.track = {
      floorTop: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: roadTex,
        roughness: 0.92,
        metalness: 0,
      }),
      floorSide: new THREE.MeshBasicMaterial({
        color: 0xffffff,
        map: createFloorStrataTexture(),
        side: THREE.DoubleSide,
      }),
      verge: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: createMeadowTexture(),
        roughness: 1,
        metalness: 0,
        // 左右两条草地条带的顶点绕向相反，必须双面可见（否则一侧会被背面剔除露出下面的路面）
        side: THREE.DoubleSide,
      }),
      curb: new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, ...overlay }),
      dash: new THREE.MeshBasicMaterial({ color: 0xffffff, ...overlay }),
      band: new THREE.MeshBasicMaterial({ color: 0xffffff, ...overlay }),
      rail: new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, ...overlay }),
      post: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        map: grain,
        roughness: 0.88,
        metalness: 0,
        clippingPlanes: clipPlanes,
      }),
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
      const mergedGeometry = pairBackdropGeometry(layer.geometry, BACKDROP_LENGTH, layer.offset);
      const mesh = new THREE.Mesh(mergedGeometry, material);
      mesh.frustumCulled = false;
      game.scene.add(mesh);
      this.entries.push({ layer, material, mesh });
    }

    // 地板外田野平面：360m 大平面，贴图 8×8 平铺（每块 45m）
    const fieldMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: createOuterFieldTexture(),
      roughness: 1,
      metalness: 0,
    });
    this.fieldMesh = new THREE.Mesh(new THREE.PlaneGeometry(360, 360), fieldMat);
    this.fieldMesh.rotation.x = -Math.PI / 2;
    this.fieldMesh.frustumCulled = false;
    game.scene.add(this.fieldMesh);

    // 3D 纸云
    const cloudMaterial = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.97,
      depthWrite: false,
      fog: false,
    });
    this.cloudDefs = createCloudDefs();
    this.clouds = new THREE.InstancedMesh(createCloudGeometry(), cloudMaterial, CLOUD_COUNT);
    this.clouds.frustumCulled = false;
    this.clouds.renderOrder = 1;
    game.scene.add(this.clouds);

    this.applyStatic();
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
    this.updateFog2d(view2d);
    this.updateBackdrop(cameraZ, centerline, view2d);
    this.updateField(cameraZ, centerline, view2d);
    this.updateClouds(cameraZ, centerline);
  }

  /** 2D 视角把雾的起止距离拉近到赛道后方，给街景退后一层暖白纸雾（3D 恢复主题雾） */
  private updateFog2d(view2d: number): void {
    const p = this.theme.palette;
    const fog = this.game.scene.fog as THREE.Fog;
    fog.near = lerp(p.fogNear, FOG_2D_NEAR, view2d);
    fog.far = lerp(p.fogFar, FOG_2D_FAR, view2d);
  }

  /** 一次性应用调色板：背景天空贴图 / 雾 / 半球光 / 太阳光 / 赛道共享材质 */
  private applyStatic(): void {
    const p = this.theme.palette;
    const { scene, hemisphere, sun, fill } = this.game;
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
    fill.color.setHex(0xb8d2ff);
    fill.intensity = 0.52;

    const { floorTop, floorSide, verge, curb, dash, band, rail } = this.track;
    floorTop.color.setHex(p.floorTop);
    floorSide.color.setHex(p.floorSide);
    verge.color.setHex(p.verge);
    curb.color.setHex(p.curb);
    dash.color.setHex(p.dash);
    band.color.setHex(p.band);
    rail.color.setHex(p.rail);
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
      const { layer, mesh } = entry;
      const elevation = layer.elevation ?? 0;
      // 剪影相对相机以 (1 - parallax) 的速度后退：偏移量按 length 循环，几何内含两份首尾相接副本 + 左右两侧
      const wrap = (((layer.parallax * cameraZ) % length) + length) % length;
      const z0 = cameraZ - length / 2 - wrap;
      mesh.position.set(centerX, elevation * scaleY, z0);
      mesh.scale.y = scaleY;
    }
  }

  private updateField(cameraZ: number, centerline: (z: number) => number, view2d: number): void {
    this.fieldMesh.visible = view2d < 0.5;
    if (!this.fieldMesh.visible) return;
    this.fieldMesh.position.set(centerline(cameraZ), -0.045, cameraZ + 100);
  }

  private updateClouds(cameraZ: number, centerline: (z: number) => number): void {
    const centerX = centerline(cameraZ);
    const dummy = this.cloudDummy;
    for (let i = 0; i < this.cloudDefs.length; i += 1) {
      const def = this.cloudDefs[i];
      if (def === undefined) continue;
      // 云朵基本静止在世界里（只保留 0.92 倍相对后退），从前方 40m 起循环铺到 270m 外
      const rel = 40 + ((((def.z - cameraZ * 0.92) % CLOUD_SPAN) + CLOUD_SPAN) % CLOUD_SPAN);
      dummy.position.set(centerX + def.x, def.y, cameraZ + rel);
      dummy.rotation.set(0, def.rot, 0);
      dummy.scale.set(def.scale, def.scale * 0.72, def.scale);
      dummy.updateMatrix();
      this.clouds.setMatrixAt(i, dummy.matrix);
    }
    this.clouds.instanceMatrix.needsUpdate = true;
  }
}

import * as THREE from 'three';
import { CONFIG } from '../app/config';
import { missileBand } from '../gameplay/projectiles/Missile';
import type { Projectile } from '../gameplay/projectiles/ProjectileSpawner';
import { warningProgress } from '../gameplay/projectiles/Warning';
import {
  boxPart,
  cylinderPart,
  diamondPart,
  extrudePart,
  merge,
  PAPER_TONES as T,
  part,
  type GeometryPart,
} from './models/paperKit';
import { obstaclePaletteFor } from './themes/obstaclePalette';
import {
  createArrowTapeTexture,
  createGroundLaneTexture,
  createPaperGrainTexture,
  createReticleTexture,
} from './themes/surfaceTextures';

/** 2D 代理所在的切片内侧面：朝 −X 的平面，位于中央切片内（与 ObstacleView 一致） */
const PROXY_X = CONFIG.world.sliceHalfWidth - 0.05;
/** 轨迹带沿 z 的分段数：按中心线采样，弯道上贴着车道走 */
const STRIP_SEGMENTS = 16;
/**
 * 导弹预警射线越过会合点、继续朝玩家一侧多画的一小段（m）：
 * 让箭头的「枪口」明确穿过会合点（之前误写成 meetZ + 1.5 = 反方向，射线在会合点前方 1.5m 就断了，
 * 红点悬在断口与玩家之间，预准就差了 1.5m）。
 */
const STRIP_OVERRUN = 1.5;
/** 地面警示车道贴图沿轨迹方向的一格长度（m）：一格 = 一个人字纹 */
const TAPE_TILE = 1.05;
/** 3D 贴地目标准星半径：走廊半宽 + 边距（m） */
const TARGET_RADIUS_MARGIN = 0.35;
/** 3D 地面警示车道：走廊两侧额外加宽（m）、向角色身后 / 会合点前方延伸（m）、离地高度（m） */
const GROUND_LANE_MARGIN = 0.26;
const GROUND_LANE_BEHIND = 0.6;
const GROUND_LANE_AHEAD = 1.15;
const GROUND_LANE_Y = 0.05;
/** 3D 激光光束：红色柔光带半宽（m，收细到 0.065 → 整条柔光仅 13cm 宽，避免沿视线看成一条粗红杠） */
const LASER_GLOW_HALF = 0.065;
/** 2D 流动箭头带的高度（m）、贴图一格长度（m）、相对红线的相机侧偏移（m） */
const PROXY_FLOW_HEIGHT = 0.22;
const PROXY_FLOW_TILE = 0.95;
const PROXY_FLOW_LIFT = 0.028;
/** 2D 目标准星的世界直径（m）：从接近时的放大收紧到贴合角色的尺寸 */
const PROXY_RETICLE_MAX = 2.05;
const PROXY_RETICLE_MIN = 1.08;
/** 2D 细激光线的外包络光晕高度（m） */
const PROXY_BAND_HEIGHT = 0.12;
/** 预警闪烁频率（Hz）：刚生成时慢闪，越临近命中闪得越快 */
const WARN_FLASH_MIN_HZ = 6;
const WARN_FLASH_MAX_HZ = 18;
/** 预警透明度的基础 / 闪烁幅度 / 随进度追加的亮度（0–1） */
const WARN_BASE_OPACITY = 0.55;
const WARN_FLASH_AMPLITUDE = 0.3;
const WARN_PROGRESS_OPACITY = 0.35;
/** 激光射线（中心线 / 亮芯）的半宽（m）与从带面抬起的离地量（m）：高于带面避免深度冲突 */
const STRIP_LINE_WIDTH = 0.035;
const RAY_LIFT = 0.02;
/** 射线亮芯的最低不透明度：即使带面暗下去，红线也始终清晰可见 */
const RAY_BASE_OPACITY = 0.55;
const RAY_PROGRESS_OPACITY = 0.45;
/** 2D 代理里的红线亮芯宽度（相对细光束高度的比例）与亮芯占细红线的比例 */
const PROXY_RAY_HEIGHT_RATIO = 0.34;
const PROXY_RAY_CORE_RATIO = 0.42;
/** 2D 独立红线的粗细（m）：侧视里是一条纤细激光（2026-12-19 二次迭代：0.16 → 0.075） */
const PROXY_RAY_WIDTH = 0.075;
/** 导弹可视弹体半径相对判定半径的比例：略瘦于判定盒，让尾翼 / 弹翼伸出弹体、读得出「判定的就是画出来的」 */
const VISUAL_BODY_RATIO = 0.72;

export interface ProjectileViewContext {
  /** 当前是否为 2D 切片视图：飞行物收拢到中道，预警改用切片内侧面的扁平代理 */
  readonly view2d: boolean;
  /** 中心线在世界 x 上的位置 */
  readonly centerline: (z: number) => number;
  /** 中心线斜率 dx/dz */
  readonly slopeAt: (z: number) => number;
  /** 表现用时间（s）：预警闪烁 / 尾焰脉动 */
  readonly time: number;
  /**
   * 角色当前 z：2D 侧视的预警射线一直射到角色身上（而不是止于会合点——
   * 会合点在玩家前方约 15m，正在 2D 画面右边界之外，看不到）。
   * 缺省 0（单测不传时射线射到 z = 0）。
   */
  readonly playerZ?: number;
}

interface Slot {
  /** 弹体（真实几何）：原点在导弹中心 */
  readonly group: THREE.Group;
  readonly missile: THREE.Group;
  /** 尾焰（挂在 missile 下，随 time 脉动） */
  readonly flame: THREE.Group;
  /** 竖直尾翼：高度按低空 / 高空导弹的判定盒缩放，「画出来的就是判定的」 */
  readonly fin: THREE.Mesh;
  /** 3D 轨迹（导弹）：淡红命中走廊带面 + 红色激光细线（ray）+ 白金亮芯（rayBand）+ 红色柔光（laserGlow） */
  readonly strip: THREE.Mesh;
  readonly ray: THREE.Line;
  readonly rayBand: THREE.Mesh;
  readonly laserGlow: THREE.Mesh;
  /** 3D 会合点的红点（挂在 root 下，用世界坐标摆放） */
  readonly dot: THREE.Mesh;
  readonly stripPositions: THREE.BufferAttribute;
  readonly rayPositions: THREE.BufferAttribute;
  readonly rayBandPositions: THREE.BufferAttribute;
  readonly laserGlowPositions: THREE.BufferAttribute;
  /** 3D 地面警示车道（挂在 strip 下）：从角色脚下延伸到会合点目标的贴地人字纹车道 */
  readonly warnLanePositions: THREE.BufferAttribute;
  readonly warnLaneUvs: THREE.BufferAttribute;
  /**
   * 3D 会合点目标组（挂在 strip 下）：
   * 地面分段圆环（贴地缓慢旋转）+ 面向相机的锁定向外环（奶油刻度 + 朱红弧）
   * + 随进度扩张锁定的内环 + 地面到弹道端点的垂直定位光线。
   */
  readonly gateGroup: THREE.Group;
  readonly targetOuter: THREE.Mesh;
  readonly reticleOuter: THREE.Mesh;
  readonly reticleInner: THREE.Mesh;
  readonly dropLine: THREE.Mesh;
  /** 2D 轨迹带（导弹）：切片内侧面的红色条带 */
  readonly proxyBand: THREE.Mesh;
  readonly proxyBandRay: THREE.Mesh;
  /** 2D 独立红线（导弹）：与本体同高、从弹体射到会合点的细长条（侧视下就是一条激光） */
  readonly proxyRay: THREE.Mesh;
  readonly proxyRayCore: THREE.Mesh;
  /** 2D 目标准星（导弹）：落在角色身上的准星圆盘，随预警收紧 */
  readonly proxyDot: THREE.Mesh;
  /** 2D 流动箭头带（导弹）：沿激光线朝角色滚动的人字纹 */
  readonly proxyFlow: THREE.Mesh;
  readonly proxyFlowPositions: THREE.BufferAttribute;
  readonly proxyFlowUvs: THREE.BufferAttribute;
}

/** 索引几何转非索引并重算法线 → 硬折面（纸雕 / 低面数造型） */
function faceted(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const flat = geometry.index === null ? geometry : geometry.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

/**
 * 3D 会合点地面准星外环（本地 XZ 平面，中心在原点）：
 * 8 段分段环（朱红 / 奶油交替）+ 四向琥珀刻度 + 斜向小菱形。像激光指示器投在地上的落点靶心。
 */
function createTargetOuterGeometry(radius: number): THREE.BufferGeometry {
  const parts: GeometryPart[] = [];
  const arcs = 8;
  for (let i = 0; i < arcs; i += 1) {
    const start = (i / arcs) * Math.PI * 2;
    const arc = (Math.PI * 2) / arcs - 0.16;
    parts.push(
      part(
        new THREE.RingGeometry(radius * 0.88, radius, 5, 1, start, arc),
        i % 2 === 0 ? 0xe6402c : 0xfff3dc,
        [0, 0, 0],
        [-Math.PI / 2, 0, 0],
      ),
    );
  }
  for (let k = 0; k < 4; k += 1) {
    const angle = (k * Math.PI) / 2;
    const tickR = radius + 0.14;
    parts.push(
      boxPart(0.055, 0.03, 0.24, Math.sin(angle) * tickR, 0.02, Math.cos(angle) * tickR, 0xffc45a, [
        0,
        angle,
        0,
      ]),
    );
    const diagAngle = angle + Math.PI / 4;
    parts.push(
      diamondPart(
        0.16,
        0.16,
        0.03,
        Math.sin(diagAngle) * radius * 0.94,
        0.03,
        Math.cos(diagAngle) * radius * 0.94,
        0xfff3dc,
        [-Math.PI / 2, 0, 0],
      ),
    );
  }
  return merge(parts);
}

/**
 * 3D 锁定准星外环（面向相机的 XY 平面，半径 = 命中走廊半宽）：
 * 四段朱红弧（四向留出缺口）+ 伸出的奶油十字刻度 + 中心小菱形。
 * 比地面贴花更抗追尾视角的透视压扁，一眼认出「激光锁在这里」。
 */
function createReticleOuterGeometry(radius: number): THREE.BufferGeometry {
  const parts: GeometryPart[] = [];
  const red = 0xe6402c;
  const cream = 0xfff3dc;
  for (let i = 0; i < 4; i += 1) {
    const start = (i * Math.PI) / 2 + 0.2;
    parts.push(part(new THREE.RingGeometry(radius * 0.9, radius, 8, 1, start, Math.PI / 2 - 0.4), red));
  }
  // 四向刻度：从环外沿伸出的细线 + 环内短刻度
  const outerLen = 0.3;
  const outerR = radius + outerLen / 2 + 0.02;
  const innerLen = 0.14;
  const innerR = radius * 0.9 - innerLen / 2 - 0.02;
  for (const s of [-1, 1] as const) {
    parts.push(
      boxPart(outerLen, 0.05, 0.04, s * outerR, 0, 0, cream),
      boxPart(0.05, outerLen, 0.04, 0, s * outerR, 0, cream),
      boxPart(innerLen, 0.045, 0.04, s * innerR, 0, 0, cream),
      boxPart(0.045, innerLen, 0.04, 0, s * innerR, 0, cream),
    );
  }
  parts.push(diamondPart(0.12, 0.12, 0.04, 0, 0, 0, 0xffc45a));
  return merge(parts);
}

/** 3D 锁定准星内环（琥珀细环；scale 从 0.12 随进度扩张到 1.0 = 与外环重合锁定完成） */
function createReticleInnerGeometry(radius: number): THREE.BufferGeometry {
  return merge([
    part(new THREE.RingGeometry(radius * 0.78, radius * 0.9, 28), 0xffc45a, [0, 0, 0.01]),
  ]);
}

/** 3D 弹道落点的垂直定位光线（单位高度、底面在 y = 0）：把空中激光端点投到地面准星中心 */
function createDropLineGeometry(): THREE.BufferGeometry {
  return merge([boxPart(0.045, 1, 0.045, 0, 0.5, 0, 0xfff3dc)]);
}

/**
 * 飞行物外观（2026-12-19 建模升级 + 预瞄重构 + 第十一批移除陨石）：
 * 对象池里每个槽位一套导弹网格，按生成器的槽位一一对应，不在运行期分配。
 *
 * - 导弹：折面纸雕火箭（琥珀折面弹体 + 朱红尖锥 + 十字弹翼 + 纵尾翼 + 奶油 / 墨色环带 + 橙黄双层尾焰），
 *   尾翼高度 = 判定盒高度（低空 / 高空 0.45m）；
 * - 3D 预警：与弹体中心同高的纤细红白激光（红线 + 0.07m 白金亮芯 + 0.13m 红色柔光，越过会合点朝玩家侧
 *   延伸 1.5m）+ 极淡红命中走廊薄雾 + 贴地警示车道（细边界线 + 稀疏人字纹）+ 会合点目标组
 *   （贴地分段圆环 / 面向相机的锁定准星外环与随进度扩张内环 / 垂直定位光线）；
 * - 2D 预警：收拢到中道，切片内侧面同高的半透明光晕 + 纤细红线（0.075m）+ 亮芯 + 流动箭头带 + 目标准星，
 *   一直射到角色身上（playerZ）。
 *
 * 2D 下导弹收拢到中道显示：碰撞盒投影到中道，画在原车道会「看不见却会受击」。
 */
export class ProjectileView {
  private readonly root = new THREE.Group();
  private readonly slots: Slot[] = [];
  private readonly outline: THREE.LineBasicMaterial;
  /** 预警贴图（滚动 / 旋转由 update 推进） */
  private readonly arrowTexture: THREE.DataTexture;
  private readonly groundWarningTexture: THREE.DataTexture;
  private readonly reticleTexture: THREE.DataTexture;
  /** 3D 会合点地面准星 / 定位光线材质（顶点色 + 统一脉动不透明度） */
  private readonly gateMaterial: THREE.MeshBasicMaterial;
  /** 3D 地面警示车道材质（透明底边界线 + 人字纹，贴地铺设） */
  private readonly groundWarnMaterial: THREE.MeshBasicMaterial;
  /** 2D 流动箭头带 / 目标准星材质 */
  private readonly proxyFlowMaterial: THREE.MeshBasicMaterial;
  private readonly proxyReticleMaterial: THREE.MeshBasicMaterial;

  constructor(scene: THREE.Scene, clipPlanes: THREE.Plane[]) {
    // 飞行物用纸雕白昼的 3D 调色板：预警与弹体取最醒目的红色系
    const palette = obstaclePaletteFor('3d');
    const { length, radius } = CONFIG.projectiles.missile;

    const clipped = <T extends THREE.Material>(material: T): T => {
      material.clippingPlanes = clipPlanes;
      return material;
    };
    this.arrowTexture = createArrowTapeTexture();
    this.reticleTexture = createReticleTexture();
    // 3D 命中走廊：一层很淡的红色「危险区域」薄雾（追尾视角下只是淡淡的命中宽度提示，
    // 不再用花哨的整条带纹——主视觉交给细激光与地面落点靶心）
    const stripMaterial = clipped(
      new THREE.MeshBasicMaterial({
        color: 0xff4b33,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    // 细激光外圈的红色柔光带（白色亮芯外再包一层细红晕，读作瞄准激光）
    const laserGlowMaterial = clipped(
      new THREE.MeshBasicMaterial({
        color: 0xff4430,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.gateMaterial = clipped(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        vertexColors: true,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    // 3D 地面警示车道：透明底 + 两侧边界线 + 人字纹箭头（离地 5cm + polygonOffset 压过路面 / 速度带，
    // 透明间隙让断崖 / 崩塌洞口依然可见）
    this.groundWarningTexture = createGroundLaneTexture();
    this.groundWarnMaterial = clipped(
      new THREE.MeshBasicMaterial({
        map: this.groundWarningTexture,
        color: 0xffffff,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -5,
        polygonOffsetUnits: -5,
      }),
    );
    this.proxyFlowMaterial = clipped(
      new THREE.MeshBasicMaterial({
        map: this.arrowTexture,
        color: 0xffffff,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      }),
    );
    this.proxyReticleMaterial = clipped(
      new THREE.MeshBasicMaterial({
        map: this.reticleTexture,
        color: 0xffffff,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    const body = clipped(
      new THREE.MeshStandardMaterial({
        color: palette.slow,
        emissive: palette.slow,
        emissiveIntensity: 0.5,
        roughness: 0.42,
        metalness: 0.16,
      }),
    );
    const danger = clipped(
      new THREE.MeshStandardMaterial({
        color: palette.gapEdge,
        emissive: palette.gapEdge,
        emissiveIntensity: 0.55,
        roughness: 0.46,
        metalness: 0.14,
      }),
    );
    // 多配色纸雕零件（奶油环带 / 墨色视窗 / 琥珀徽记）
    const paper = clipped(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        map: createPaperGrainTexture(),
        roughness: 0.74,
        metalness: 0.04,
      }),
    );
    // 尾焰用普通混合（浅色天空 / 纸面背景上加色混合会直接泛白，看不出火焰轮廓）
    const flameOuter = clipped(
      new THREE.MeshBasicMaterial({
        color: 0xff6a2a,
        transparent: true,
        opacity: 0.86,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    const flameCore = clipped(
      new THREE.MeshBasicMaterial({
        color: 0xffe07a,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    const warn = clipped(
      new THREE.MeshBasicMaterial({
        color: palette.gapEdge,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.outline = new THREE.LineBasicMaterial({ color: 0xffffff });

    const plane = new THREE.PlaneGeometry(1, 1);
    const planeEdges = new THREE.EdgesGeometry(plane);

    // ---- 导弹纸雕模型（共享几何） ----
    const rv = radius * VISUAL_BODY_RATIO;
    const noseLen = 0.42;
    const bodyLen = length - noseLen - 0.16;
    const noseZ = -length / 2;
    const bodyCenterZ = noseZ + noseLen + bodyLen / 2;
    const bodyGeometry = faceted(
      new THREE.CylinderGeometry(rv, rv, bodyLen, 8).rotateX(Math.PI / 2),
    ).translate(0, 0, bodyCenterZ);
    const noseGeometry = faceted(
      new THREE.ConeGeometry(rv, noseLen, 8).rotateX(-Math.PI / 2),
    ).translate(0, 0, noseZ + noseLen / 2);
    // 纵尾翼（几何 y ∈ [-0.5, 0.5]：缩放 y = 判定盒高度后恰好在盒内上下边界）
    const finGeometry = merge([
      extrudePart(
        [
          [-0.18, 0.08],
          [0.28, 0.08],
          [0.36, 0.5],
          [0.14, 0.5],
        ],
        0.055,
        0,
        0,
        0,
        undefined,
        [0, -Math.PI / 2, 0],
      ),
      extrudePart(
        [
          [-0.12, -0.08],
          [0.26, -0.08],
          [0.32, -0.5],
          [0.16, -0.5],
        ],
        0.055,
        0,
        0,
        0,
        undefined,
        [0, -Math.PI / 2, 0],
      ),
    ]);
    // 水平弹翼（左右后掠；厚度沿 y，展向恰好落在判定盒宽度 ±radius 内）
    const wingGeometry = merge([
      extrudePart(
        [
          [0.03, 0.2],
          [radius * 0.98, -0.08],
          [radius * 0.98, -0.24],
          [0.03, -0.2],
        ],
        0.055,
        0,
        0,
        0,
        undefined,
        [-Math.PI / 2, 0, 0],
      ),
      extrudePart(
        [
          [-0.03, 0.2],
          [-radius * 0.98, -0.08],
          [-radius * 0.98, -0.24],
          [-0.03, -0.2],
        ],
        0.055,
        0,
        0,
        0,
        undefined,
        [-Math.PI / 2, 0, 0],
      ),
    ]);
    const band = (bandRadius: number, bandLength: number, z: number, color: number): GeometryPart =>
      cylinderPart(bandRadius, bandRadius, bandLength, 8, 0, -bandLength / 2, z, color, [
        Math.PI / 2,
        0,
        0,
      ]);
    const missileAccentGeometry = merge([
      band(rv + 0.008, 0.11, bodyCenterZ - 0.3, T.cream),
      band(rv + 0.01, 0.08, bodyCenterZ - 0.02, T.ink),
      diamondPart(0.14, 0.14, 0.03, 0, 0.1, bodyCenterZ + 0.22, T.amber, [-Math.PI / 2, 0, 0]),
      band(rv + 0.008, 0.09, bodyCenterZ + 0.3, T.cream),
      // 尾喷口：朱红收口 + 奶油细环
      cylinderPart(rv * 0.82, rv * 1.02, 0.18, 8, 0, -0.09, length / 2 - 0.09, palette.gapEdge, [
        Math.PI / 2,
        0,
        0,
      ]),
      band(rv * 0.9 + 0.012, 0.045, length / 2 - 0.185, T.cream),
    ]);
    // 火焰（尾喷口向 +z 喷出）
    const outerFlameGeo = faceted(
      new THREE.ConeGeometry(0.19, 0.8, 8, 1, true).rotateX(Math.PI / 2),
    ).translate(0, 0, 0.4);
    const innerFlameGeo = faceted(
      new THREE.ConeGeometry(0.1, 0.5, 8, 1, true).rotateX(Math.PI / 2),
    ).translate(0, 0, 0.25);
    const glowGeo = new THREE.IcosahedronGeometry(0.13, 0);

    // ---- 导弹预瞄附加几何（3D 会合点地面准星外环 / 内环 / 垂直定位光线） ----
    const halfSpan = radius + CONFIG.player.radius;
    const targetRadius = halfSpan + TARGET_RADIUS_MARGIN;
    const targetOuterGeometry = createTargetOuterGeometry(targetRadius);
    const reticleOuterGeometry = createReticleOuterGeometry(halfSpan);
    const reticleInnerGeometry = createReticleInnerGeometry(halfSpan);
    const dropLineGeometry = createDropLineGeometry();

    const real = (mesh: THREE.Mesh): THREE.Mesh => {
      mesh.userData.part = 'real';
      return mesh;
    };
    /** 切片内侧面 x = PROXY_X 上朝 −X 的扁平代理，一律带白色描边 */
    const proxy = (material: THREE.Material): THREE.Mesh => {
      const mesh = new THREE.Mesh(plane, material);
      mesh.rotation.y = -Math.PI / 2;
      mesh.userData.part = 'proxy';
      const edge = new THREE.LineSegments(planeEdges, this.outline);
      edge.position.z = 0.02;
      mesh.add(edge);
      return mesh;
    };

    for (let i = 0; i < CONFIG.projectiles.poolSize; i += 1) {
      const group = new THREE.Group();

      // 导弹：children[0] = 弹体、[1] = 弹头、[2] = 纵尾翼（测试按此下标读取决定高度的尾翼）
      const missile = new THREE.Group();
      const bodyMesh = real(new THREE.Mesh(bodyGeometry, body));
      const nose = real(new THREE.Mesh(noseGeometry, danger));
      const fin = real(new THREE.Mesh(finGeometry, danger));
      fin.position.z = 0.36;
      const wing = real(new THREE.Mesh(wingGeometry, danger));
      wing.position.z = 0.42;
      const missileAccent = real(new THREE.Mesh(missileAccentGeometry, paper));
      const flame = new THREE.Group();
      flame.position.z = length / 2 - 0.02;
      const outerFlame = real(new THREE.Mesh(outerFlameGeo, flameOuter));
      const innerFlame = real(new THREE.Mesh(innerFlameGeo, flameCore));
      const flameGlow = real(new THREE.Mesh(glowGeo, flameOuter));
      flameGlow.position.z = 0.06;
      flame.add(outerFlame, innerFlame, flameGlow);
      missile.add(bodyMesh, nose, fin, wing, missileAccent, flame);
      group.add(missile);

      const stripPositions = new THREE.BufferAttribute(
        new Float32Array((STRIP_SEGMENTS + 1) * 2 * 3),
        3,
      );
      const stripGeometry = new THREE.BufferGeometry();
      stripGeometry.setAttribute('position', stripPositions);
      const indices: number[] = [];
      for (let s = 0; s < STRIP_SEGMENTS; s += 1) {
        const a = s * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      stripGeometry.setIndex(indices);
      const strip = new THREE.Mesh(stripGeometry, stripMaterial);
      strip.frustumCulled = false;
      strip.userData.part = 'real';
      // 激光射线中心线：比带面更亮、更实，让轨迹看起来就是一条指向会合点的红线
      const rayPositions = new THREE.BufferAttribute(
        new Float32Array((STRIP_SEGMENTS + 1) * 3),
        3,
      );
      const rayGeometry = new THREE.BufferGeometry();
      rayGeometry.setAttribute('position', rayPositions);
      const ray = new THREE.Line(
        rayGeometry,
        clipped(
          new THREE.LineBasicMaterial({
            color: palette.gapEdge,
            transparent: true,
            opacity: 1,
            depthWrite: false,
          }),
        ),
      );
      ray.frustumCulled = false;
      ray.userData.part = 'ray';
      strip.add(ray);
      // 细线射线本体：线的像素宽度在 Windows 下恒为 1px，叠一条几何细带保证远处也看得见
      const rayBandGeometry = new THREE.BufferGeometry();
      const rayBandPositions = new THREE.BufferAttribute(
        new Float32Array((STRIP_SEGMENTS + 1) * 2 * 3),
        3,
      );
      rayBandGeometry.setAttribute('position', rayBandPositions);
      rayBandGeometry.setIndex(indices);
      const rayBand = new THREE.Mesh(
        rayBandGeometry,
        clipped(
          new THREE.MeshBasicMaterial({
            color: 0xfff1c0,
            transparent: true,
            opacity: 0.95,
            depthWrite: false,
            side: THREE.DoubleSide,
          }),
        ),
      );
      rayBand.frustumCulled = false;
      rayBand.userData.part = 'ray';
      rayBand.renderOrder = 2;
      strip.add(rayBand);
      // 激光外圈红色柔光带：比亮芯略宽，让细光束在浅色纸面上依旧醒目而不显粗
      const laserGlowPositions = new THREE.BufferAttribute(
        new Float32Array((STRIP_SEGMENTS + 1) * 2 * 3),
        3,
      );
      const laserGlowGeometry = new THREE.BufferGeometry();
      laserGlowGeometry.setAttribute('position', laserGlowPositions);
      laserGlowGeometry.setIndex(indices);
      const laserGlow = new THREE.Mesh(laserGlowGeometry, laserGlowMaterial);
      laserGlow.frustumCulled = false;
      laserGlow.userData.part = 'laserGlow';
      laserGlow.renderOrder = 1;
      strip.add(laserGlow);

      // 3D 地面警示车道（挂在 strip 下）：从角色脚下延伸到会合点靶心的贴地人字纹车道，
      // 追尾视角下不再像悬空细带那样被压成一条视线（地面上是清晰的大梯形）
      const warnLanePositions = new THREE.BufferAttribute(
        new Float32Array((STRIP_SEGMENTS + 1) * 2 * 3),
        3,
      );
      const warnLaneUvs = new THREE.BufferAttribute(new Float32Array((STRIP_SEGMENTS + 1) * 2 * 2), 2);
      const warnLaneGeometry = new THREE.BufferGeometry();
      warnLaneGeometry.setAttribute('position', warnLanePositions);
      warnLaneGeometry.setAttribute('uv', warnLaneUvs);
      warnLaneGeometry.setIndex(indices);
      const warnLane = new THREE.Mesh(warnLaneGeometry, this.groundWarnMaterial);
      warnLane.frustumCulled = false;
      warnLane.userData.part = 'warnLane';
      strip.add(warnLane);

      // 3D 会合点目标组（挂在 strip 下，随 strip 一起显隐）：
      // 地面分段圆环 + 面向相机的锁定准星（外环 / 随进度扩张的内环）+ 地面到弹道的垂直定位光线
      const gateGroup = new THREE.Group();
      gateGroup.userData.part = 'warnGate';
      const targetOuter = new THREE.Mesh(targetOuterGeometry, this.gateMaterial);
      targetOuter.position.y = 0.065;
      targetOuter.userData.part = 'warnTargetOuter';
      const reticleOuter = new THREE.Mesh(reticleOuterGeometry, this.gateMaterial);
      reticleOuter.userData.part = 'warnReticleOuter';
      const reticleInner = new THREE.Mesh(reticleInnerGeometry, this.gateMaterial);
      reticleInner.position.z = 0.01;
      reticleInner.userData.part = 'warnReticleInner';
      const dropLine = new THREE.Mesh(dropLineGeometry, this.gateMaterial);
      dropLine.userData.part = 'warnDrop';
      gateGroup.add(targetOuter, reticleOuter, reticleInner, dropLine);
      strip.add(gateGroup);

      const proxyBand = proxy(warn);
      // 代理里的亮芯：普通子 Mesh（不带旋转——父 proxyBand 已转到 ZY 平面；原先用 proxy()
      // 会再转一次 −π/2，两次叠加成朝 Z 的薄片，侧视几乎看不见）
      const proxyBandRay = new THREE.Mesh(
        plane,
        clipped(
          new THREE.MeshBasicMaterial({
            color: 0xfff1c0,
            transparent: true,
            opacity: 0.9,
            depthWrite: false,
            side: THREE.DoubleSide,
          }),
        ),
      );
      proxyBandRay.userData.part = 'proxyRay';
      proxyBandRay.position.set(0, 0, 0.02);
      proxyBand.add(proxyBandRay);

      // 2D 独立红线：与本体同高、从弹体射到会合点（切片内侧面的细长条 + 亮芯）
      const proxyRay = proxy(
        clipped(
          new THREE.MeshBasicMaterial({
            color: palette.gapEdge,
            transparent: true,
            opacity: 0.95,
            depthWrite: false,
            side: THREE.DoubleSide,
          }),
        ),
      );
      proxyRay.userData.part = 'proxyRay';
      // 亮芯：普通子 Mesh（不要用 proxy()——父 proxyRay 已旋转 −π/2，再用会双重旋转）
      const proxyRayCore = new THREE.Mesh(
        plane,
        clipped(
          new THREE.MeshBasicMaterial({
            color: 0xfff1c0,
            transparent: true,
            opacity: 1,
            depthWrite: false,
            side: THREE.DoubleSide,
          }),
        ),
      );
      proxyRayCore.userData.part = 'proxyRayCore';
      proxyRayCore.position.set(0, 0, 0.02);
      proxyRay.add(proxyRayCore);

      // 2D 目标准星：贴在切片内侧面的奶油 / 朱红准星贴图，落在角色身上、随预警收紧
      const proxyDot = new THREE.Mesh(plane, this.proxyReticleMaterial);
      proxyDot.rotation.y = -Math.PI / 2;
      proxyDot.userData.part = 'proxyDot';

      // 2D 流动箭头带：沿红线朝角色滚动的人字纹（四顶点条带，逐帧重写端点）
      const proxyFlowPositions = new THREE.BufferAttribute(new Float32Array(4 * 3), 3);
      const proxyFlowUvs = new THREE.BufferAttribute(new Float32Array(4 * 2), 2);
      const proxyFlowGeometry = new THREE.BufferGeometry();
      proxyFlowGeometry.setAttribute('position', proxyFlowPositions);
      proxyFlowGeometry.setAttribute('uv', proxyFlowUvs);
      proxyFlowGeometry.setIndex([0, 2, 1, 1, 2, 3]);
      const proxyFlow = new THREE.Mesh(proxyFlowGeometry, this.proxyFlowMaterial);
      proxyFlow.frustumCulled = false;
      proxyFlow.userData.part = 'proxyFlow';

      // 3D 会合点的「红点」：小圆盘朝向相机（挂在 strip 下，用世界坐标直接摆）
      const dot = new THREE.Mesh(
        new THREE.CircleGeometry(0.18, 16),
        clipped(
          new THREE.MeshBasicMaterial({
            color: 0xff2a2a,
            transparent: true,
            opacity: 1,
            depthWrite: false,
            side: THREE.DoubleSide,
          }),
        ),
      );
      dot.userData.part = 'dot';

      // root 子节点下标（测试按此顺序读取）：0 group / 1 strip / 2 proxyBand / 3 proxyRay / 4 proxyDot / 5 dot / 6 proxyFlow
      this.root.add(group, strip, proxyBand, proxyRay, proxyDot, dot, proxyFlow);
      this.slots.push({
        group,
        missile,
        flame,
        fin,
        strip,
        ray,
        rayBand,
        dot,
        stripPositions,
        rayPositions,
        rayBandPositions,
        laserGlowPositions,
        laserGlow,
        warnLanePositions,
        warnLaneUvs,
        gateGroup,
        targetOuter,
        reticleOuter,
        reticleInner,
        dropLine,
        proxyBand,
        proxyBandRay,
        proxyRay,
        proxyRayCore,
        proxyDot,
        proxyFlow,
        proxyFlowPositions,
        proxyFlowUvs,
      });
    }

    this.hideAll();
    scene.add(this.root);
  }

  /** 每帧同步：projectiles 是生成器的槽位数组（与本视图的槽位一一对应） */
  update(projectiles: readonly Projectile[], context: ProjectileViewContext): void {
    const { view2d, centerline, slopeAt, time } = context;
    const playerZ = context.playerZ ?? 0;
    const { radius } = CONFIG.projectiles.missile;
    const stripHalf = radius + CONFIG.player.radius;
    // 预警贴图动画：贴地车道 / 2D 流动箭头朝玩家推进（offset 增大 = 纹样向 −u 移动）；目标准星缓慢自转
    this.arrowTexture.offset.x = time * 2.2;
    this.groundWarningTexture.offset.x = time * 1.5;
    this.reticleTexture.rotation = time * 0.7;
    // 共享预警材质每帧只由「进度最大的那枚」驱动：多枚同时在场时，最接近命中一定最亮
    let driverProgress = -1;
    let driverPulse = 0;

    for (let i = 0; i < this.slots.length; i += 1) {
      const slot = this.slots[i];
      const projectile = projectiles[i];
      if (slot === undefined) continue;
      if (projectile === undefined || !projectile.active) {
        this.hide(slot);
        continue;
      }

      const laneX = view2d ? 0 : projectile.x;
      const z = projectile.z;
      const progress = warningProgress(projectile.warning);
      // 预警闪烁频率（Hz）：预警进度 0→1 时从 6Hz 提到 18Hz（越临近命中闪得越快）
      const flashHz = WARN_FLASH_MIN_HZ + (WARN_FLASH_MAX_HZ - WARN_FLASH_MIN_HZ) * progress;
      const pulse =
        WARN_BASE_OPACITY +
        WARN_FLASH_AMPLITUDE * (0.5 + 0.5 * Math.sin(time * Math.PI * 2 * flashHz));
      if (progress > driverProgress) {
        driverProgress = progress;
        driverPulse = pulse;
      }

      // 弹体
      slot.group.visible = true;
      slot.group.position.set(centerline(z) + laneX, projectile.y, z);
      slot.group.rotation.y = Math.atan(slopeAt(z));
      slot.missile.visible = true;
      const band = missileBand(projectile.kind);
      slot.fin.scale.y = band.height;
      // 尾焰脉动（抖动幅度克制，不改变弹体轮廓）
      const flicker = 0.84 + 0.18 * Math.sin(time * 38 + i * 1.7);
      slot.flame.scale.set(
        0.94 + 0.08 * Math.sin(time * 29 + i),
        0.94 + 0.08 * Math.sin(time * 31 + i * 2),
        flicker,
      );

      // 导弹预瞄（2026-12-19 二次迭代：去掉「悬空方框 / 警示纸带 / 浮动菱形」的杂乱观感）：
      // 一条纤细的红白激光从导弹射向会合点（极淡红命中走廊薄雾 + 红晕 + 白金亮芯），
      // 地面一条轻盈的车道警示带（细边界线 + 稀疏人字纹）引到会合点的圆形落点靶心；
      // 靶心内环随预警进度扩张到外环（锁定完成），一根垂直定位光线把空中激光端点投到靶心中心。
      const stripEnd = projectile.meetZ - STRIP_OVERRUN;
      const stripVisible = !view2d && z > projectile.meetZ - 0.2;
      slot.strip.visible = stripVisible;
      slot.dot.visible = stripVisible;
      if (stripVisible) {
        this.updateStrip(slot, z, stripEnd, laneX, stripHalf, projectile.y, centerline, slopeAt);
        // 贴地警示车道：从角色脚下（略向身后）一直铺到会合点靶心边缘
        this.updateGroundLane(
          slot,
          playerZ - GROUND_LANE_BEHIND,
          projectile.meetZ + GROUND_LANE_AHEAD,
          laneX,
          stripHalf + GROUND_LANE_MARGIN,
          centerline,
          slopeAt,
        );
        const meetX = centerline(projectile.meetZ);
        const gateY = CONFIG.world.groundY;
        slot.gateGroup.position.set(meetX, gateY, projectile.meetZ);
        slot.gateGroup.rotation.y = Math.atan(slopeAt(projectile.meetZ));
        // 地面分段圆环：贴地（近处读作落点圈），缓慢旋转扫描
        slot.targetOuter.position.x = laneX;
        slot.targetOuter.rotation.y = time * 0.7;
        // 面向相机的锁定准星：外环固定在激光端点高度（抗透视压扁），内环随进度扩张到与外环重合
        const reticleY = projectile.y - gateY;
        slot.reticleOuter.position.set(laneX, reticleY, 0.06);
        // 外环轻微呼吸缩放（2.2Hz，慢于闪烁），让准星在金币 / 速度箭头的热闹车道里更抓眼
        const breath = 1 + 0.05 * Math.sin(time * Math.PI * 2 * 2.2 + i);
        slot.reticleOuter.scale.setScalar(breath);
        slot.reticleInner.position.set(laneX, reticleY, 0.07);
        const lock = Math.max(0.12, Math.min(1, progress));
        slot.reticleInner.scale.setScalar(lock);
        slot.reticleInner.rotation.z = -time * 1.4;
        // 垂直定位光线：从地面靶心中心升到空中激光端点（显示弹道高度）
        const dropH = Math.max(0.05, projectile.y - gateY - 0.05);
        slot.dropLine.position.set(laneX, 0.05, 0.04);
        slot.dropLine.scale.y = dropH;
        // 红点落在空中激光端点（即准星圆心 / 垂直光线顶端）
        slot.dot.position.set(meetX + laneX, projectile.y, projectile.meetZ);
      }

      // 2D 侧视：红色条带 + 同高独立红线，一直射到角色身上（playerZ），不是止于会合点
      // —— 会合点在玩家前方约 15m，正在 2D 画面右边界之外，玩家根本看不到射线
      const rayEnd = view2d ? playerZ : stripEnd;
      slot.proxyBand.visible = view2d && z > playerZ;
      if (slot.proxyBand.visible) {
        slot.proxyBand.scale.set(rayEnd - z, PROXY_BAND_HEIGHT, 1);
        slot.proxyBand.position.set(PROXY_X, projectile.y, (z + rayEnd) / 2);
        // 代理里的亮芯：保留但缩细（主视觉交给独立红线）
        slot.proxyBandRay.scale.set(1, PROXY_RAY_HEIGHT_RATIO, 1);
        // 独立红线：从弹体中心水平射到角色（切片内侧面再外 0.03m，压住代理和白描边）
        slot.proxyRay.visible = true;
        slot.proxyRay.scale.set(rayEnd - z, PROXY_RAY_WIDTH, 1);
        slot.proxyRay.position.set(PROXY_X - 0.03, projectile.y, (z + rayEnd) / 2);
        slot.proxyRayCore.scale.set(1, PROXY_RAY_CORE_RATIO, 1);
        // 2D 目标准星：落在角色身上（射线末端），随预警收紧 + 随闪烁频率轻微脉动
        slot.proxyDot.visible = true;
        const reticleSize =
          PROXY_RETICLE_MAX -
          (PROXY_RETICLE_MAX - PROXY_RETICLE_MIN) * progress +
          Math.sin(time * Math.PI * flashHz) * 0.05;
        slot.proxyDot.scale.set(reticleSize, reticleSize, 1);
        slot.proxyDot.position.set(PROXY_X - 0.04, projectile.y, rayEnd);
        // 2D 流动箭头带：从角色一路铺到导弹，人字纹随贴图 offset 朝角色滚动
        slot.proxyFlow.visible = true;
        this.updateProxyFlow(slot, rayEnd, z, projectile.y);
      } else {
        slot.proxyRay.visible = false;
        slot.proxyDot.visible = false;
        slot.proxyFlow.visible = false;
      }

      // 预警：共享材质（所有槽位共用一套红色带面 / 射线材质）。只由进度最大的那枚驱动，
      // 多枚同时在场时，最接近命中的那枚一定最亮、不被别的槽位压暗（下面循环结束后统一写材质）
    }
    if (driverProgress >= 0) {
      this.setWarnOpacity(driverPulse + driverProgress * WARN_PROGRESS_OPACITY);
      this.setRayOpacity(RAY_BASE_OPACITY + driverProgress * RAY_PROGRESS_OPACITY);
    }
  }

  private setRayOpacity(opacity: number): void {
    const clamped = Math.min(1, Math.max(0, opacity));
    const rayMaterial = this.slots[0]?.ray.material;
    if (rayMaterial instanceof THREE.LineBasicMaterial && rayMaterial.opacity !== clamped) {
      rayMaterial.opacity = clamped;
    }
    const bandMaterial = this.slots[0]?.rayBand.material;
    const coreOpacity = Math.min(1, 0.72 + clamped * 0.28);
    if (bandMaterial instanceof THREE.MeshBasicMaterial && bandMaterial.opacity !== coreOpacity) {
      bandMaterial.opacity = coreOpacity;
    }
    const glowMaterial = this.slots[0]?.laserGlow.material;
    const glowOpacity = Math.min(0.62, 0.24 + clamped * 0.36);
    if (glowMaterial instanceof THREE.MeshBasicMaterial && glowMaterial.opacity !== glowOpacity) {
      glowMaterial.opacity = glowOpacity;
    }
    const proxyRayMaterial = this.slots[0]?.proxyRay.material;
    if (proxyRayMaterial instanceof THREE.MeshBasicMaterial && proxyRayMaterial.opacity !== clamped) {
      proxyRayMaterial.opacity = clamped;
    }
    const proxyCoreMaterial = this.slots[0]?.proxyRayCore.material;
    if (
      proxyCoreMaterial instanceof THREE.MeshBasicMaterial &&
      proxyCoreMaterial.opacity !== coreOpacity
    ) {
      proxyCoreMaterial.opacity = coreOpacity;
    }
    const flowOpacity = Math.min(1, 0.55 + clamped * 0.45);
    if (this.proxyFlowMaterial.opacity !== flowOpacity) {
      this.proxyFlowMaterial.opacity = flowOpacity;
    }
  }

  /** 预警材质统一由进度最大的那枚驱动：3D 淡红走廊薄雾 / 2D 光晕 / 地面准星与车道 / 2D 目标准星 */
  private setWarnOpacity(opacity: number): void {
    const clamped = Math.min(1, Math.max(0, opacity));
    const stripMaterial = this.slots[0]?.strip.material;
    // 命中走廊薄雾：追尾视角下沿视线看会被压成一条红杠（很怪），降到几乎不可见的 2%–6%
    const veilOpacity = Math.min(0.06, 0.015 + clamped * 0.045);
    if (stripMaterial instanceof THREE.MeshBasicMaterial && stripMaterial.opacity !== veilOpacity) {
      stripMaterial.opacity = veilOpacity;
    }
    // 2D 半透明光晕使用 warn 材质
    const warnMaterial = this.slots[0]?.proxyBand.material;
    const warnOpacity = Math.min(0.55, 0.2 + clamped * 0.3);
    if (warnMaterial instanceof THREE.MeshBasicMaterial && warnMaterial.opacity !== warnOpacity) {
      warnMaterial.opacity = warnOpacity;
    }
    const gateOpacity = Math.min(1, 0.68 + clamped * 0.32);
    if (this.gateMaterial.opacity !== gateOpacity) this.gateMaterial.opacity = gateOpacity;
    if (this.proxyReticleMaterial.opacity !== gateOpacity) {
      this.proxyReticleMaterial.opacity = gateOpacity;
    }
    const laneOpacity = Math.min(0.95, 0.55 + clamped * 0.38);
    if (this.groundWarnMaterial.opacity !== laneOpacity) {
      this.groundWarnMaterial.opacity = laneOpacity;
    }
  }

  /** 3D 轨迹：走廊薄雾（高 = 弹体中心）+ 细激光（红晕 / 白金亮芯 / 红线），沿导弹车道从弹体射过会合点 */
  private updateStrip(
    slot: Slot,
    fromZ: number,
    toZ: number,
    laneX: number,
    half: number,
    centerY: number,
    centerline: (z: number) => number,
    slopeAt: (z: number) => number,
  ): void {
    const positions = slot.stripPositions.array as Float32Array;
    const rayPositions = slot.rayPositions.array as Float32Array;
    const rayBandPositions = slot.rayBandPositions.array as Float32Array;
    const laserGlowPositions = slot.laserGlowPositions.array as Float32Array;
    const bandY = centerY;
    const rayY = centerY + RAY_LIFT;
    const spanned = toZ - fromZ;
    for (let row = 0; row <= STRIP_SEGMENTS; row += 1) {
      const t = row / STRIP_SEGMENTS;
      const z = fromZ + spanned * t;
      const slope = slopeAt(z);
      const inv = 1 / Math.sqrt(1 + slope * slope);
      const center = centerline(z);
      const base = row * 6;
      // 横向恒为导弹所在车道（不追踪角色左右晃动），高度恒为弹体中心
      for (let side = 0; side < 2; side += 1) {
        const offset = laneX + (side === 0 ? -half : half);
        positions[base + side * 3] = center + offset * inv;
        positions[base + side * 3 + 1] = bandY;
        positions[base + side * 3 + 2] = z - offset * slope * inv;
      }
      rayPositions[row * 3] = center + laneX * inv;
      rayPositions[row * 3 + 1] = rayY;
      rayPositions[row * 3 + 2] = z - laneX * slope * inv;
      // 亮芯（细）与红色柔光（略宽）同高
      for (let side = 0; side < 2; side += 1) {
        const offsetCore = laneX + (side === 0 ? -STRIP_LINE_WIDTH : STRIP_LINE_WIDTH);
        rayBandPositions[base + side * 3] = center + offsetCore * inv;
        rayBandPositions[base + side * 3 + 1] = rayY;
        rayBandPositions[base + side * 3 + 2] = z - offsetCore * slope * inv;
        const offsetGlow = laneX + (side === 0 ? -LASER_GLOW_HALF : LASER_GLOW_HALF);
        laserGlowPositions[base + side * 3] = center + offsetGlow * inv;
        laserGlowPositions[base + side * 3 + 1] = rayY;
        laserGlowPositions[base + side * 3 + 2] = z - offsetGlow * slope * inv;
      }
    }
    slot.stripPositions.needsUpdate = true;
    slot.rayPositions.needsUpdate = true;
    slot.rayBandPositions.needsUpdate = true;
    slot.laserGlowPositions.needsUpdate = true;
  }

  /** 3D 地面警示车道：贴地铺在导弹所在车道（y = 地面 + GROUND_LANE_Y），从角色侧延伸到会合点前方 */
  private updateGroundLane(
    slot: Slot,
    fromZ: number,
    toZ: number,
    laneX: number,
    half: number,
    centerline: (z: number) => number,
    slopeAt: (z: number) => number,
  ): void {
    const positions = slot.warnLanePositions.array as Float32Array;
    const uvs = slot.warnLaneUvs.array as Float32Array;
    const laneY = CONFIG.world.groundY + GROUND_LANE_Y;
    const spanned = toZ - fromZ;
    for (let row = 0; row <= STRIP_SEGMENTS; row += 1) {
      const t = row / STRIP_SEGMENTS;
      const z = fromZ + spanned * t;
      const slope = slopeAt(z);
      const inv = 1 / Math.sqrt(1 + slope * slope);
      const center = centerline(z);
      const base = row * 6;
      for (let side = 0; side < 2; side += 1) {
        const offset = laneX + (side === 0 ? -half : half);
        positions[base + side * 3] = center + offset * inv;
        positions[base + side * 3 + 1] = laneY;
        positions[base + side * 3 + 2] = z - offset * slope * inv;
      }
      const u = z / TAPE_TILE;
      const uvBase = row * 4;
      uvs[uvBase] = u;
      uvs[uvBase + 1] = 0;
      uvs[uvBase + 2] = u;
      uvs[uvBase + 3] = 1;
    }
    slot.warnLanePositions.needsUpdate = true;
    slot.warnLaneUvs.needsUpdate = true;
  }

  /** 2D 流动箭头带：切片内侧面的一条四顶点带（zNear = 角色侧 → zFar = 导弹侧），uv.x 沿 z 平铺 */
  private updateProxyFlow(slot: Slot, zNear: number, zFar: number, centerY: number): void {
    const x = PROXY_X - PROXY_FLOW_LIFT;
    const half = PROXY_FLOW_HEIGHT / 2;
    const positions = slot.proxyFlowPositions.array as Float32Array;
    positions[0] = x;
    positions[1] = centerY - half;
    positions[2] = zNear;
    positions[3] = x;
    positions[4] = centerY + half;
    positions[5] = zNear;
    positions[6] = x;
    positions[7] = centerY - half;
    positions[8] = zFar;
    positions[9] = x;
    positions[10] = centerY + half;
    positions[11] = zFar;
    const uvs = slot.proxyFlowUvs.array as Float32Array;
    const uNear = zNear / PROXY_FLOW_TILE;
    const uFar = zFar / PROXY_FLOW_TILE;
    uvs[0] = uNear;
    uvs[1] = 0;
    uvs[2] = uNear;
    uvs[3] = 1;
    uvs[4] = uFar;
    uvs[5] = 0;
    uvs[6] = uFar;
    uvs[7] = 1;
    slot.proxyFlowPositions.needsUpdate = true;
    slot.proxyFlowUvs.needsUpdate = true;
  }

  private hide(slot: Slot): void {
    slot.group.visible = false;
    slot.strip.visible = false;
    slot.dot.visible = false;
    slot.proxyBand.visible = false;
    slot.proxyRay.visible = false;
    slot.proxyDot.visible = false;
    slot.proxyFlow.visible = false;
  }

  private hideAll(): void {
    for (const slot of this.slots) this.hide(slot);
  }
}

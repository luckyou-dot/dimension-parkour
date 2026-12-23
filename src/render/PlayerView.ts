import * as THREE from 'three';
import { CONFIG } from '../app/config';
import { clamp, clamp01 } from '../core/math';
import type { AppearanceDefinition } from '../gameplay/appearanceCatalog';
import { BlobShadow } from './BlobShadow';

export interface PlayerViewState {
  readonly x: number;
  /** 脚底高度（m） */
  readonly y: number;
  readonly z: number;
  /** 当前碰撞高度（站立 1.8 / 滑铲 0.9） */
  readonly height: number;
  /** 脚下地面高度；null 表示断崖（隐藏 blob 阴影） */
  readonly groundY: number | null;
  /** 受击闪红剩余时间（s）；仅表现，不是无敌 */
  readonly hurtFlashRemaining: number;
  /** 护盾状态（第二十四批；第三十批改为常驻无时限）：有护盾时为 Infinity，> 0 显示棱晶护盾 */
  readonly shieldRemaining?: number;
  /** 护盾破碎后的短暂无敌剩余时间（s）：护盾残影闪烁 */
  readonly invulnerableRemaining?: number;
  /** 磁铁剩余时间（s，第二十四批）；> 0 时显示吸附磁场环 */
  readonly magnetRemaining?: number;
}

type MaterialRole = 'primary' | 'secondary' | 'core' | 'wing' | 'other';

interface TrackedMaterial {
  readonly material: THREE.MeshStandardMaterial;
  readonly role: MaterialRole;
  readonly baseEmissive: THREE.Color;
  readonly baseIntensity: number;
  /** 菲涅尔轮廓光强度（每帧按呼吸 / 受击状态改写） */
  readonly rimStrength: { value: number };
  readonly baseRim: number;
}

/** 角色关节节点（GLB / 程序化模型同名；setCharacter 时按节点名重新挂成骨骼层级） */
interface CharacterRig {
  torso: THREE.Object3D | null;
  head: THREE.Object3D | null;
  armL: THREE.Object3D | null;
  armR: THREE.Object3D | null;
  forearmL: THREE.Object3D | null;
  forearmR: THREE.Object3D | null;
  legL: THREE.Object3D | null;
  legR: THREE.Object3D | null;
  shinL: THREE.Object3D | null;
  shinR: THREE.Object3D | null;
  footL: THREE.Object3D | null;
  footR: THREE.Object3D | null;
}

/** 每帧的关节目标角（弧度）：x 为主摆动轴、y 为扭转、z 为侧倾 / 外展 */
interface Pose {
  torsoX: number;
  torsoY: number;
  torsoZ: number;
  headX: number;
  headY: number;
  headZ: number;
  armLX: number;
  armLZ: number;
  armRX: number;
  armRZ: number;
  foreLX: number;
  foreRX: number;
  thighLX: number;
  thighLZ: number;
  thighRX: number;
  thighRZ: number;
  shinLX: number;
  shinRX: number;
  footLX: number;
  footRX: number;
}

function emptyPose(): Pose {
  return {
    torsoX: 0,
    torsoY: 0,
    torsoZ: 0,
    headX: 0,
    headY: 0,
    headZ: 0,
    armLX: 0,
    armLZ: 0,
    armRX: 0,
    armRZ: 0,
    foreLX: 0,
    foreRX: 0,
    thighLX: 0,
    thighLZ: 0,
    thighRX: 0,
    thighRZ: 0,
    shinLX: 0,
    shinRX: 0,
    footLX: 0,
    footRX: 0,
  };
}

/** 把累积步态相位折算到单腿周期 u ∈ [0,1) */
function runCyclePhase(runPhase: number): number {
  const u = runPhase / (Math.PI * 2);
  return u - Math.floor(u);
}

/** 周期关键帧：`[周期相位 u, 值]`（u 递增，首尾自动环绕） */
type CycleKey = readonly [number, number];

/**
 * 周期三次 Hermite 采样：按相位排序的关键帧在 u ∈ [0,1) 上做 C1 连续的周期插值。
 * 切线用相邻关键帧的有限差分（按实际相位间距），因此可以精确摆出「落地 → 支撑 → 蹬离 → 折腿回收 → 前伸」
 * 各段节奏，而不被简谐函数的对称性绑死。
 */
function sampleCycle(keys: readonly CycleKey[], u: number): number {
  const n = keys.length;
  const uu = u - Math.floor(u);
  let i = n - 1;
  for (let k = 0; k < n; k += 1) {
    const key = keys[k];
    if (key !== undefined && key[0] <= uu) i = k;
    else break;
  }
  const idx = (j: number): number => ((j % n) + n) % n;
  const keyAt = (j: number): CycleKey => keys[idx(j)] ?? [0, 0];
  // 把关键帧相位展开到离 uu 最近的等价值（处理 0/1 环绕）
  const unwrap = (j: number): number => {
    let diff = keyAt(j)[0] - uu;
    diff -= Math.round(diff);
    return uu + diff;
  };
  const u0 = unwrap(i);
  const u1 = unwrap(i + 1);
  const up = unwrap(i - 1);
  const u2 = unwrap(i + 2);
  const h = Math.max(1e-5, u1 - u0);
  const t = Math.min(1, Math.max(0, (uu - u0) / h));
  const vPrev = keyAt(i - 1)[1];
  const v0 = keyAt(i)[1];
  const v1 = keyAt(i + 1)[1];
  const vNext = keyAt(i + 2)[1];
  const m0 = ((v1 - vPrev) / Math.max(1e-5, u1 - up)) * h;
  const m1 = ((vNext - v0) / Math.max(1e-5, u2 - u0)) * h;
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    (2 * t3 - 3 * t2 + 1) * v0 +
    (t3 - 2 * t2 + t) * m0 +
    (-2 * t3 + 3 * t2) * v1 +
    (t3 - t2) * m1
  );
}

/** 步态分段（单腿周期 u ∈ [0,1)）：u = 0 脚跟着地，[0, STANCE_FRACTION] 为支撑相，其余为腾空 / 摆动相 */
const STANCE_FRACTION = 0.21;
/** 髋高（站立）、大腿 / 小腿长、踝到鞋底高（与 prism.glb 枢轴一致）：用于支撑时反推骨盆高度 */
const LEG_HIP_HEIGHT = 0.94;
const THIGH_LENGTH = 0.42;
const SHIN_LENGTH = 0.39;
const ANKLE_HEIGHT = 0.135;
/** 腾空段骨盆相对两端的抬升量（m） */
const FLIGHT_LIFT = 0.07;

/** 髋关节角度（负 = 前摆抬向 +Z，正 = 后蹬）：触地约 -0.66 → 蹬离 +0.72 → 摆动前摆驱动（高抬腿）→ 前伸落地 */
const HIP_KEYS: readonly CycleKey[] = [
  [0.0, -0.66],
  [0.06, -0.44],
  [0.11, -0.14],
  [0.16, 0.22],
  [0.21, 0.64],
  [0.3, 0.72],
  [0.46, 0.36],
  [0.6, -0.1],
  [0.72, -0.46],
  [0.8, -0.66],
  [0.92, -0.62],
];
/** 膝盖屈曲（正 = 小腿向后折）：触地 25° → 支撑中期 38° → 蹬离伸直 → 后摆折叠 103° → 提膝前摆 72°（膝领先）→ 前伸落地 */
const KNEE_KEYS: readonly CycleKey[] = [
  [0.0, 0.44],
  [0.06, 0.6],
  [0.12, 0.66],
  [0.21, 0.2],
  [0.26, 0.58],
  [0.38, 1.5],
  [0.5, 1.8],
  [0.62, 1.56],
  [0.72, 1.26],
  [0.8, 1.02],
  [0.9, 0.6],
];
/** 脚掌世界俯仰角（+ = 压脚背 / 脚尖向下）：脚跟着地勾脚 → 放平 → 蹬地压脚背 → 摆动放松 → 落地前再勾脚 */
const FOOT_KEYS: readonly CycleKey[] = [
  [0.0, -0.26],
  [0.045, -0.08],
  [0.08, 0.0],
  [0.14, 0.08],
  [0.21, 0.68],
  [0.3, 0.55],
  [0.46, 0.2],
  [0.62, -0.02],
  [0.78, -0.16],
  [0.92, -0.24],
];

interface LegGait {
  /** 大腿：负 = 前摆（抬向 +Z），正 = 后蹬 */
  hip: number;
  /** 膝盖屈曲（正 = 小腿向后折） */
  knee: number;
  /** 脚掌相对地面的世界俯仰角（设计用） */
  footWorld: number;
  /** 脚踝相对小腿的角度 = 世界脚掌角 −（大腿 + 小腿累计转角） */
  foot: number;
}

/** 单腿跑步周期姿态（u = 0 为脚跟着地瞬间） */
function legGait(u: number): LegGait {
  const hip = sampleCycle(HIP_KEYS, u);
  const knee = Math.max(0.06, sampleCycle(KNEE_KEYS, u));
  const footWorld = sampleCycle(FOOT_KEYS, u);
  return { hip, knee, footWorld, foot: footWorld - (hip + knee) };
}

/** 脚掌在某世界俯仰角下、踝到鞋底最低点的垂直距离（脚跟 / 前掌取更低的一侧；鞋底半长 0.04 / 0.16） */
function footReach(footWorld: number): number {
  const cos = Math.cos(footWorld);
  const sin = Math.sin(footWorld);
  return Math.max(ANKLE_HEIGHT * cos - 0.04 * sin, ANKLE_HEIGHT * cos + 0.16 * sin);
}

/** 支撑腿在相位 u 下让鞋底贴地所需的骨盆纵向偏移（m，负 = 下沉） */
function stancePelvisOffset(u: number): number {
  const g = legGait(u);
  const reach =
    THIGH_LENGTH * Math.cos(g.hip) +
    SHIN_LENGTH * Math.cos(g.hip + g.knee) +
    footReach(g.footWorld);
  return reach - LEG_HIP_HEIGHT;
}

/**
 * 跑步骨盆纵向偏移（m）：支撑相直接由支撑腿长度反推（鞋底始终贴地，不再悬空滑行）；
 * 腾空段在蹬离 / 下次触地两个端点之间平滑缓动并叠加半正弦抬升，形成自然起伏。
 */
function gaitVerticalOffset(u: number): number {
  const uu = u - Math.floor(u);
  const v = uu < 0.5 ? uu : uu - 0.5;
  if (v <= STANCE_FRACTION) return stancePelvisOffset(v);
  const t = (v - STANCE_FRACTION) / (0.5 - STANCE_FRACTION);
  const ease = t * t * (3 - 2 * t);
  return (
    stancePelvisOffset(STANCE_FRACTION) * (1 - ease) +
    stancePelvisOffset(0) * ease +
    FLIGHT_LIFT * Math.sin(Math.PI * t)
  );
}

/** 柔和光晕贴图（径向平方衰减）：64×64 RGBA，中心亮、边缘透明 */
function createGlowTexture(): THREE.DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = ((x + 0.5) / size) * 2 - 1;
      const dy = ((y + 0.5) / size) * 2 - 1;
      const d = Math.min(1, Math.hypot(dx, dy));
      const a = Math.pow(1 - d, 2.4);
      const index = (y * size + x) * 4;
      data[index] = 255;
      data[index + 1] = 255;
      data[index + 2] = 255;
      data[index + 3] = Math.round(a * 255);
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** 速度拖尾贴图：近端（v = 0）亮、远端（v = 1）渐隐 */
function createTrailTexture(): THREE.DataTexture {
  const width = 4;
  const height = 64;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const v = (y + 0.5) / height;
    const u = (x: number): number => 1 - Math.abs(((x + 0.5) / width) * 2 - 1);
    const alpha = Math.pow(1 - v, 1.8) * 0.85;
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4;
      const edgeFade = 0.55 + 0.45 * u(x);
      data[index] = 255;
      data[index + 1] = 255;
      data[index + 2] = 255;
      data[index + 3] = Math.round(clamp01(alpha * edgeFade) * 255);
    }
  }
  // DataTexture 第 0 行对应 v = 0（不翻转），alpha 在 v = 0 处最亮、向 v = 1 渐隐
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

/** 速度拖尾几何：前宽后窄的贴地飘带（+Z 端为近端 / v = 0） */
function createTrailGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [-0.24, 0, 0.5, 0.24, 0, 0.5, 0.04, 0, -0.5, -0.04, 0, -0.5],
      3,
    ),
  );
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.computeVertexNormals();
  return geometry;
}

/** 浮游棱晶：绕身旋转的五枚小八面体 */
const SHARD_COUNT = 5;
const SHARD_RADIUS = 0.068;
const SHARD_ORBIT_RADIUS = 0.56;
const SHARD_HEIGHT = 0.98;

/** 落地压缩的回弹时长（s）与强度、整身下沉量（m，落地缓冲专用，与滑铲下沉无关） */
const LAND_SQUASH_TIME = 0.2;
const LAND_SQUASH_AMOUNT = 0.11;
const LAND_DROP = 0.09;
/** 落地冲击环时长（s） */
const SHOCK_TIME = 0.34;
/** 跑动步频：满速时相位角速度（rad/s）；一个步态周期 2π = 两步（11 m/s 约 5.1 步/秒，支撑约 82ms） */
const RUN_CADENCE = 16;
/** 跑动左右重心摆动幅度（m）：支撑腿过身下时重心压向支撑侧 */
const RUN_SWAY = 0.022;
/** 变道侧倾上限（rad）与转向偏航上限（rad） */
const TURN_LEAN_MAX = 0.24;
const TURN_YAW_MAX = 0.14;
/**
 * 滑铲整身下沉量（m，2026-12-19 第十二批：按用户「不应该后仰，参考天天酷跑滑铲」再重做）：
 * 髋部从 0.94 降到约 0.36m——**躯干大幅前倾约 60°**（俯身压低、头顶朝前，不再后仰），
 * 前腿前伸脚跟贴地、后腿折叠小腿后收（靴子略微离地后踢），一掌前探贴近地面、一臂后掠；
 * 视觉最高点（头顶）约 0.91m，仍在低梁 / 激光 1.0m 下沿之内（判定高 0.9m 不变）。
 */
const SLIDE_DROP = 0.58;
/** 滑铲混合速率（进入 / 退出，1/s） */
const SLIDE_BLEND_IN = 20;
const SLIDE_BLEND_OUT = 10;
/** 滑铲时整身绕 Y 微侧转 / 绕 Z 微侧倾（rad）：保持 2D 干净侧影，3D 追尾下露出一点斜向轮廓 */
const SLIDE_ROOT_YAW = -0.12;
const SLIDE_ROOT_ROLL = 0.08;
/** 滑铲尾尘粒子池容量、每帧发射速率范围（个 / s）与初始爆尘数量 */
const SLIDE_DUST_COUNT = 16;
const SLIDE_DUST_RATE_MIN = 26;
const SLIDE_DUST_RATE_MAX = 46;
const SLIDE_DUST_BURST = 7;
/** 滑铲贴地速度光带长度（m）与高度（m） */
const SLIDE_STREAK_LENGTH = 2.1;
const SLIDE_STREAK_Y = 0.036;

interface MagnetRing {
  readonly pivot: THREE.Group;
  readonly material: THREE.MeshBasicMaterial;
  readonly spin: number;
  readonly baseX: number;
  readonly baseZ: number;
  readonly baseOpacity: number;
  readonly phase: number;
}

interface SlideDustParticle {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.MeshBasicMaterial;
  active: boolean;
  readonly velocity: THREE.Vector3;
  age: number;
  life: number;
  baseSize: number;
  spin: THREE.Vector3;
}

/**
 * 角色视图（2026-12-19 第十一批：滑铲姿态重做「棱镜掠地滑铲」）：
 * - `setCharacter(root)` 接收 AssetLoader 加载的 prism.glb（12 个关节部件，材质带 baseColor / emissive / ORM / normal 贴图）
 *   或 ProceduralCharacter 程序化纯色兜底模型，按节点名重新挂成骨骼层级：躯干 →（头 / 上臂 → 前臂），腿 → 小腿 → 脚踝；
 *   材质只注入菲涅尔轮廓光（不动贴图）；核心 / 棱翼自发光呼吸与受击闪红通过 emissive 颜色 / 强度驱动；
 * - 碰撞始终是代码里的胶囊（参见 FILE_STRUCTURE 硬规则 7），外观只影响表现；
 * - 自然动作（仅表现）：单腿周期步态（关键帧三次 Hermite：脚跟着地 → 支撑吸收蹬伸 → 蹬离 → 折腿提膝回收 →
 *   前伸落地；支撑相 21%，11 m/s 约 5.1 步/秒；**支撑期骨盆高度由支撑腿长度反推**，鞋底始终贴地不悬空，
 *   腾空段平滑抬升；脚踝按「世界脚掌角度」做滚动：勾脚落地 → 放平 → 蹬地压脚背 → 摆动放松 → 落地前再勾脚）、
 *   对侧摆臂（摆臂 / 前臂逐级相位滞后，前摆屈肘加深 / 后摆略打开）、肩髋反向扭转 + 头部反向补偿稳视线、
 *   重心左右摆动，相位在腾空 / 滑铲中缓慢延续，落地不冻结；起跳提膝 / 下落伸腿、落地屈膝 + 整身缓冲下沉（脚掌保持贴地）、
 *   **滑铲「天天酷跑式前倾流线滑铲」（2026-12-19 第十二批重做 + 第十三 / 十四批精修）**：整身下沉 0.58m（髋约 0.36m），
 *   躯干**大幅前倾约 64°**（不后仰，俯身压低、头顶在前上方约 0.91m，仍在低梁 / 激光 1.0m 下沿内；
 *   碰撞高 0.9m 不变），头在前倾躯干上抬起约 55° 看路（累计俯仰约 +0.10 rad）；左腿前伸
 *   （大腿 -1.42、膝微屈 0.30、脚跟着地脚尖上翘，累计脚掌 -0.68 rad）；右腿折叠收起但膝盖离地
 *   （大腿 -1.25、小腿累计 +1.35 rad 向后收折、靴底平贴 0 rad 收在身下，膝盖外展 +0.26）；
 *   双臂顺着前倾躯干向后下方拖曳、肘弯约 35–45° 收在髋侧后方（上臂局部 +0.16 / +0.28、外展 -0.18 / +0.20、
 *   前臂 -0.62 / -0.78），既不撑地也不平举成翅膀，避免「爬行 / 单膝跪地 / 超人飞」观感；
 *   整身绕 Y 微侧转 ~7°、绕 Z 微侧倾 ~5°；
 *   待机呼吸与缓慢转头、变道按横向速度侧倾 + 轻微转向（与帧率无关）、受击轻微后仰；
 * - 滑铲特效（纯表现）：贴地速度光带（加色、向后拖）、池化纸屑 / 棱晶火花尾尘（入铲爆尘 + 持续拖尾，
 *   世界坐标留在身后自然拉开）、地面光环略扩 / 浮游晶片压低绕开、接触阴影沿前进方向拉长；
 * - 材质增强：菲涅尔轮廓光（onBeforeCompile 注入）、核心 / 棱翼自发光呼吸、受击闪红；
 * - 棱镜特效：光环精灵、5 枚浮游晶片、地面光环、速度拖尾、落地冲击环；glb / 程序化网格都投射并接收实时阴影。
 */
export class PlayerView {
  public readonly group: THREE.Group;
  public readonly shadow: BlobShadow;
  /** P8 实时阴影代理：低面数胶囊（layer 1，仅阴影相机可见），代替 38 次角色网格阴影绘制 */
  private readonly shadowCaster: THREE.Mesh;
  private readonly standHeight: number;
  private readonly hurtColor = new THREE.Color(0xff3b30);
  /** 角色光环（不随身体压缩变形）：光晕精灵 + 浮游晶片 */
  private readonly aura = new THREE.Group();
  private readonly halo: THREE.Sprite;
  private readonly haloMaterial: THREE.SpriteMaterial;
  private readonly shardMaterial: THREE.MeshStandardMaterial;
  /** 五枚浮游晶片合并为一个 InstancedMesh（P8 性能：5 次绘制 → 1 次） */
  private readonly shardMesh: THREE.InstancedMesh;
  private readonly shardDummy = new THREE.Object3D();
  /** 地面光环（贴在脚下地面） */
  private readonly groundRing: THREE.Mesh;
  private readonly groundRingMaterial: THREE.MeshBasicMaterial;
  /** 速度拖尾飘带（贴地，跟随玩家） */
  private readonly trail: THREE.Mesh;
  private readonly trailMaterial: THREE.MeshBasicMaterial;
  /** 落地冲击环（固定在落地点扩散消散） */
  private readonly shockRing: THREE.Mesh;
  private readonly shockMaterial: THREE.MeshBasicMaterial;
  private shockTime = SHOCK_TIME;
  private readonly shockOrigin = new THREE.Vector3();
  /** 护盾 / 磁铁表现（第二十四批；磁铁特效第二十五批优化）：棱晶护盾球 + 线框、多环磁场 + 螺旋晶片 + 柔光 */
  private readonly shieldBubble: THREE.Mesh;
  private readonly shieldBubbleMaterial: THREE.MeshBasicMaterial;
  private readonly shieldWire: THREE.LineSegments;
  private readonly shieldWireMaterial: THREE.LineBasicMaterial;
  private readonly magnetField = new THREE.Group();
  private readonly magnetRings: MagnetRing[] = [];
  private readonly magnetGlow: THREE.Sprite;
  private readonly magnetGlowMaterial: THREE.SpriteMaterial;
  private readonly magnetSparks: THREE.InstancedMesh;
  private readonly magnetSparkDummy = new THREE.Object3D();
  private readonly magnetSparkCount = 24;
  /** 滑铲贴地速度光带（贴地、向后拖）与纸屑尾尘粒子池 */
  private readonly slideStreak: THREE.Mesh;
  private readonly slideStreakMaterial: THREE.MeshBasicMaterial;
  private readonly slideDust: SlideDustParticle[] = [];
  private dustAccumulator = 0;
  private dustSeed = 0x9e3779b9;
  private wasSliding = false;
  private tracked: TrackedMaterial[] = [];
  private rig: CharacterRig | null = null;
  private pose = emptyPose();
  private elapsed = 0;
  private character: THREE.Object3D | null = null;
  private appearanceId: string | null = null;
  private source: 'procedural' | 'glb' = 'procedural';
  /** 跑动步态相位（累积，rad） */
  private runPhase = 0;
  /** 落地压缩计时（0 = 无；> 0 = 剩余时间） */
  private landTimer = 0;
  private wasGrounded = true;
  /** 平滑后的侧倾 / 转向偏航 / 压缩拉伸 */
  private leanZ = 0;
  private steerYaw = 0;
  private stretchY = 1;
  private squashXZ = 1;
  /** 平滑后的动作混合权重：跑动 / 腾空 / 滑铲 / 移动 / 受击 */
  private runBlend = 0;
  private airBlend = 0;
  private slideBlend = 0;
  private moveBlend = 0;
  private hurtBlend = 0;
  /** 垂直速度（m/s，平滑后，用于起跳 / 下落姿态过渡） */
  private smoothVy = 0;
  /** 横向速度（m/s，平滑后，用于变道侧倾 / 转向） */
  private lateralVelocity = 0;
  private previousX: number | null = null;
  private previousY: number | null = null;
  private previousZ: number | null = null;
  private smoothedSpeed = 0;

  constructor(scene: THREE.Scene) {
    this.standHeight = CONFIG.player.standHeight;
    this.group = new THREE.Group();
    this.group.name = 'player';
    scene.add(this.group);
    this.shadow = new BlobShadow(CONFIG.player.radius * 1.5);
    scene.add(this.shadow.mesh);
    // 实时阴影代理（P8 性能）：一个低面数胶囊放在 layer 1，只有阴影相机（SceneBuilder 开启 layer 1）渲染它，
    // 主画面看不到；角色 GLB 的 38 个材质网格则关闭投影，避免每帧阴影通道重复 38 次绘制。
    this.shadowCaster = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.3, 1.08, 2, 6),
      new THREE.MeshBasicMaterial({ color: 0x000000 }),
    );
    this.shadowCaster.position.y = 0.84;
    this.shadowCaster.castShadow = true;
    this.shadowCaster.receiveShadow = false;
    this.shadowCaster.layers.set(1);
    this.group.add(this.shadowCaster);

    // 棱镜光环：柔光精灵（加色混合、随身体被遮挡形成轮廓光）+ 五枚绕身浮游晶片
    this.haloMaterial = new THREE.SpriteMaterial({
      map: createGlowTexture(),
      color: 0x37f5d4,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.28,
    });
    this.halo = new THREE.Sprite(this.haloMaterial);
    this.halo.scale.setScalar(2.1);
    this.halo.position.y = SHARD_HEIGHT;
    this.halo.renderOrder = 2;
    this.aura.add(this.halo);

    this.shardMaterial = new THREE.MeshStandardMaterial({
      color: 0xe8fffb,
      emissive: 0x37f5d4,
      emissiveIntensity: 1.2,
      roughness: 0.25,
      metalness: 0.35,
    });
    const shardGeometry = new THREE.OctahedronGeometry(SHARD_RADIUS, 0);
    this.shardMesh = new THREE.InstancedMesh(shardGeometry, this.shardMaterial, SHARD_COUNT);
    this.shardMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // 晶片绕身分布的范围比几何本身大，关闭视锥裁剪避免整体包围球误判
    this.shardMesh.frustumCulled = false;
    for (let i = 0; i < SHARD_COUNT; i += 1) {
      const angle = (i * Math.PI * 2) / SHARD_COUNT;
      const scale = 0.62 + ((i * 37) % 5) * 0.1;
      this.shardDummy.position.set(
        Math.cos(angle) * SHARD_ORBIT_RADIUS,
        SHARD_HEIGHT,
        Math.sin(angle) * SHARD_ORBIT_RADIUS,
      );
      this.shardDummy.rotation.set(0, 0, 0);
      this.shardDummy.scale.setScalar(scale);
      this.shardDummy.updateMatrix();
      this.shardMesh.setMatrixAt(i, this.shardDummy.matrix);
    }
    this.shardMesh.instanceMatrix.needsUpdate = true;
    this.aura.add(this.shardMesh);
    this.aura.position.set(0, 0, 0);
    scene.add(this.aura);

    // 地面光环：柔和的棱镜投影圈
    this.groundRingMaterial = new THREE.MeshBasicMaterial({
      color: 0x37f5d4,
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.groundRing = new THREE.Mesh(
      new THREE.RingGeometry(0.46, 0.68, 40).rotateX(-Math.PI / 2),
      this.groundRingMaterial,
    );
    this.groundRing.renderOrder = 2;
    scene.add(this.groundRing);

    // 棱晶护盾（第二十四批）：半透明折面球体 + 线框，护盾生效时包住角色；破碎后的无敌期闪烁残影
    const shieldGeometry = new THREE.IcosahedronGeometry(1.04, 1);
    this.shieldBubbleMaterial = new THREE.MeshBasicMaterial({
      color: 0x8fe4ff,
      transparent: true,
      opacity: 0.14,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.shieldBubble = new THREE.Mesh(shieldGeometry, this.shieldBubbleMaterial);
    this.shieldBubble.renderOrder = 2;
    this.shieldBubble.visible = false;
    scene.add(this.shieldBubble);
    this.shieldWireMaterial = new THREE.LineBasicMaterial({
      color: 0xd8f7ff,
      transparent: true,
      opacity: 0.5,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.shieldWire = new THREE.LineSegments(
      new THREE.WireframeGeometry(shieldGeometry),
      this.shieldWireMaterial,
    );
    this.shieldWire.renderOrder = 2;
    this.shieldWire.visible = false;
    scene.add(this.shieldWire);

    // 磁铁磁场（第二十五批优化）：地面脉冲环 + 两个倾斜陀螺环 + 螺旋向心晶片 + 柔光晕
    this.magnetField.name = 'magnet-field';
    this.magnetField.visible = false;
    scene.add(this.magnetField);
    const addMagnetRing = (
      radius: number,
      tube: number,
      color: number,
      opacity: number,
      baseX: number,
      baseZ: number,
      spin: number,
      y: number,
      phase: number,
    ): void => {
      const material = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 6, 44), material);
      mesh.renderOrder = 2;
      const pivot = new THREE.Group();
      pivot.position.y = y;
      pivot.rotation.order = 'YXZ';
      pivot.add(mesh);
      this.magnetField.add(pivot);
      this.magnetRings.push({ pivot, material, spin, baseX, baseZ, baseOpacity: opacity, phase });
    };
    // 地面脉冲环（水平）
    addMagnetRing(1.28, 0.028, 0xff6b8b, 0.6, Math.PI / 2, 0, 0.4, 0.06, 0);
    // 两个相反方向旋转的倾斜磁场环（陀螺式包住角色）
    addMagnetRing(1.02, 0.022, 0xffc2cf, 0.55, 0.72, 0.38, -2.1, 1.02, 1.7);
    addMagnetRing(1.2, 0.019, 0xff8fa5, 0.48, -0.62, -0.5, 2.5, 0.98, 3.1);
    // 柔光晕（加色）
    this.magnetGlowMaterial = new THREE.SpriteMaterial({
      map: createGlowTexture(),
      color: 0xff7b93,
      transparent: true,
      opacity: 0.2,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.magnetGlow = new THREE.Sprite(this.magnetGlowMaterial);
    this.magnetGlow.position.y = 1.0;
    this.magnetGlow.scale.setScalar(2.6);
    this.magnetGlow.renderOrder = 2;
    this.magnetField.add(this.magnetGlow);
    // 螺旋晶片：24 枚小菱形沿螺旋线由外向内、由低向高卷入角色
    const sparkMaterial = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.magnetSparks = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(0.075, 0),
      sparkMaterial,
      this.magnetSparkCount,
    );
    this.magnetSparks.frustumCulled = false;
    this.magnetSparks.renderOrder = 2;
    const sparkColor = new THREE.Color();
    const sparkPalette = [0xffd6df, 0xff7b98, 0xfff2d6, 0xffb3c4];
    for (let i = 0; i < this.magnetSparkCount; i += 1) {
      this.magnetSparks.setColorAt(i, sparkColor.setHex(sparkPalette[i % sparkPalette.length] ?? 0xffd6df));
    }
    if (this.magnetSparks.instanceColor !== null) this.magnetSparks.instanceColor.needsUpdate = true;
    this.magnetField.add(this.magnetSparks);

    // 速度拖尾：贴地飘带（前宽后窄，近端亮）
    this.trailMaterial = new THREE.MeshBasicMaterial({
      map: createTrailTexture(),
      color: 0xe8fffb,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.trail = new THREE.Mesh(createTrailGeometry(), this.trailMaterial);
    this.trail.renderOrder = 2;
    this.trail.visible = false;
    scene.add(this.trail);

    // 落地冲击环：扩散消散
    this.shockMaterial = new THREE.MeshBasicMaterial({
      color: 0xe8fffb,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.shockRing = new THREE.Mesh(
      new THREE.RingGeometry(0.42, 0.56, 36).rotateX(-Math.PI / 2),
      this.shockMaterial,
    );
    this.shockRing.renderOrder = 2;
    this.shockRing.visible = false;
    scene.add(this.shockRing);

    // 滑铲速度光带：贴地、比普通拖尾更宽更亮，只在下滑时出现
    this.slideStreakMaterial = new THREE.MeshBasicMaterial({
      map: createTrailTexture(),
      color: 0xbffaf0,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.slideStreak = new THREE.Mesh(createTrailGeometry(), this.slideStreakMaterial);
    this.slideStreak.renderOrder = 2;
    this.slideStreak.visible = false;
    scene.add(this.slideStreak);

    // 滑铲尾尘：小纸屑 / 棱晶火花（每粒独立材质便于逐粒淡出；池化，不在运行期分配）
    const dustGeometry = new THREE.OctahedronGeometry(1, 0);
    for (let i = 0; i < SLIDE_DUST_COUNT; i += 1) {
      const material = new THREE.MeshBasicMaterial({
        color: 0xfff0d2,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(dustGeometry, material);
      mesh.visible = false;
      mesh.renderOrder = 2;
      scene.add(mesh);
      this.slideDust.push({
        mesh,
        material,
        active: false,
        velocity: new THREE.Vector3(),
        age: 0,
        life: 0,
        baseSize: 0.06,
        spin: new THREE.Vector3(),
      });
    }
  }

  /** 切换 / 装配外观模型（可反复调用；旧模型会被移除） */
  setCharacter(
    root: THREE.Object3D,
    appearance: AppearanceDefinition,
    source: 'procedural' | 'glb' = 'procedural',
  ): void {
    if (this.character !== null) {
      this.group.remove(this.character);
    }
    this.appearanceId = appearance.id;
    this.source = source;
    this.character = root;
    this.group.add(root);
    this.rig = setupRig(root);
    // 重置姿态与运动状态，避免旧模型的关节残留 / 异步换模型时速度尖峰
    this.pose = emptyPose();
    this.tracked = [];
    this.runPhase = 0;
    this.landTimer = 0;
    this.leanZ = 0;
    this.steerYaw = 0;
    this.stretchY = 1;
    this.squashXZ = 1;
    this.runBlend = 0;
    this.airBlend = 0;
    this.slideBlend = 0;
    this.moveBlend = 0;
    this.hurtBlend = 0;
    this.smoothVy = 0;
    this.lateralVelocity = 0;
    this.smoothedSpeed = 0;
    this.previousX = null;
    this.previousY = null;
    this.previousZ = null;
    const seen = new Set<THREE.Material>();
    const rimTeal = new THREE.Color(appearance.palette.primary);
    const rimAccent = new THREE.Color(appearance.palette.accent);
    root.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      // P8：角色网格不再直接投射实时阴影（改由 layer 1 的低面数阴影代理投射）；仍接收环境阴影
      object.castShadow = false;
      object.receiveShadow = true;
      const rawMaterial: unknown = object.material;
      const material = Array.isArray(rawMaterial)
        ? (rawMaterial[0] as unknown)
        : rawMaterial;
      if (!(material instanceof THREE.MeshStandardMaterial)) return;
      if (seen.has(material)) return;
      seen.add(material);
      const role = materialRole(material.name);
      // 主体用主色细描边、核心 / 棱翼用强调色，避免全身泛白、保留青蓝主色
      const rimColor = role === 'core' || role === 'wing' ? rimAccent : rimTeal;
      // v12 画风统一：整体压低轮廓光，避免全身泛青 / 塑料高光；skin / hair / eye（other）最低
      const baseRim =
        role === 'core'
          ? 0.42
          : role === 'wing'
            ? 0.40
            : role === 'primary'
              ? 0.20
              : role === 'secondary'
                ? 0.16
                : 0.08;
      const rimStrength = injectRimLight(material, rimColor, baseRim);
      this.tracked.push({
        material,
        role,
        baseEmissive: material.emissive.clone(),
        baseIntensity: material.emissiveIntensity,
        rimStrength,
        baseRim,
      });
    });
    // 阴影色调跟随外观（贴合地面、只作氛围提示）；光环 / 拖尾 / 地面圈配色同样跟随外观
    this.shadow.setTone(appearance.palette.shadow);
    this.haloMaterial.color.set(appearance.palette.primary);
    this.shardMaterial.color.set(appearance.palette.accent);
    this.shardMaterial.emissive.set(appearance.palette.primary);
    this.groundRingMaterial.color.set(appearance.palette.primary);
    this.trailMaterial.color.set(appearance.palette.accent);
  }

  /** 当前显示的外观 id（冒烟快照用） */
  get currentAppearance(): string {
    return this.appearanceId ?? 'none';
  }

  /** 当前模型来源：glb / procedural（加载失败自动兜底） */
  get currentSource(): string {
    return this.source;
  }

  update(state: PlayerViewState, frameDelta: number): void {
    const dt = Math.max(frameDelta, 0);
    this.elapsed += dt;

    const grounded = state.groundY !== null && state.y - state.groundY < 0.04;
    // 落地瞬间触发压缩回弹 + 冲击环
    if (grounded && !this.wasGrounded) {
      this.landTimer = LAND_SQUASH_TIME;
      this.shockTime = 0;
      this.shockOrigin.set(state.x, (state.groundY ?? 0) + 0.045, state.z);
    }
    this.wasGrounded = grounded;

    // 前进 / 垂直 / 横向速度（表现层推断：步态节奏、起跳 / 下落姿态、变道侧倾、飘带与拖尾）
    const dz = this.previousZ === null ? 0 : state.z - this.previousZ;
    const dy = this.previousY === null ? 0 : state.y - this.previousY;
    const dx = this.previousX === null ? 0 : state.x - this.previousX;
    this.previousZ = state.z;
    this.previousY = state.y;
    this.previousX = state.x;
    const instantSpeed = dt > 0 ? dz / dt : 0;
    const instantVy = dt > 0 ? dy / dt : 0;
    const instantVx = dt > 0 ? clamp(dx / dt, -45, 45) : 0;
    this.smoothedSpeed += (Math.max(0, instantSpeed) - this.smoothedSpeed) * (1 - Math.exp(-8 * dt));
    this.smoothVy += (instantVy - this.smoothVy) * (1 - Math.exp(-14 * dt));
    this.lateralVelocity += (instantVx - this.lateralVelocity) * (1 - Math.exp(-20 * dt));
    const speedRatio = clamp01(this.smoothedSpeed / CONFIG.run.speed);
    const moving = speedRatio > 0.12;
    const sliding = state.height < this.standHeight * 0.85;

    // 动作混合权重（滑铲进入快、退出稍缓，其余统一 11/s）
    const blend = 1 - Math.exp(-11 * dt);
    const slideRate = 1 - Math.exp(-(sliding ? SLIDE_BLEND_IN : SLIDE_BLEND_OUT) * dt);
    this.runBlend += ((moving && grounded && !sliding ? 1 : 0) - this.runBlend) * blend;
    this.airBlend += ((grounded ? 0 : 1) - this.airBlend) * blend;
    this.slideBlend += ((sliding ? 1 : 0) - this.slideBlend) * slideRate;
    this.moveBlend += ((moving ? 1 : 0) - this.moveBlend) * blend;
    this.hurtBlend +=
      ((state.hurtFlashRemaining > 0 ? 1 : 0) - this.hurtBlend) * (1 - Math.exp(-18 * dt));

    // 步态相位：地面奔跑 1×、腾空 0.6×（落地自然衔接）、滑铲 0.35×；速度越快步频越高
    if (moving) {
      const cadenceScale = grounded ? (sliding ? 0.35 : 1) : 0.6;
      this.runPhase += dt * RUN_CADENCE * (0.55 + 0.45 * speedRatio) * cadenceScale;
    }

    // 变道侧倾 / 转向：用横向速度（m/s，与帧率无关），平滑趋近
    const targetLeanZ = clamp(-this.lateralVelocity * 0.01, -TURN_LEAN_MAX, TURN_LEAN_MAX);
    const targetYaw = clamp(this.lateralVelocity * 0.006, -TURN_YAW_MAX, TURN_YAW_MAX);
    const kLean = 1 - Math.exp(-12 * dt);
    this.leanZ += (targetLeanZ - this.leanZ) * kLean;
    this.steerYaw += (targetYaw - this.steerYaw) * kLean;

    // 落地压缩 → 回弹；空中轻微拉伸
    this.landTimer = Math.max(0, this.landTimer - dt);
    const landFactor = this.landTimer > 0 ? Math.sin((this.landTimer / LAND_SQUASH_TIME) * Math.PI) : 0;
    const airHeight = state.groundY === null ? 0 : Math.max(0, state.y - state.groundY);
    const targetStretch = grounded ? 1 : 1 + clamp(airHeight * 0.014, 0, 0.045);
    const targetSquash = 1 + landFactor * LAND_SQUASH_AMOUNT;
    this.stretchY += (targetStretch - this.stretchY) * (1 - Math.exp(-12 * dt));
    this.squashXZ += (targetSquash - this.squashXZ) * (1 - Math.exp(-18 * dt));

    // 跑动起伏：由支撑腿运动学反推骨盆高度（鞋底始终贴地），腾空段平滑抬升
    const uL = runCyclePhase(this.runPhase);
    const gaitDrop =
      gaitVerticalOffset(uL) * this.runBlend * this.moveBlend * (1 - this.slideBlend);
    const idleBob = (Math.sin(this.elapsed * 1.9) * 0.004 + 0.004) * (1 - this.moveBlend);
    const bob = grounded && !sliding ? gaitDrop + idleBob : 0;
    // 跑动重心左右摆动：支撑中期（u ≈ 0.12）压向支撑侧（左腿支撑 → -X）
    const runSway =
      -RUN_SWAY * Math.cos(Math.PI * 2 * (uL - 0.12)) * this.runBlend * (0.5 + 0.5 * speedRatio);
    const swayX = grounded && !sliding ? runSway : 0;
    // 滑铲：整身下沉配合折腿低姿（不再把整身纵向压扁）；落地缓冲另有少量下压
    const slideDrop = SLIDE_DROP * this.slideBlend;
    const landDrop = landFactor * LAND_DROP * (1 - this.slideBlend);
    // 阴影代理跟随滑铲压低（高度减半），同时补偿整身下沉把代理底部贴回地面
    this.shadowCaster.scale.set(1 + 0.15 * this.slideBlend, 1 - 0.5 * this.slideBlend, 1);
    this.shadowCaster.position.y = 0.84 * (1 - 0.5 * this.slideBlend) + slideDrop;
    this.group.scale.set(
      this.squashXZ * (2 - this.stretchY),
      this.stretchY * (2 - this.squashXZ),
      this.squashXZ * (2 - this.stretchY),
    );
    this.group.position.set(state.x + swayX, state.y + bob - slideDrop - landDrop, state.z);
    // 滑铲时整身略侧转 + 侧倾：追尾视角下露出斜向动态轮廓（肩线 / 尾腿 / 拖后手臂错开）
    this.group.rotation.set(
      0,
      this.steerYaw + SLIDE_ROOT_YAW * this.slideBlend,
      this.leanZ + SLIDE_ROOT_ROLL * this.slideBlend,
    );

    // 骨骼姿态：自然步态 / 起跳 / 下落 / 落地缓冲 / 滑铲 / 待机 / 受击
    this.applyRigPose(landFactor);
    // 飘带：速度后飘 + 波动 + 变道 / 腾空 / 滑铲影响

    // 棱镜特效：光晕呼吸、晶片绕身浮动、地面光环、速度拖尾、落地冲击环 + 滑铲光带 / 纸屑尾尘
    this.updateAura(state, dt, grounded, speedRatio);
    this.updateSlideFx(state, dt, grounded, speedRatio);

    if (state.groundY === null) {
      this.shadow.mesh.visible = false;
    } else {
      this.shadow.mesh.visible = true;
      this.shadow.mesh.position.y = state.groundY + 0.02;
      this.shadow.setPosition(state.x, state.z);
      // 滑铲时影子顺着身体拉长（局部 Y 对应世界 Z 轴）
      this.shadow.mesh.scale.set(1 + 0.1 * this.slideBlend, 1 + 0.5 * this.slideBlend, 1);
      const heightAboveGround = Math.max(0, state.y - state.groundY);
      this.shadow.setOpacity(clamp(0.3 - heightAboveGround * 0.1, 0.06, 0.3));
    }

    // 材质：核心 / 棱翼自发光呼吸 + 菲涅尔轮廓光；受击 0.25s 闪红（完整闪白 / 镜头震动在 P8）
    const flashing = state.hurtFlashRemaining > 0;
    const pulse = flashing ? (Math.sin(this.elapsed * 45) * 0.5 + 0.5) * 0.7 : 0;
    const breathe = 0.5 + 0.5 * Math.sin(this.elapsed * 2.6);
    for (const entry of this.tracked) {
      if (flashing) {
        entry.material.emissive.copy(this.hurtColor);
        entry.material.emissiveIntensity = pulse;
        entry.rimStrength.value = entry.baseRim * 0.15;
      } else {
        entry.material.emissive.copy(entry.baseEmissive);
        const strength =
          entry.role === 'core'
            ? 1 + 0.32 * breathe
            : entry.role === 'wing'
              ? 0.9 + 0.28 * breathe
              : 1 + 0.08 * breathe;
        entry.material.emissiveIntensity = entry.baseIntensity * strength;
        entry.rimStrength.value = entry.baseRim * (0.82 + 0.18 * breathe);
      }
    }
  }

  /**
   * 自然姿态合成（所有关节目标角先按「跑 / 腾空 / 滑铲 / 待机」权重加权混合，
   * 再叠加落地屈膝缓冲、受击后仰与变道配平；全部为连续三角函数 / 平滑钟形窗，无跳变）。
   */
  private applyRigPose(landFactor: number): void {
    const rig = this.rig;
    if (rig === null) return;
    const p = this.pose;

    const wRunRaw = this.runBlend * this.moveBlend;
    const wSlideRaw = this.slideBlend;
    const wAirRaw = this.airBlend * (1 - wSlideRaw);
    const wIdleRaw = Math.max(0, 1 - (wRunRaw + wAirRaw + wSlideRaw));
    const total = Math.max(1e-5, wRunRaw + wAirRaw + wSlideRaw + wIdleRaw);
    const wRun = wRunRaw / total;
    const wIdle = wIdleRaw / total;
    const aWeight = wAirRaw / total;
    const sWeight = wSlideRaw / total;

    // ---- 跑动步态：左右腿相差半个周期（u = 0 为脚跟着地瞬间）----
    const uL = runCyclePhase(this.runPhase);
    const uR = runCyclePhase(this.runPhase + Math.PI);
    const gaitL = legGait(uL);
    const gaitR = legGait(uR);
    const phaseArm = uL * Math.PI * 2;
    const cosArm = Math.cos(phaseArm - 0.2); // 摆臂略滞后于同侧腿
    const sinArm = Math.sin(phaseArm - 0.2);
    const cosFore = Math.cos(phaseArm - 0.55); // 前臂再滞后一点，甩出鞭打感
    // 手臂与同侧腿反相：腿在前时同侧臂后摆（v18 强化冲刺摆臂：后摆上臂约 +63° 并打开后肘，
    // 手明确甩到臀后外侧约 0.26m；前摆上臂约 -25° 肘收约 111° 手抬到胸前 / 下巴高度）。
    // 左右镜像对称，肩外展：前摆约 0.10、后摆约 0.18（rad），双臂在身体两侧摆开不贴躯干。
    const armRunL = 0.18 + 0.62 * cosArm;
    const armRunR = 0.18 - 0.62 * cosArm;
    const foreRunL = -(1.08 - 0.7 * cosArm - 0.06 * cosFore);
    const foreRunR = -(1.08 + 0.7 * cosArm - 0.06 * cosFore);
    // 肩外展随摆臂（v19/v21）：左臂负 Z / 右臂正 Z = 外展，肘始终离开躯干侧面约 7.5~13°，
    // 前后摆时手臂在身体两侧自然「钟摆」而不是贴着衣服滑；后摆略外展更多。
    const armRunLZ = -(0.18 + 0.05 * cosArm);
    const armRunRZ = 0.18 - 0.05 * cosArm;
    // 躯干：前倾更有冲刺感 + 肩髋反向扭转（与腿反相，v20 略收扭转避免前摆手横穿胸口）+
    // 随步态起伏的俯仰 / 侧滚；头部反向补偿稳住视线
    const bobPhase = Math.PI * 4 * (uL - 0.12);
    const torsoRunX = 0.28 + 0.025 * Math.cos(bobPhase + 0.5);
    const torsoRunY = -0.2 * cosArm;
    const torsoRunZ = 0.05 * sinArm;
    const headRunX = -0.2 - 0.014 * Math.cos(bobPhase);
    const headRunY = 0.16 * cosArm;
    const headRunZ = -0.038 * sinArm;

    // ---- 腾空（按垂直速度在「起跳提膝」与「下落伸腿」之间插值）----
    const ascend = clamp01((this.smoothVy + 1.5) / 7.5);
    const airThighL = lerp(-0.52, -1.05, ascend);
    const airKneeL = lerp(0.34, 1.3, ascend);
    const airFootL = lerp(-0.14, 0.22, ascend);
    const airThighR = lerp(0.24, 0.42, ascend);
    const airKneeR = lerp(0.46, 0.72, ascend);
    const airFootR = lerp(0.26, 0.48, ascend);
    const airArmL = lerp(0.18, 0.52, ascend);
    const airArmR = lerp(-0.28, -0.64, ascend);
    const airArmLZ = -0.12;
    const airArmRZ = 0.12;
    const airForeL = lerp(-0.78, -0.95, ascend);
    const airForeR = lerp(-0.92, -1.2, ascend);
    const airTorsoX = lerp(0.08, 0.16, ascend);
    const airTorsoY = 0.1 * ascend;
    const airTorsoZ = 0.03 * ascend;
    const airHeadX = -0.08;
    const airHeadY = -0.07 * ascend;

    // ---- 滑铲（2026-12-19 第十四批精修：「天天酷跑式」前倾流线滑铲）----
    // 第十三批解决了「一手撑地前探 + 后腿靴子翘起」的爬行感，但近看仍有「单膝跪地 + 双臂张翅」：
    // 右膝几乎贴地、双臂外展过大且肘超伸。本批：
    // - 躯干前倾约 64° 压低（绝不后仰），头在前上方看路；
    // - 左腿前伸脚跟着地（累计脚掌 -0.68 rad，脚尖上翘）；
    // - 右腿折叠收起但膝盖离地抬高（大腿 -1.25、小腿累计 +1.35、脚掌归零平贴），不再单膝跪地；
    // - 双臂顺着前倾的躯干向后下方拖曳（上臂局部约 +0.16 / +0.28 rad）、肘弯约 35–45° 收在髋侧后方，
    //   既不撑地也不平举成「翅膀 / 超人飞」。
    const slideBreath = Math.sin(this.elapsed * 11) * 0.014;
    const slideThighL = -1.42;
    const slideKneeL = 0.3;
    const slideFootL = 0.44; // 左脚累计 -0.68 rad：脚跟贴地、脚尖上翘
    const slideThighR = -1.25;
    const slideKneeR = 2.6; // 累计小腿 +1.35 rad：小腿向后收折、膝盖离地
    const slideFootR = -1.35; // 累计脚掌 0 rad：靴底平贴地面收在身下
    const slideArmL = 0.16 + slideBreath;
    const slideArmR = 0.28 - slideBreath;
    const slideArmLZ = -0.18;
    const slideArmRZ = 0.2;
    const slideForeL = -0.62;
    const slideForeR = -0.78;
    const slideTorsoX = 1.12 + slideBreath * 0.7; // 正值 = 前倾约 64°（绝不后仰）
    const slideTorsoY = 0.12;
    const slideTorsoZ = 0.06;
    const slideHeadX = -1.02; // 前倾躯干上抬头看前方（累计约 +0.10 rad）
    const slideHeadY = -0.1;
    const slideHeadZ = -0.05;
    // 大腿外展：左腿轻微外开、右腿略外展（膝盖从侧后方探出）
    const slideThighLZ = -0.08;
    const slideThighRZ = 0.26;

    // ---- 待机（重心轻摆 + 呼吸 + 缓慢环顾；手臂自然下垂略屈肘，脚掌贴地）----
    const breath = Math.sin(this.elapsed * 1.8);
    const sway = Math.sin(this.elapsed * 0.75 + 0.4);
    const look = Math.sin(this.elapsed * 0.45 + 1.2);
    const idleThighL = -0.05 + sway * 0.012;
    const idleThighR = 0.025 - sway * 0.012;
    const idleKneeL = 0.06 - sway * 0.01;
    const idleKneeR = 0.05 + sway * 0.01;
    const idleFootL = -(idleThighL + idleKneeL);
    const idleFootR = -(idleThighR + idleKneeR);
    const idleArmL = 0.04 + breath * 0.02 + sway * 0.015;
    const idleArmR = 0.03 - breath * 0.018 - sway * 0.015;
    const idleArmLZ = -(0.07 + breath * 0.01);
    const idleArmRZ = 0.07 + breath * 0.01;
    const idleForeL = -0.26 + breath * 0.03;
    const idleForeR = -0.22 - breath * 0.03;
    const idleTorsoX = 0.03 + breath * 0.008;
    const idleTorsoY = look * 0.07;
    const idleTorsoZ = sway * 0.02;
    const idleHeadX = -0.02 + breath * 0.01;
    const idleHeadY = -look * 0.18 + sway * 0.03;
    const idleHeadZ = -sway * 0.02;

    // ---- 加权混合 ----
    p.torsoX = wRun * torsoRunX + aWeight * airTorsoX + sWeight * slideTorsoX + wIdle * idleTorsoX;
    p.torsoY = wRun * torsoRunY + aWeight * airTorsoY + sWeight * slideTorsoY + wIdle * idleTorsoY;
    p.torsoZ = wRun * torsoRunZ + aWeight * airTorsoZ + sWeight * slideTorsoZ + wIdle * idleTorsoZ;
    p.headX = wRun * headRunX + aWeight * airHeadX + sWeight * slideHeadX + wIdle * idleHeadX;
    p.headY = wRun * headRunY + aWeight * airHeadY + sWeight * slideHeadY + wIdle * idleHeadY;
    p.headZ = wRun * headRunZ + sWeight * slideHeadZ + wIdle * idleHeadZ;
    p.armLX = wRun * armRunL + aWeight * airArmL + sWeight * slideArmL + wIdle * idleArmL;
    p.armRX = wRun * armRunR + aWeight * airArmR + sWeight * slideArmR + wIdle * idleArmR;
    p.armLZ = wRun * armRunLZ + aWeight * airArmLZ + sWeight * slideArmLZ + wIdle * idleArmLZ;
    p.armRZ = wRun * armRunRZ + aWeight * airArmRZ + sWeight * slideArmRZ + wIdle * idleArmRZ;
    p.foreLX = wRun * foreRunL + aWeight * airForeL + sWeight * slideForeL + wIdle * idleForeL;
    p.foreRX = wRun * foreRunR + aWeight * airForeR + sWeight * slideForeR + wIdle * idleForeR;
    p.thighLX = wRun * gaitL.hip + aWeight * airThighL + sWeight * slideThighL + wIdle * idleThighL;
    p.thighRX = wRun * gaitR.hip + aWeight * airThighR + sWeight * slideThighR + wIdle * idleThighR;
    // 大腿内外展：跑动 / 待机微微内收（膝盖朝前）、腾空略开；滑铲左右腿不对称外展
    const thighInward = wRun * 0.03 + aWeight * 0.04 + wIdle * 0.02;
    p.thighLZ = thighInward + sWeight * slideThighLZ;
    p.thighRZ = -thighInward + sWeight * slideThighRZ;
    p.shinLX = wRun * gaitL.knee + aWeight * airKneeL + sWeight * slideKneeL + wIdle * idleKneeL;
    p.shinRX = wRun * gaitR.knee + aWeight * airKneeR + sWeight * slideKneeR + wIdle * idleKneeR;
    p.footLX = wRun * gaitL.foot + aWeight * airFootL + sWeight * slideFootL + wIdle * idleFootL;
    p.footRX = wRun * gaitR.foot + aWeight * airFootR + sWeight * slideFootR + wIdle * idleFootR;

    // 落地缓冲：屈膝 + 髋部下沉（group 同步下压 LAND_DROP）+ 躯干前倾 + 手臂前收平衡；
    // 脚踝反向抵消大腿 + 小腿的累计屈曲，落地的瞬间脚掌保持贴地
    const land = landFactor * (1 - sWeight);
    if (land > 0.001) {
      p.thighLX -= 0.42 * land;
      p.thighRX -= 0.42 * land;
      p.shinLX += 0.85 * land;
      p.shinRX += 0.85 * land;
      p.footLX -= 0.43 * land;
      p.footRX -= 0.43 * land;
      p.torsoX += 0.14 * land;
      p.headX -= 0.08 * land;
      p.armLX -= 0.2 * land;
      p.armRX -= 0.2 * land;
      p.foreLX -= 0.15 * land;
      p.foreRX -= 0.15 * land;
    }
    // 受击：轻微后仰 + 手臂外展
    if (this.hurtBlend > 0.001) {
      const hurt = this.hurtBlend;
      p.torsoX -= 0.12 * hurt;
      p.headX -= 0.08 * hurt;
      p.armLZ -= 0.16 * hurt;
      p.armRZ += 0.16 * hurt;
    }
    // 变道时手臂外展配平、躯干反向侧倾
    const laneBalance = this.leanZ;
    p.armLZ += laneBalance * 0.55;
    p.armRZ -= laneBalance * 0.55;
    p.torsoZ -= laneBalance * 0.35;

    const set = (node: THREE.Object3D | null, x: number, y = 0, z = 0): void => {
      if (node !== null) node.rotation.set(x, y, z);
    };
    set(rig.torso, p.torsoX, p.torsoY, p.torsoZ);
    set(rig.head, p.headX, p.headY, p.headZ);
    set(rig.armL, p.armLX, 0, p.armLZ);
    set(rig.armR, p.armRX, 0, p.armRZ);
    set(rig.forearmL, p.foreLX);
    set(rig.forearmR, p.foreRX);
    set(rig.legL, p.thighLX, 0, p.thighLZ);
    set(rig.legR, p.thighRX, 0, p.thighRZ);
    set(rig.shinL, p.shinLX);
    set(rig.shinR, p.shinRX);
    set(rig.footL, p.footLX);
    set(rig.footR, p.footRX);
  }

  /** 滑铲特效（2026-12-19 第十一批）：贴地速度光带 + 池化纸屑尾尘（纯表现，不影响判定） */
  private updateSlideFx(
    state: PlayerViewState,
    dt: number,
    grounded: boolean,
    speedRatio: number,
  ): void {
    const slide = this.slideBlend;
    const groundY = state.groundY;
    const slidingNow = slide > 0.08 && grounded && groundY !== null;
    if (slidingNow) {
      if (!this.wasSliding) {
        // 入铲瞬间的爆尘：脚下一圈向后外侧扬起
        for (let i = 0; i < SLIDE_DUST_BURST; i += 1) {
          this.emitSlideDust(state, groundY, 0.75 + speedRatio * 0.45);
        }
      }
      this.dustAccumulator +=
        dt *
        (SLIDE_DUST_RATE_MIN +
          (SLIDE_DUST_RATE_MAX - SLIDE_DUST_RATE_MIN) * speedRatio);
      let guard = 0;
      while (this.dustAccumulator >= 1 && guard < 8) {
        this.dustAccumulator -= 1;
        guard += 1;
        this.emitSlideDust(state, groundY, 1);
      }
    } else {
      this.dustAccumulator = Math.min(this.dustAccumulator, 1);
    }
    this.wasSliding = slidingNow;

    // 贴地速度光带：只在下滑时显现，长度随混合权重拉长
    if (slide > 0.02 && groundY !== null) {
      this.slideStreak.visible = true;
      const length = SLIDE_STREAK_LENGTH * (0.75 + 0.35 * slide);
      this.slideStreak.position.set(state.x, groundY + SLIDE_STREAK_Y, state.z - length / 2 + 0.24);
      this.slideStreak.scale.set(1.02 + 0.25 * slide, 1, length);
      this.slideStreakMaterial.opacity = slide * (0.28 + 0.07 * Math.sin(this.elapsed * 19));
    } else if (this.slideStreak.visible) {
      this.slideStreak.visible = false;
    }

    // 尾尘粒子推进（世界坐标：粒子留在原地被角色甩在后面，自然形成拖尾）
    for (const p of this.slideDust) {
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      p.velocity.y -= 6.2 * dt;
      p.mesh.position.addScaledVector(p.velocity, dt);
      const t = p.age / p.life;
      const size = p.baseSize * (0.75 + 0.9 * (1 - t)) * (1 - 0.35 * t);
      p.mesh.scale.setScalar(size);
      p.mesh.rotation.x += p.spin.x * dt;
      p.mesh.rotation.y += p.spin.y * dt;
      p.mesh.rotation.z += p.spin.z * dt;
      p.material.opacity = Math.pow(1 - t, 1.25) * 0.9;
    }
  }

  /** 确定性伪随机（尾尘抖动，不污染全局 RNG） */
  private nextDustRandom(): number {
    this.dustSeed = (Math.imul(this.dustSeed, 1664525) + 1013904223) >>> 0;
    return this.dustSeed / 4294967296;
  }

  private emitSlideDust(state: PlayerViewState, groundY: number, strength: number): void {
    const particle = this.slideDust.find((p) => !p.active);
    if (particle === undefined) return;
    const rand = (): number => this.nextDustRandom();
    // 起尘点：后腿 / 脚跟拖地附近（略偏右后），burst 时向外散开
    const spread = (rand() - 0.5) * 0.5;
    particle.mesh.position.set(
      state.x + 0.1 + spread * (0.6 + 0.5 * (1 - strength)),
      groundY + 0.035 + rand() * 0.05,
      state.z - 0.2 + (rand() - 0.5) * 0.55,
    );
    particle.velocity.set(
      (rand() - 0.55) * 1.8,
      (0.65 + rand() * 1.35) * strength,
      -0.7 - rand() * 2.1,
    );
    particle.age = 0;
    particle.life = 0.26 + rand() * 0.3;
    particle.baseSize = 0.045 + rand() * 0.055;
    particle.spin.set((rand() - 0.5) * 12, (rand() - 0.5) * 10, (rand() - 0.5) * 12);
    // 三分之二奶油色纸屑、三分之一青色棱晶火花
    particle.material.color.setHex(rand() < 0.34 ? 0x9cf7e4 : 0xfff0d2);
    particle.material.opacity = 0.9;
    particle.mesh.scale.setScalar(particle.baseSize);
    particle.mesh.rotation.set(rand() * 6, rand() * 6, rand() * 6);
    particle.mesh.visible = true;
    particle.active = true;
  }

  /** 光环 / 晶片 / 地面圈 / 拖尾 / 冲击环（纯表现） */
  private updateAura(
    state: PlayerViewState,
    dt: number,
    grounded: boolean,
    speedRatio: number,
  ): void {
    // 棱镜光环：光晕随呼吸脉动，晶片绕身浮动（跟脚底位置、不随身体压缩）；滑铲时整体压低、绕得更开
    this.aura.position.set(state.x, state.y, state.z);
    const auraLift = 1 - 0.42 * this.slideBlend;
    this.haloMaterial.opacity = 0.22 + 0.1 * (0.5 + 0.5 * Math.sin(this.elapsed * 3.4));
    this.halo.position.y = SHARD_HEIGHT * auraLift;
    this.halo.scale.setScalar((1.95 + 0.18 * Math.sin(this.elapsed * 2.6)) * (1 + 0.14 * this.slideBlend));
    const orbit = this.elapsed * (2.1 + 1.1 * this.slideBlend);
    const shardDummy = this.shardDummy;
    for (let i = 0; i < SHARD_COUNT; i += 1) {
      const angle = orbit + (i * Math.PI * 2) / SHARD_COUNT;
      const radius =
        SHARD_ORBIT_RADIUS +
        0.08 * Math.sin(this.elapsed * 1.8 + i * 1.3) +
        (i % 2) * 0.06 +
        0.16 * this.slideBlend;
      const height =
        SHARD_HEIGHT * auraLift + 0.34 * Math.sin(this.elapsed * 2.2 + i * 1.9);
      shardDummy.position.set(Math.cos(angle) * radius, height, Math.sin(angle) * radius);
      shardDummy.rotation.set(
        this.elapsed * 1.9 + i * 0.7,
        this.elapsed * 2.8 + i,
        this.elapsed * 1.3,
      );
      shardDummy.scale.setScalar(0.62 + ((i * 37) % 5) * 0.1);
      shardDummy.updateMatrix();
      this.shardMesh.setMatrixAt(i, shardDummy.matrix);
    }
    this.shardMesh.instanceMatrix.needsUpdate = true;

    // 地面光环：贴地呼吸 + 速度 / 滑铲时稍亮、扩开
    const groundY = state.groundY;
    if (groundY === null) {
      this.groundRing.visible = false;
    } else {
      this.groundRing.visible = true;
      this.groundRing.position.set(state.x, groundY + 0.03, state.z);
      const scale =
        0.82 +
        0.1 * Math.sin(this.elapsed * 2.4) +
        0.08 * speedRatio +
        0.08 * this.slideBlend;
      this.groundRing.scale.setScalar(scale);
      this.groundRingMaterial.opacity =
        (0.2 + 0.12 * speedRatio + 0.04 * this.slideBlend) * (grounded ? 1 : 0.45);
    }

    // 护盾 / 无敌残影（第二十四批）
    const shieldRemaining = state.shieldRemaining ?? 0;
    const invulnerable = (state.invulnerableRemaining ?? 0) > 0;
    const shieldVisible = shieldRemaining > 0 || invulnerable;
    this.shieldBubble.visible = shieldVisible;
    this.shieldWire.visible = shieldVisible;
    if (shieldVisible) {
      const shieldY = state.y + state.height * 0.56;
      const shieldScale = 0.94 + 0.05 * Math.sin(this.elapsed * 5.2);
      this.shieldBubble.position.set(state.x, shieldY, state.z);
      this.shieldBubble.scale.setScalar(shieldScale);
      this.shieldBubbleMaterial.opacity =
        shieldRemaining > 0 ? 0.13 + 0.05 * Math.sin(this.elapsed * 4.4) : 0.04;
      this.shieldWire.position.copy(this.shieldBubble.position);
      this.shieldWire.scale.setScalar(shieldScale);
      this.shieldWire.rotation.set(this.elapsed * 0.45, this.elapsed * 0.8, 0);
      this.shieldWireMaterial.opacity =
        shieldRemaining > 0 ? 0.5 : 0.16 + 0.16 * Math.abs(Math.sin(this.elapsed * 26));
    }

    // 磁铁磁场（第二十五批优化）：多环陀螺 + 螺旋向心晶片 + 柔光；快结束时整体渐隐
    const magnetRemaining = state.magnetRemaining ?? 0;
    const magnetActive = magnetRemaining > 0;
    this.magnetField.visible = magnetActive;
    if (magnetActive) {
      this.magnetField.position.set(state.x, state.y, state.z);
      const fade = clamp01(magnetRemaining / 0.7);
      const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 7.5);
      for (const ring of this.magnetRings) {
        ring.pivot.rotation.set(ring.baseX, this.elapsed * ring.spin, ring.baseZ, 'YXZ');
        const ringPulse = 1 + 0.07 * Math.sin(this.elapsed * 5.2 + ring.phase);
        ring.pivot.scale.setScalar(ringPulse);
        ring.material.opacity =
          ring.baseOpacity * (0.62 + 0.38 * Math.sin(this.elapsed * 6.4 + ring.phase)) * (0.35 + 0.65 * fade);
      }
      this.magnetGlowMaterial.opacity = (0.14 + 0.1 * pulse) * (0.35 + 0.65 * fade);
      this.magnetGlow.scale.setScalar(2.5 + 0.25 * pulse);

      const dummy = this.magnetSparkDummy;
      const t = this.elapsed;
      for (let i = 0; i < this.magnetSparkCount; i += 1) {
        const phase = (t * (0.68 + (i % 3) * 0.09) + i * 0.137) % 1;
        const direction = i % 2 === 0 ? 1 : -1;
        const angle = i * 2.399963 + direction * t * (1.5 + (i % 4) * 0.22);
        const radius = (1.95 - phase * 1.35) * (0.92 + 0.08 * Math.sin(t * 3 + i));
        const y = 0.22 + phase * 2.05 + 0.12 * Math.sin(t * 4.2 + i * 1.3);
        const scale = (0.55 + 0.45 * Math.sin(phase * Math.PI)) * (0.78 + (i % 3) * 0.14);
        dummy.position.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
        dummy.rotation.set(t * 2.1 + i, t * 3.3 + i * 0.6, t * 1.7);
        dummy.scale.setScalar(scale * (0.35 + 0.65 * fade));
        dummy.updateMatrix();
        this.magnetSparks.setMatrixAt(i, dummy.matrix);
      }
      this.magnetSparks.instanceMatrix.needsUpdate = true;
    }

    // 速度拖尾：贴地飘带，移动 / 高速时显现，腾空时减弱
    if (groundY === null || this.moveBlend < 0.02) {
      this.trail.visible = false;
    } else {
      this.trail.visible = true;
      const length = 1.1 + speedRatio * 2.3;
      this.trail.position.set(state.x, groundY + 0.04, state.z - length / 2 + 0.12);
      this.trail.scale.set(0.85 + 0.25 * speedRatio, 1, length);
      this.trailMaterial.opacity = this.moveBlend * (0.3 + 0.3 * speedRatio) * (grounded ? 1 : 0.35);
    }

    // 落地冲击环：固定在落地点扩散消散
    if (this.shockTime < SHOCK_TIME) {
      this.shockTime += dt;
      const t = clamp01(this.shockTime / SHOCK_TIME);
      this.shockRing.visible = true;
      this.shockRing.position.copy(this.shockOrigin);
      this.shockRing.scale.setScalar(0.7 + t * 1.7);
      this.shockMaterial.opacity = (1 - t) * 0.55;
    } else if (this.shockRing.visible) {
      this.shockRing.visible = false;
    }
  }
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** 材质角色：按材质名（prism_front_accent / prism_back_accent / primary / secondary）识别 */
function materialRole(name: string): MaterialRole {
  const lower = name.toLowerCase();
  if (lower.includes('front') || lower.includes('core')) return 'core';
  if (lower.includes('back') || lower.includes('wing')) return 'wing';
  if (lower.includes('secondary')) return 'secondary';
  if (lower.includes('primary')) return 'primary';
  return 'other';
}

/**
 * 按节点名把平铺的关节部件重新挂成骨骼层级（GLB 与程序化模型同构，均为 12 节点）：
 * 躯干 →（头 / 上臂 → 前臂）；腿 → 小腿 → 脚踝。节点枢轴在关节处，旋转即绕关节摆动。
 * 节点缺失时对应关节为 null，其余动画与特效照常工作。
 */
function setupRig(root: THREE.Object3D): CharacterRig | null {
  const find = (name: string): THREE.Object3D | null => root.getObjectByName(name) ?? null;
  const rig: CharacterRig = {
    torso: find('prism_torso'),
    head: find('prism_head'),
    armL: find('prism_arm_l'),
    armR: find('prism_arm_r'),
    forearmL: find('prism_forearm_l'),
    forearmR: find('prism_forearm_r'),
    legL: find('prism_leg_l'),
    legR: find('prism_leg_r'),
    shinL: find('prism_shin_l'),
    shinR: find('prism_shin_r'),
    footL: find('prism_foot_l'),
    footR: find('prism_foot_r'),
  };
  const nodes = Object.values(rig).filter((n): n is THREE.Object3D => n !== null);
  if (nodes.length === 0) return null;
  const rest = new Map<THREE.Object3D, THREE.Vector3>();
  for (const node of nodes) rest.set(node, node.position.clone());
  const reparent = (child: THREE.Object3D | null, parent: THREE.Object3D | null): void => {
    if (child === null || parent === null || child === parent) return;
    const childRest = rest.get(child);
    const parentRest = rest.get(parent);
    if (childRest === undefined || parentRest === undefined) return;
    const local = childRest.clone().sub(parentRest);
    parent.add(child);
    child.position.copy(local);
  };
  reparent(rig.head, rig.torso);
  reparent(rig.armL, rig.torso);
  reparent(rig.armR, rig.torso);
  reparent(rig.forearmL, rig.armL);
  reparent(rig.forearmR, rig.armR);
  reparent(rig.shinL, rig.legL);
  reparent(rig.shinR, rig.legR);
  reparent(rig.footL, rig.shinL);
  reparent(rig.footR, rig.shinR);
  return rig;
}

/**
 * 给 MeshStandardMaterial 注入菲涅尔轮廓光：在 <opaque_fragment> 之前把
 * `rimColor * pow(1 − max(dot(normal, viewDir), 0), 2.6) * rimStrength` 加到 outgoingLight。
 * 只改片元着色器的一个注入点；找不到注入点或编译环境异常时保持原材质不变（返回强度占位）。
 */
function injectRimLight(
  material: THREE.MeshStandardMaterial,
  color: THREE.Color,
  strength: number,
): { value: number } {
  const rimStrength = { value: strength };
  const anchor = '#include <opaque_fragment>';
  try {
    const rimColor = { value: color.clone() };
    material.onBeforeCompile = (shader) => {
      if (!shader.fragmentShader.includes(anchor)) return;
      shader.uniforms.uRimColor = rimColor;
      shader.uniforms.uRimStrength = rimStrength;
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nuniform vec3 uRimColor;\nuniform float uRimStrength;',
        )
        .replace(
          anchor,
          `{
            vec3 rimView = normalize( vViewPosition );
            float rimFacing = clamp( dot( normalize( normal ), rimView ), 0.0, 1.0 );
            float rimFresnel = pow( 1.0 - rimFacing, 2.6 );
            outgoingLight += uRimColor * ( rimFresnel * uRimStrength );
          }
          ${anchor}`,
        );
    };
    material.customProgramCacheKey = () => 'prism-rim';
    material.needsUpdate = true;
  } catch {
    // 保持原材质
  }
  return rimStrength;
}

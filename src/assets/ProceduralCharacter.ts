import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { AppearanceDefinition, AppearancePalette } from '../gameplay/appearanceCatalog';

type ColorKey = 'primary' | 'secondary' | 'front' | 'back';
type Vec3 = readonly [number, number, number];

/** 材质名 / 自发光强度与 prism.glb（build_characters.py v8：primary / secondary / front_accent / back_accent 四色兜底，GLB 另有 skin / hair / eye 三材质）保持一致；PlayerView 按材质名识别角色与轮廓光（GLB 带贴图，程序化兜底为纯色） */
const MATERIAL_NAMES: Record<ColorKey, string> = {
  primary: 'prism_primary',
  secondary: 'prism_secondary',
  front: 'prism_front_accent',
  back: 'prism_back_accent',
};
const EMISSIVE: Record<ColorKey, number> = { primary: 0.16, secondary: 0.08, front: 0.9, back: 0.55 };

/** 关节枢轴（与 GLB 节点名 / 平移一一对应；PlayerView 按节点名重挂层级并驱动动作） */
const PIVOTS: Record<string, Vec3> = {
  prism_torso: [0, 0.94, 0.089],
  prism_head: [0, 1.52, 0.089],
  prism_arm_l: [-0.195, 1.43, 0.089],
  prism_arm_r: [0.195, 1.43, 0.089],
  prism_forearm_l: [-0.195, 1.16, 0.089],
  prism_forearm_r: [0.195, 1.16, 0.089],
  prism_leg_l: [-0.095, 0.94, 0.089],
  prism_leg_r: [0.095, 0.94, 0.089],
  prism_shin_l: [-0.095, 0.52, 0.089],
  prism_shin_r: [0.095, 0.52, 0.089],
  prism_foot_l: [-0.095, 0.135, 0.077],
  prism_foot_r: [0.095, 0.135, 0.077],
};

interface Ring {
  y: number;
  rx: number;
  rz: number;
  cx?: number;
  cz?: number;
}

interface LoftOptions {
  capStart?: boolean;
  capEnd?: boolean;
}

/** 光滑放样：多段椭圆截面围成有机曲面（与 Blender 的 loft 同思路；three 坐标：+Y 上、+Z 前） */
function loftGeometry(
  rings: readonly Ring[],
  sides = 14,
  options: LoftOptions = {},
): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  for (const ring of rings) {
    const cx = ring.cx ?? 0;
    const cz = ring.cz ?? 0;
    for (let i = 0; i < sides; i += 1) {
      const angle = (i / sides) * Math.PI * 2;
      positions.push(cx + ring.rx * Math.cos(angle), ring.y, cz + ring.rz * Math.sin(angle));
    }
  }
  for (let r = 0; r < rings.length - 1; r += 1) {
    for (let i = 0; i < sides; i += 1) {
      const j = (i + 1) % sides;
      const a = r * sides + i;
      const b = r * sides + j;
      const c = (r + 1) * sides + i;
      const d = (r + 1) * sides + j;
      indices.push(a, c, d, a, d, b);
    }
  }
  const addCap = (ringIndex: number, top: boolean): void => {
    const ring = rings[ringIndex];
    if (ring === undefined) return;
    const start = ringIndex * sides;
    const center = positions.length / 3;
    positions.push(ring.cx ?? 0, ring.y, ring.cz ?? 0);
    for (let i = 0; i < sides; i += 1) {
      const j = (i + 1) % sides;
      if (top) indices.push(center, start + j, start + i);
      else indices.push(center, start + i, start + j);
    }
  };
  if (options.capStart !== false) addCap(0, false);
  if (options.capEnd !== false) addCap(rings.length - 1, true);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** 把几何体按「平移 → 旋转 → 缩放」变换后返回（几何直接用于合并，不再依赖对象矩阵） */
function placed(
  geometry: THREE.BufferGeometry,
  position: Vec3 = [0, 0, 0],
  rotation: Vec3 = [0, 0, 0],
  scale: Vec3 = [1, 1, 1],
): THREE.BufferGeometry {
  geometry.applyMatrix4(
    new THREE.Matrix4().compose(
      new THREE.Vector3(...position),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
      new THREE.Vector3(...scale),
    ),
  );
  return geometry;
}

function ellipsoid(radius: Vec3, position: Vec3, rotation: Vec3 = [0, 0, 0]): THREE.BufferGeometry {
  return placed(new THREE.SphereGeometry(1, 16, 10), position, rotation, radius);
}

function gem(
  rx: number,
  ry: number,
  rz: number,
  position: Vec3,
  rotation: Vec3 = [0, 0, 0],
): THREE.BufferGeometry {
  return placed(new THREE.OctahedronGeometry(1, 0), position, rotation, [rx, ry, rz]);
}

/** 扁平羽片 / 衣摆：沿脊线铺出菱形截面（与 Blender blade 同构；flatAxis 为「薄」的方向） */
function bladeGeometry(
  spine: readonly Vec3[],
  widths: readonly number[],
  thickness: number,
  flatAxis: Vec3 = [1, 0, 0],
): THREE.BufferGeometry {
  const axis = new THREE.Vector3(...flatAxis).normalize();
  const points = spine.map((p) => new THREE.Vector3(...p));
  const sections: THREE.Vector3[][] = [];
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i < points.length; i += 1) {
    const prev = points[Math.max(0, i - 1)] ?? points[i];
    const next = points[Math.min(points.length - 1, i + 1)] ?? points[i];
    const current = points[i];
    if (current === undefined || prev === undefined || next === undefined) continue;
    const tangent = next.clone().sub(prev);
    if (tangent.lengthSq() < 1e-10) tangent.set(0, -1, 0);
    tangent.normalize();
    const side = tangent.clone().cross(axis);
    if (side.lengthSq() < 1e-8) side.set(0, 0, 1);
    side.normalize();
    const w = widths[Math.min(i, widths.length - 1)] ?? 0.02;
    const left = current.clone().addScaledVector(side, w);
    const top = current.clone().addScaledVector(axis, thickness);
    const right = current.clone().addScaledVector(side, -w);
    const bottom = current.clone().addScaledVector(axis, -thickness);
    const quad = [left, top, right, bottom];
    sections.push(quad);
    for (const vertex of quad) positions.push(vertex.x, vertex.y, vertex.z);
  }
  for (let k = 0; k < sections.length - 1; k += 1) {
    const a = k * 4;
    const b = (k + 1) * 4;
    for (let c = 0; c < 4; c += 1) {
      const d = (c + 1) % 4;
      indices.push(a + c, a + d, b + d, a + c, b + d, b + c);
    }
  }
  const last = (sections.length - 1) * 4;
  indices.push(0, 3, 2, 0, 2, 1);
  indices.push(last, last + 1, last + 2, last, last + 2, last + 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

class PartBuilder {
  private readonly byColor = new Map<ColorKey, THREE.BufferGeometry[]>();

  add(color: ColorKey, geometry: THREE.BufferGeometry): this {
    const list = this.byColor.get(color) ?? [];
    list.push(geometry);
    this.byColor.set(color, list);
    return this;
  }

  build(name: string, materials: Record<ColorKey, THREE.MeshStandardMaterial>): THREE.Group {
    const pivot = PIVOTS[name] ?? [0, 0, 0];
    const group = new THREE.Group();
    group.name = name;
    group.position.set(...pivot);
    for (const [color, geometries] of this.byColor) {
      const normalized = geometries.map((g) => {
        stripAttributes(g);
        const flat = g.index !== null ? g.toNonIndexed() : g;
        if (flat !== g) g.dispose();
        if (flat.getAttribute('normal') === undefined) flat.computeVertexNormals();
        return flat;
      });
      let merged: THREE.BufferGeometry | null = null;
      try {
        merged = mergeGeometries(normalized, false);
      } catch {
        merged = null;
      }
      for (const g of normalized) g.dispose();
      if (merged === null) continue;
      const mesh = new THREE.Mesh(merged, materials[color]);
      mesh.name = `${name}_${color}`;
      group.add(mesh);
    }
    return group;
  }
}

function stripAttributes(geometry: THREE.BufferGeometry): void {
  for (const name of Object.keys(geometry.attributes)) {
    if (name !== 'position' && name !== 'normal') geometry.deleteAttribute(name);
  }
  if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
}

/**
 * 程序化角色：棱镜 Prism 的占位 / 兜底模型（GLB 加载失败时使用）。
 * 与 `public/assets/models/prism.glb` 同构：12 个关节节点（躯干 / 头 / 上臂 / 前臂 / 大腿 / 小腿 / 脚踝，
 * 2026-12-19 v13 起已移除 4 段披帛节点）、原点在脚底、面朝 +Z、高约 1.88m；近似 v8 人类跑者造型
 * （象牙白折纸机能夹克 + 深靛蓝拼袖束脚裤 + 头发 + 脸）；GLB 使用 UV + 7 材质 28 张程序化 PBR 贴图，
 * 兜底模型为无贴图的 4 色纯色材质，枢轴与节点名保持一一对应。
 * 只负责视觉——碰撞始终是代码里的胶囊（见 FILE_STRUCTURE 硬规则 7）。
 */
export function buildProceduralCharacter(
  appearance: AppearanceDefinition,
  standHeight: number,
): THREE.Group {
  const root = new THREE.Group();
  root.name = `procedural-${appearance.id}`;
  const materials = createMaterials(appearance.palette);
  const nodes = buildParts(materials);
  const scale = standHeight / 1.8;
  root.scale.setScalar(scale);
  for (const node of nodes) root.add(node);
  return root;
}

function createMaterials(palette: AppearancePalette): Record<ColorKey, THREE.MeshStandardMaterial> {
  const colors: Record<ColorKey, string> = {
    primary: palette.primary,
    secondary: palette.secondary,
    front: palette.accent,
    back: palette.accent,
  };
  const result = {} as Record<ColorKey, THREE.MeshStandardMaterial>;
  for (const key of Object.keys(colors) as ColorKey[]) {
    const color = colors[key];
    result[key] = new THREE.MeshStandardMaterial({
      name: MATERIAL_NAMES[key],
      color,
      emissive: color,
      emissiveIntensity: EMISSIVE[key],
      roughness: key === 'primary' ? 0.52 : key === 'secondary' ? 0.4 : 0.28,
      metalness: key === 'secondary' ? 0.12 : 0.06,
      // 发片 / 薄片部件需要双面；其余材质双面也无副作用
      side: THREE.DoubleSide,
    });
  }
  return result;
}

function buildParts(materials: Record<ColorKey, THREE.MeshStandardMaterial>): THREE.Group[] {
  const nodes: THREE.Group[] = [];

  // ---------------- 躯干（枢轴：髋 0.94）----------------
  const torso = new PartBuilder();
  // 流线躯干（主色）：骨盆 → 收腰 → 宽肩胸 → 颈根 → 颈顶
  torso.add(
    'primary',
    loftGeometry(
      [
        { y: -0.09, rx: 0.07, rz: 0.062, cz: -0.006 },
        { y: -0.062, rx: 0.126, rz: 0.096, cz: -0.008 },
        { y: -0.02, rx: 0.152, rz: 0.108, cz: -0.004 },
        { y: 0.03, rx: 0.142, rz: 0.098 },
        { y: 0.08, rx: 0.118, rz: 0.086, cz: 0.002 },
        { y: 0.13, rx: 0.106, rz: 0.08, cz: 0.004 },
        { y: 0.19, rx: 0.114, rz: 0.086, cz: 0.006 },
        { y: 0.26, rx: 0.136, rz: 0.098, cz: 0.01 },
        { y: 0.33, rx: 0.16, rz: 0.11, cz: 0.012 },
        { y: 0.4, rx: 0.178, rz: 0.118, cz: 0.01 },
        { y: 0.455, rx: 0.184, rz: 0.116, cz: 0.006 },
        { y: 0.505, rx: 0.16, rz: 0.104 },
        { y: 0.545, rx: 0.11, rz: 0.088, cz: -0.004 },
        { y: 0.575, rx: 0.074, rz: 0.072, cz: -0.006 },
        { y: 0.62, rx: 0.056, rz: 0.056, cz: -0.008 },
      ],
      22,
    ),
  );
  // 胸甲 V 形护胸（副色）：上胸 → 胸前 V 尖
  torso.add(
    'secondary',
    loftGeometry(
      [
        { y: 0.3, rx: 0.164, rz: 0.11, cz: 0.01 },
        { y: 0.36, rx: 0.176, rz: 0.118, cz: 0.012 },
        { y: 0.405, rx: 0.187, rz: 0.125, cz: 0.01 },
        { y: 0.455, rx: 0.193, rz: 0.124, cz: 0.006 },
        { y: 0.507, rx: 0.168, rz: 0.11 },
        { y: 0.548, rx: 0.117, rz: 0.094, cz: -0.004 },
        { y: 0.58, rx: 0.075, rz: 0.075, cz: -0.006 },
      ],
      22,
    ),
  );
  // 立领（副色，开放式薄壳）
  torso.add(
    'secondary',
    loftGeometry(
      [
        { y: 0.545, rx: 0.104, rz: 0.088, cz: -0.004 },
        { y: 0.582, rx: 0.094, rz: 0.082, cz: -0.004 },
        { y: 0.62, rx: 0.1, rz: 0.086, cz: -0.008 },
        { y: 0.66, rx: 0.12, rz: 0.1, cz: -0.016 },
      ],
      18,
      { capStart: false, capEnd: false },
    ),
  );
  // 腰带
  torso.add(
    'secondary',
    loftGeometry(
      [
        { y: 0.085, rx: 0.132, rz: 0.096, cz: 0.002 },
        { y: 0.105, rx: 0.146, rz: 0.104 },
        { y: 0.132, rx: 0.132, rz: 0.096, cz: 0.002 },
      ],
      20,
    ),
  );
  // 燕尾短袍下摆（副色，开放式薄壳）：腰间散开，前短后长
  torso.add(
    'secondary',
    loftGeometry(
      [
        { y: 0.125, rx: 0.124, rz: 0.092, cz: 0.002 },
        { y: 0.065, rx: 0.152, rz: 0.108, cz: -0.002 },
        { y: 0.0, rx: 0.18, rz: 0.122, cz: -0.006 },
        { y: -0.06, rx: 0.198, rz: 0.134, cz: -0.01 },
        { y: -0.1, rx: 0.208, rz: 0.142, cz: -0.014 },
      ],
      22,
      { capStart: true, capEnd: false },
    ),
  );
  // 左侧垂坠腰带
  torso.add(
    'secondary',
    bladeGeometry(
      [
        [-0.128, 0.115, -0.01],
        [-0.165, 0.02, -0.04],
        [-0.19, -0.09, -0.075],
        [-0.195, -0.2, -0.1],
        [-0.185, -0.3, -0.122],
      ],
      [0.03, 0.045, 0.042, 0.03, 0.007],
      0.007,
      [0, 0, 1],
    ),
  );
  // 正面晶饰：胸核 + 领口宝石 + 腰扣
  torso.add('front', gem(0.034, 0.072, 0.02, [0, 0.405, 0.135]));
  torso.add('front', gem(0.018, 0.026, 0.012, [0, 0.505, 0.112]));
  torso.add('front', gem(0.024, 0.03, 0.014, [0, 0.108, 0.106]));
  // 背后棱晶翼（左右各两片，后掠上扬）
  for (const side of [-1, 1]) {
    torso.add(
      'back',
      bladeGeometry(
        [
          [side * 0.045, 0.455, -0.112],
          [side * 0.075, 0.535, -0.175],
          [side * 0.095, 0.585, -0.245],
          [side * 0.105, 0.605, -0.315],
        ],
        [0.036, 0.034, 0.022, 0.004],
        0.01,
        [0, 0, 1],
      ),
    );
    torso.add(
      'back',
      bladeGeometry(
        [
          [side * 0.04, 0.36, -0.108],
          [side * 0.07, 0.42, -0.155],
          [side * 0.088, 0.455, -0.2],
        ],
        [0.03, 0.026, 0.004],
        0.009,
        [0, 0, 1],
      ),
    );
  }
  nodes.push(torso.build('prism_torso', materials));

  // ---------------- 头部（枢轴：颈顶 1.52）----------------
  const head = new PartBuilder();
  head.add(
    'primary',
    loftGeometry(
      [
        { y: 0.0, rx: 0.036, rz: 0.04, cz: -0.012 },
        { y: 0.03, rx: 0.068, rz: 0.074, cz: -0.008 },
        { y: 0.07, rx: 0.09, rz: 0.098, cz: -0.004 },
        { y: 0.115, rx: 0.1, rz: 0.11, cz: -0.002 },
        { y: 0.165, rx: 0.098, rz: 0.108, cz: -0.004 },
        { y: 0.212, rx: 0.082, rz: 0.092, cz: -0.008 },
        { y: 0.248, rx: 0.05, rz: 0.058, cz: -0.012 },
        { y: 0.27, rx: 0.016, rz: 0.02, cz: -0.014 },
      ],
      22,
    ),
  );
  // 双层弧面护目镜：外框（副色）+ 发光镜片（前侧强调色）
  head.add('secondary', ellipsoid([0.102, 0.046, 0.045], [0, 0.13, 0.088]));
  head.add('front', ellipsoid([0.098, 0.028, 0.042], [0, 0.133, 0.094]));
  // 额心宝石
  head.add('front', gem(0.014, 0.024, 0.01, [0, 0.202, 0.094]));
  // 后掠耳翼
  for (const side of [-1, 1]) {
    head.add(
      'secondary',
      bladeGeometry(
        [
          [side * 0.092, 0.11, -0.02],
          [side * 0.105, 0.132, -0.065],
          [side * 0.112, 0.155, -0.115],
          [side * 0.112, 0.185, -0.155],
        ],
        [0.026, 0.026, 0.016, 0.004],
        0.008,
      ),
    );
  }
  // 风卷式层叠头冠羽
  head.add(
    'secondary',
    bladeGeometry(
      [
        [0, 0.25, 0.022],
        [0, 0.292, -0.018],
        [0, 0.32, -0.082],
        [0, 0.32, -0.152],
        [0, 0.29, -0.215],
        [0, 0.235, -0.258],
        [0, 0.185, -0.272],
      ],
      [0.026, 0.038, 0.046, 0.04, 0.03, 0.016, 0.005],
      0.012,
      [0, 0, 1],
    ),
  );
  for (const side of [-1, 1]) {
    head.add(
      'secondary',
      bladeGeometry(
        [
          [side * 0.04, 0.242, 0.005],
          [side * 0.055, 0.272, -0.045],
          [side * 0.066, 0.286, -0.105],
          [side * 0.072, 0.265, -0.165],
        ],
        [0.02, 0.024, 0.018, 0.004],
        0.008,
        [0, 0, 1],
      ),
    );
  }
  nodes.push(head.build('prism_head', materials));

  // ---------------- 上臂 / 前臂 ----------------
  for (const [suffix, pivotX] of [
    ['l', -0.195],
    ['r', 0.195],
  ] as const) {
    const o = pivotX > 0 ? 1 : -1;
    const arm = new PartBuilder();
    arm.add(
      'primary',
      loftGeometry(
        [
          { y: 0.048, rx: 0.018, rz: 0.022, cx: o * 0.006 },
          { y: 0.032, rx: 0.048, rz: 0.054, cx: o * 0.006 },
          { y: 0.008, rx: 0.064, rz: 0.07, cx: o * 0.006 },
          { y: -0.045, rx: 0.064, rz: 0.068, cx: o * 0.006 },
          { y: -0.11, rx: 0.056, rz: 0.06, cx: o * 0.005 },
          { y: -0.18, rx: 0.048, rz: 0.05, cx: o * 0.004 },
          { y: -0.245, rx: 0.043, rz: 0.044, cx: o * 0.003 },
          { y: -0.28, rx: 0.04, rz: 0.04, cx: o * 0.002 },
        ],
        16,
      ),
    );
    // 肩后掠纸翼肩饰
    arm.add(
      'secondary',
      bladeGeometry(
        [
          [o * 0.018, 0.034, 0],
          [o * 0.05, 0.072, -0.036],
          [o * 0.08, 0.094, -0.092],
          [o * 0.098, 0.09, -0.155],
          [o * 0.104, 0.062, -0.21],
        ],
        [0.056, 0.06, 0.052, 0.036, 0.006],
        0.01,
        [0, 0, 1],
      ),
    );
    nodes.push(arm.build(`prism_arm_${suffix}`, materials));

    const forearm = new PartBuilder();
    forearm.add(
      'secondary',
      loftGeometry(
        [
          { y: 0.042, rx: 0.014, rz: 0.016, cx: o * 0.002 },
          { y: 0.026, rx: 0.042, rz: 0.046, cx: o * 0.002 },
          { y: 0.0, rx: 0.052, rz: 0.056, cx: o * 0.003 },
          { y: -0.065, rx: 0.056, rz: 0.06, cx: o * 0.004, cz: -0.002 },
          { y: -0.14, rx: 0.048, rz: 0.05, cx: o * 0.003 },
          { y: -0.215, rx: 0.038, rz: 0.04, cx: o * 0.002 },
          { y: -0.265, rx: 0.034, rz: 0.036, cx: o * 0.002 },
        ],
        16,
      ),
    );
    forearm.add(
      'primary',
      loftGeometry(
        [
          { y: -0.25, rx: 0.037, rz: 0.039, cx: o * 0.002 },
          { y: -0.272, rx: 0.042, rz: 0.043, cx: o * 0.002 },
          { y: -0.29, rx: 0.033, rz: 0.035, cx: o * 0.002 },
        ],
        14,
      ),
    );
    forearm.add(
      'primary',
      loftGeometry(
        [
          { y: -0.282, rx: 0.03, rz: 0.032, cx: o * 0.002 },
          { y: -0.312, rx: 0.032, rz: 0.04, cx: o * 0.002, cz: 0.006 },
          { y: -0.352, rx: 0.03, rz: 0.04, cx: o * 0.002, cz: 0.01 },
          { y: -0.386, rx: 0.022, rz: 0.03, cx: o * 0.002, cz: 0.012 },
          { y: -0.404, rx: 0.008, rz: 0.012, cx: o * 0.002, cz: 0.01 },
        ],
        14,
      ),
    );
    forearm.add('primary', ellipsoid([0.012, 0.032, 0.022], [o * -0.016, -0.316, 0.03]));
    forearm.add(
      'primary',
      bladeGeometry(
        [
          [o * 0.05, -0.07, -0.012],
          [o * 0.068, -0.045, -0.06],
          [o * 0.074, -0.01, -0.105],
        ],
        [0.02, 0.016, 0.004],
        0.006,
        [0, 0, 1],
      ),
    );
    nodes.push(forearm.build(`prism_forearm_${suffix}`, materials));
  }

  // ---------------- 大腿 / 小腿 / 战靴 ----------------
  for (const [suffix, pivotX] of [
    ['l', -0.095],
    ['r', 0.095],
  ] as const) {
    const o = pivotX > 0 ? 1 : -1;
    const leg = new PartBuilder();
    leg.add(
      'primary',
      loftGeometry(
        [
          { y: 0.05, rx: 0.028, rz: 0.04, cx: o * 0.002, cz: -0.002 },
          { y: 0.03, rx: 0.064, rz: 0.08, cx: o * 0.002, cz: -0.002 },
          { y: 0.0, rx: 0.08, rz: 0.094, cx: o * 0.003, cz: -0.002 },
          { y: -0.08, rx: 0.076, rz: 0.088, cx: o * 0.004 },
          { y: -0.17, rx: 0.066, rz: 0.074, cx: o * 0.004, cz: 0.002 },
          { y: -0.27, rx: 0.054, rz: 0.06, cx: o * 0.003, cz: 0.002 },
          { y: -0.36, rx: 0.046, rz: 0.05, cx: o * 0.002 },
          { y: -0.42, rx: 0.042, rz: 0.046, cx: o * 0.002 },
        ],
        16,
      ),
    );
    leg.add(
      'secondary',
      bladeGeometry(
        [
          [o * 0.076, -0.02, -0.006],
          [o * 0.09, -0.12, -0.01],
          [o * 0.08, -0.24, -0.02],
          [o * 0.062, -0.33, -0.022],
        ],
        [0.012, 0.02, 0.024, 0.008],
        0.016,
        [0, 0, 1],
      ),
    );
    nodes.push(leg.build(`prism_leg_${suffix}`, materials));

    const shin = new PartBuilder();
    shin.add(
      'primary',
      loftGeometry(
        [
          { y: 0.045, rx: 0.012, rz: 0.015, cx: o * 0.002, cz: 0.002 },
          { y: 0.028, rx: 0.036, rz: 0.042, cx: o * 0.002, cz: 0.002 },
          { y: 0.0, rx: 0.045, rz: 0.05, cx: o * 0.002 },
          { y: -0.065, rx: 0.048, rz: 0.06, cx: o * 0.002, cz: -0.012 },
          { y: -0.135, rx: 0.047, rz: 0.064, cx: o * 0.002, cz: -0.014 },
          { y: -0.215, rx: 0.04, rz: 0.05, cx: o * 0.002, cz: -0.008 },
          { y: -0.3, rx: 0.032, rz: 0.038, cx: o * 0.002, cz: -0.002 },
          { y: -0.36, rx: 0.032, rz: 0.036, cx: o * 0.002 },
          { y: -0.392, rx: 0.034, rz: 0.038, cx: o * 0.002 },
        ],
        16,
      ),
    );
    shin.add('secondary', ellipsoid([0.032, 0.042, 0.018], [o * 0.002, 0.002, 0.036]));
    shin.add('front', gem(0.01, 0.018, 0.007, [o * 0.002, 0.004, 0.052]));
    shin.add(
      'secondary',
      loftGeometry(
        [
          { y: -0.35, rx: 0.033, rz: 0.037, cx: o * 0.002 },
          { y: -0.374, rx: 0.036, rz: 0.04, cx: o * 0.002 },
          { y: -0.392, rx: 0.03, rz: 0.033, cx: o * 0.002 },
        ],
        14,
      ),
    );
    nodes.push(shin.build(`prism_shin_${suffix}`, materials));

    // 战靴（踝部枢轴）：踝口 → 脚背 → 前掌，鞋底平贴 y = 0（本地 y = -0.135）
    const foot = new PartBuilder();
    foot.add(
      'primary',
      loftGeometry(
        [
          { y: 0.03, rx: 0.03, rz: 0.034, cx: o * 0.002 },
          { y: 0.0, rx: 0.038, rz: 0.046, cx: o * 0.002, cz: 0.006 },
          { y: -0.045, rx: 0.042, rz: 0.068, cx: o * 0.002, cz: 0.024 },
          { y: -0.085, rx: 0.045, rz: 0.1, cx: o * 0.002, cz: 0.052 },
          { y: -0.118, rx: 0.044, rz: 0.118, cx: o * 0.002, cz: 0.066 },
          { y: -0.132, rx: 0.036, rz: 0.108, cx: o * 0.002, cz: 0.064 },
        ],
        16,
      ),
    );
    foot.add(
      'secondary',
      loftGeometry(
        [
          { y: -0.112, rx: 0.047, rz: 0.122, cx: o * 0.002, cz: 0.066 },
          { y: -0.128, rx: 0.047, rz: 0.12, cx: o * 0.002, cz: 0.066 },
          { y: -0.135, rx: 0.04, rz: 0.112, cx: o * 0.002, cz: 0.064 },
        ],
        16,
      ),
    );
    nodes.push(foot.build(`prism_foot_${suffix}`, materials));
  }

  return nodes;
}

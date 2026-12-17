import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { AppearanceDefinition, AppearancePalette, AppearanceSilhouette } from '../gameplay/appearanceCatalog';

type Vec3 = readonly [number, number, number];

interface Part {
  readonly geometry: THREE.BufferGeometry;
  readonly color: string;
  readonly position?: Vec3;
  readonly rotation?: Vec3;
  readonly scale?: Vec3;
}

/**
 * 程序化角色（P7）：三个外观的占位 / 兜底模型。
 * 几何由基础体拼装（盒 / 锥 / 球 / 柱），高度与碰撞胶囊一致（standHeight），原点在脚底、面朝 +Z 或 -Z 对称；
 * 只负责视觉——碰撞始终是代码里的胶囊（见 FILE_STRUCTURE 硬规则 7）。
 * 当 `public/assets/models/<id>.glb` 加载失败时由 AssetLoader 回退到这里。
 */
export function buildProceduralCharacter(
  appearance: AppearanceDefinition,
  standHeight: number,
): THREE.Group {
  const root = new THREE.Group();
  root.name = `procedural-${appearance.id}`;
  const box = new THREE.BoxGeometry(1, 1, 1);
  const parts = buildParts(box, appearance, standHeight);
  const merged = mergeByColor(parts, box);
  merged.name = `procedural-${appearance.id}-mesh`;
  root.add(merged);
  box.dispose();
  return root;
}

function buildParts(
  _box: THREE.BoxGeometry,
  appearance: AppearanceDefinition,
  h: number,
): Part[] {
  const p = appearance.palette;
  switch (appearance.id) {
    case 'prism':
      return prismParts(p, h);
    case 'anchor':
      return anchorParts(p, h);
    case 'wisp':
      return wispParts(p, h);
    default: {
      const _exhaustive: never = appearance.id;
      void _exhaustive;
      return prismParts(p, h);
    }
  }
}

/** 棱镜：折面水晶 —— 菱形锥体上身 + 折面头冠 + 渐变光核（六棱柱 / 八面体） */
function prismParts(p: AppearancePalette, h: number): Part[] {
  const prism = new THREE.CylinderGeometry(0.16, 0.34, h * 0.5, 6, 1);
  const core = new THREE.OctahedronGeometry(0.22, 0);
  const crown = new THREE.ConeGeometry(0.22, h * 0.26, 6, 1);
  return [
    { geometry: prism, color: p.secondary, position: [0, h * 0.25, 0], rotation: [0, Math.PI / 6, 0] },
    { geometry: core, color: p.primary, position: [0, h * 0.62, 0], scale: [1, 1.45, 1] },
    { geometry: crown, color: p.primary, position: [0, h * 0.86, 0], rotation: [0, Math.PI / 6, 0] },
    { geometry: core, color: p.accent, position: [0, h * 0.34, 0.26], scale: [0.42, 0.42, 0.42] },
  ];
}

/** 重锚：沉稳矿石机甲 —— 宽腿 / 厚装甲 / 十字锚柄肩甲 + 橙色熔核 */
function anchorParts(p: AppearancePalette, h: number): Part[] {
  const leg = new THREE.BoxGeometry(0.22, h * 0.36, 0.26);
  const torso = new THREE.BoxGeometry(0.62, h * 0.34, 0.44);
  const head = new THREE.BoxGeometry(0.3, h * 0.16, 0.3);
  const pauldron = new THREE.BoxGeometry(0.26, h * 0.16, 0.34);
  const anchorRing = new THREE.TorusGeometry(0.19, 0.045, 6, 12);
  const core = new THREE.BoxGeometry(0.16, 0.16, 0.08);
  return [
    { geometry: leg, color: p.secondary, position: [-0.16, h * 0.18, 0] },
    { geometry: leg, color: p.secondary, position: [0.16, h * 0.18, 0] },
    { geometry: torso, color: p.primary, position: [0, h * 0.56, 0] },
    { geometry: pauldron, color: p.secondary, position: [-0.44, h * 0.68, 0] },
    { geometry: pauldron, color: p.secondary, position: [0.44, h * 0.68, 0] },
    { geometry: head, color: p.primary, position: [0, h * 0.82, 0] },
    { geometry: anchorRing, color: p.accent, position: [0, h * 0.9, 0], rotation: [0, 0, 0], scale: [1, 1.3, 1] },
    { geometry: core, color: p.accent, position: [0, h * 0.58, 0.24] },
  ];
}

/** 幽狐：半透明狐灵 —— 尖耳 + 收腰狐体 + 三条尾焰（实心片） */
function wispParts(p: AppearancePalette, h: number): Part[] {
  const body = new THREE.ConeGeometry(0.3, h * 0.5, 6, 1);
  const head = new THREE.OctahedronGeometry(0.2, 0);
  const ear = new THREE.ConeGeometry(0.07, h * 0.16, 4, 1);
  const tail = new THREE.ConeGeometry(0.09, h * 0.42, 4, 1);
  return [
    { geometry: body, color: p.primary, position: [0, h * 0.3, 0], rotation: [Math.PI / 2, 0, 0], scale: [1, 1, 0.55] },
    { geometry: head, color: p.secondary, position: [0, h * 0.66, 0.02], scale: [1.1, 1.25, 1] },
    { geometry: ear, color: p.primary, position: [-0.11, h * 0.84, 0] },
    { geometry: ear, color: p.primary, position: [0.11, h * 0.84, 0] },
    { geometry: tail, color: p.trail, position: [0, h * 0.42, -0.34], rotation: [-1.05, 0, 0] },
    { geometry: tail, color: p.trail, position: [-0.17, h * 0.37, -0.28], rotation: [-1.05, 0, 0.35] },
    { geometry: tail, color: p.trail, position: [0.17, h * 0.37, -0.28], rotation: [-1.05, 0, -0.35] },
    { geometry: head, color: p.accent, position: [0, h * 0.68, 0.18], scale: [0.22, 0.22, 0.22] },
  ];
}

/** 把同色部件合成一个几何，返回单个 Group 内的多个网格（减少 draw call） */
function mergeByColor(parts: readonly Part[], _box: THREE.BoxGeometry): THREE.Group {
  const group = new THREE.Group();
  const byColor = new Map<string, THREE.BufferGeometry[]>();
  for (const part of parts) {
    const g = part.geometry.clone();
    const position = part.position ?? [0, 0, 0];
    const rotation = part.rotation ?? [0, 0, 0];
    const scale = part.scale ?? [1, 1, 1];
    g.applyMatrix4(
      new THREE.Matrix4().compose(
        new THREE.Vector3(...position),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
        new THREE.Vector3(...scale),
      ),
    );
    // 去掉多余属性统一成 position/normal；有索引的几何体合并前先展开，避免 mergeGeometries 拒绝混合输入
    stripAttributes(g);
    const normalized = g.index !== null ? g.toNonIndexed() : g;
    if (normalized !== g) g.dispose();
    // 确保有法线
    if (normalized.getAttribute('normal') === undefined) normalized.computeVertexNormals();
    const list = byColor.get(part.color) ?? [];
    list.push(normalized);
    byColor.set(part.color, list);
  }
  for (const [color, geometries] of byColor) {
    const merged = mergeGeometries(geometries, false);
    if (merged === null) continue;
    const transparent = isWispTrailColor(color);
    const material = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: transparent ? 0.7 : 0.35,
      roughness: 0.45,
      metalness: 0.15,
      transparent,
      opacity: transparent ? 0.72 : 1,
    });
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = `part-${color}`;
    group.add(mesh);
    for (const g of geometries) g.dispose();
  }
  return group;
}

/** 尾焰色（亮紫 / 粉）用半透明；粗略按色值判断即可（只影响观感） */
function isWispTrailColor(color: string): boolean {
  return color.toLowerCase() === '#d0a8ff';
}

function stripAttributes(geometry: THREE.BufferGeometry): void {
  for (const name of Object.keys(geometry.attributes)) {
    if (name !== 'position' && name !== 'normal') geometry.deleteAttribute(name);
  }
  if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
}

/** 三个外观的轮廓类别（供外观选择卡与测试用） */
export type Silhouette = AppearanceSilhouette;

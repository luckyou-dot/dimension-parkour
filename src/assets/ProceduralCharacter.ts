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
 * 程序化角色（P7）：棱镜 Prism 的占位 / 兜底模型（2026-12-18 起只保留棱镜，重锚 / 幽狐已删除）。
 * 几何由基础体拼装（锥 / 八面体），高度与碰撞胶囊一致（standHeight），原点在脚底；
 * 只负责视觉——碰撞始终是代码里的胶囊（见 FILE_STRUCTURE 硬规则 7）。
 * 当 `public/assets/models/prism.glb` 加载失败时由 AssetLoader 回退到这里。
 */
export function buildProceduralCharacter(
  appearance: AppearanceDefinition,
  standHeight: number,
): THREE.Group {
  const root = new THREE.Group();
  root.name = `procedural-${appearance.id}`;
  const parts = prismParts(appearance.palette, standHeight);
  const merged = mergeByColor(parts);
  merged.name = `procedural-${appearance.id}-mesh`;
  root.add(merged);
  return root;
}

/** 棱镜：折面水晶 —— 菱形锥体上身 + 折面头冠 + 肩部折棱 + 渐变光核（六棱柱 / 八面体） */
function prismParts(p: AppearancePalette, h: number): Part[] {
  const prism = new THREE.CylinderGeometry(0.16, 0.34, h * 0.5, 6, 1);
  const core = new THREE.OctahedronGeometry(0.22, 0);
  const crown = new THREE.ConeGeometry(0.22, h * 0.26, 6, 1);
  return [
    { geometry: prism, color: p.secondary, position: [0, h * 0.25, 0], rotation: [0, Math.PI / 6, 0] },
    { geometry: core, color: p.primary, position: [0, h * 0.62, 0], scale: [1, 1.45, 1] },
    { geometry: core, color: p.primary, position: [-0.34, h * 0.68, 0], scale: [0.5, 0.6, 0.5] },
    { geometry: core, color: p.primary, position: [0.34, h * 0.68, 0], scale: [0.5, 0.6, 0.5] },
    { geometry: crown, color: p.primary, position: [0, h * 0.86, 0], rotation: [0, Math.PI / 6, 0] },
    { geometry: core, color: p.accent, position: [0, h * 0.34, 0.26], scale: [0.42, 0.42, 0.42] },
  ];
}

/** 把同色部件合成一个几何，返回单个 Group 内的多个网格（减少 draw call） */
function mergeByColor(parts: readonly Part[]): THREE.Group {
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
    stripAttributes(g);
    const normalized = g.index !== null ? g.toNonIndexed() : g;
    if (normalized !== g) g.dispose();
    if (normalized.getAttribute('normal') === undefined) normalized.computeVertexNormals();
    const list = byColor.get(part.color) ?? [];
    list.push(normalized);
    byColor.set(part.color, list);
  }
  for (const [color, geometries] of byColor) {
    const merged = mergeGeometries(geometries, false);
    if (merged === null) continue;
    const material = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.35,
      roughness: 0.45,
      metalness: 0.15,
    });
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = `part-${color}`;
    group.add(mesh);
    for (const g of geometries) g.dispose();
  }
  return group;
}

function stripAttributes(geometry: THREE.BufferGeometry): void {
  for (const name of Object.keys(geometry.attributes)) {
    if (name !== 'position' && name !== 'normal') geometry.deleteAttribute(name);
  }
  if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
}

/** 轮廓类别（供外观选择卡与测试用） */
export type Silhouette = AppearanceSilhouette;

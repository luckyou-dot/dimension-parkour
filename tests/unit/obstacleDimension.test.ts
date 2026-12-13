import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CHUNK_MANIFEST } from '../../src/gameplay/chunks/data';
import type {
  ChunkDefinition,
  ObstacleKind,
  RawChunk,
} from '../../src/gameplay/chunks/ChunkTypes';
import { validateChunk } from '../../src/gameplay/chunks/ChunkValidator';
import { ObstacleVisualFactory, type ObstacleDimension } from '../../src/render/ObstacleVisual';
import {
  OBSTACLE_PALETTE_2D,
  OBSTACLE_PALETTE_3D,
  obstaclePaletteFor,
} from '../../src/render/themes/obstaclePalette';

const KINDS: readonly ObstacleKind[] = ['low_bar', 'pillar', 'iron_frame', 'guardrail', 'gap'];
/** 实体障碍（3D 维度下用体积感材质）；断崖是贴地的洞 + 警示边，两个维度都用不受光材质 */
const SOLID_KINDS: readonly ObstacleKind[] = ['low_bar', 'pillar', 'iron_frame', 'guardrail'];

/** low_bar / gap 横跨整条赛道，其余取中道（不触发 2D 侧道代理） */
function inputFor(
  kind: ObstacleKind,
  dimension: ObstacleDimension,
): { kind: ObstacleKind; lane: number | null; depth: number; dimension: ObstacleDimension } {
  return {
    kind,
    lane: kind === 'low_bar' || kind === 'gap' ? null : 1,
    depth: 1,
    dimension,
  };
}

/** instanceof 会把 Mesh 收窄成 Mesh<any, any, any>，用类型守卫保留默认泛型 */
function isMesh(node: THREE.Object3D): node is THREE.Mesh {
  return node instanceof THREE.Mesh;
}

function meshesOf(root: THREE.Object3D): THREE.Mesh[] {
  const result: THREE.Mesh[] = [];
  root.traverse((node) => {
    if (isMesh(node)) result.push(node);
  });
  return result;
}

/** 带白色描边子节点（LineSegments）的网格数量 */
function outlinedCount(root: THREE.Object3D): number {
  return meshesOf(root).filter((mesh) =>
    mesh.children.some((child) => child instanceof THREE.LineSegments),
  ).length;
}

/** 带白色描边的**真实盒体**数量（2D 可读性代理是平面，不计入） */
function outlinedBoxCount(root: THREE.Object3D): number {
  return meshesOf(root).filter(
    (mesh) =>
      mesh.geometry instanceof THREE.BoxGeometry &&
      mesh.children.some((child) => child instanceof THREE.LineSegments),
  ).length;
}

/** 自身与到 root 为止的祖先都可见的网格 */
function visibleMeshes(root: THREE.Object3D): THREE.Mesh[] {
  return meshesOf(root).filter((mesh) => {
    let node: THREE.Object3D | null = mesh;
    while (node !== null && node !== root) {
      if (!node.visible) return false;
      node = node.parent;
    }
    return true;
  });
}

function usesStandardMaterial(root: THREE.Object3D): boolean {
  return meshesOf(root).some((mesh) => mesh.material instanceof THREE.MeshStandardMaterial);
}

/** 障碍实体（第一个盒体）的主色 */
function primaryColor(root: THREE.Object3D): number {
  for (const mesh of meshesOf(root)) {
    const material = mesh.material;
    if (
      material instanceof THREE.MeshBasicMaterial ||
      material instanceof THREE.MeshStandardMaterial
    ) {
      return material.color.getHex();
    }
  }
  throw new Error('障碍没有任何带颜色的材质');
}

function validated(raws: readonly RawChunk[]): ChunkDefinition[] {
  return raws.map((raw) => {
    const result = validateChunk(raw);
    if (!result.ok) throw new Error(result.errors.join('；'));
    return result.chunk;
  });
}

describe('障碍维度双风格', () => {
  const factory = new ObstacleVisualFactory([]);

  it('两套调色板逐键不同', () => {
    const keys = Object.keys(OBSTACLE_PALETTE_3D) as Array<keyof typeof OBSTACLE_PALETTE_3D>;
    expect(keys).toHaveLength(5);
    for (const key of keys) {
      expect(obstaclePaletteFor('2d')[key]).toBe(OBSTACLE_PALETTE_2D[key]);
      expect(obstaclePaletteFor('3d')[key]).toBe(OBSTACLE_PALETTE_3D[key]);
      expect(OBSTACLE_PALETTE_2D[key]).not.toBe(OBSTACLE_PALETTE_3D[key]);
    }
  });

  it('2D 维度：全部是不受光的扁平材质，盒体带白色描边', () => {
    for (const kind of KINDS) {
      const root = factory.create(inputFor(kind, '2d')).root;
      expect(meshesOf(root).length).toBeGreaterThan(0);
      expect(usesStandardMaterial(root)).toBe(false);
      expect(outlinedCount(root)).toBeGreaterThan(0);
    }
    for (const kind of SOLID_KINDS) {
      expect(outlinedBoxCount(factory.create(inputFor(kind, '2d')).root)).toBeGreaterThan(0);
    }
  });

  it('3D 维度：实体障碍用体积感材质，盒体没有描边', () => {
    for (const kind of KINDS) {
      const root = factory.create(inputFor(kind, '3d')).root;
      expect(meshesOf(root).length).toBeGreaterThan(0);
      expect(outlinedBoxCount(root)).toBe(0);
    }
    for (const kind of SOLID_KINDS) {
      expect(usesStandardMaterial(factory.create(inputFor(kind, '3d')).root)).toBe(true);
    }
  });

  it('轻障碍在 2D 下不依赖车道：中道也用可读性代理，真实几何只在 3D 显示', () => {
    const LIGHT_KINDS: readonly ObstacleKind[] = ['iron_frame', 'guardrail'];
    for (const kind of LIGHT_KINDS) {
      for (const dimension of ['3d', '2d'] as const) {
        const visual = factory.create({ ...inputFor(kind, dimension), lane: 1 });
        // 2D：只剩平面代理（≥ MIN_PROXY_DEPTH 的侧视轮廓），真实盒体全部隐藏
        visual.setView2d(true);
        const in2d = visibleMeshes(visual.root);
        expect(in2d.length).toBeGreaterThan(0);
        expect(in2d.every((mesh) => mesh.geometry instanceof THREE.PlaneGeometry)).toBe(true);
        // 3D：只剩真实盒体，代理全部隐藏
        visual.setView2d(false);
        const in3d = visibleMeshes(visual.root);
        expect(in3d.length).toBeGreaterThan(0);
        expect(in3d.every((mesh) => mesh.geometry instanceof THREE.BoxGeometry)).toBe(true);
      }
    }
  });

  it('同一种障碍在两个维度用各自的调色板', () => {
    expect(primaryColor(factory.create(inputFor('pillar', '3d')).root)).toBe(
      OBSTACLE_PALETTE_3D.pillar,
    );
    expect(primaryColor(factory.create(inputFor('pillar', '2d')).root)).toBe(
      OBSTACLE_PALETTE_2D.pillar,
    );
    expect(primaryColor(factory.create(inputFor('low_bar', '3d')).root)).toBe(
      OBSTACLE_PALETTE_3D.lowBar,
    );
    expect(primaryColor(factory.create(inputFor('low_bar', '2d')).root)).toBe(
      OBSTACLE_PALETTE_2D.lowBar,
    );
  });

  it('2D 池全部直线，3D 池含缓弯与车道选择式障碍', () => {
    const pool2d = validated(CHUNK_MANIFEST['2d']);
    const pool3d = validated(CHUNK_MANIFEST['3d']);
    expect(pool2d.length).toBeGreaterThan(0);
    expect(pool2d.every((chunk) => chunk.dimension === '2d' && chunk.curve === null)).toBe(true);
    expect(pool3d.every((chunk) => chunk.dimension === '3d')).toBe(true);
    expect(pool3d.some((chunk) => chunk.curve !== null)).toBe(true);
    // 3D 有靠变道避开的侧道障碍；2D 把三条车道投影到中道，不依赖变道
    expect(
      pool3d.some((chunk) => chunk.obstacles.some((obstacle) => obstacle.lane !== null)),
    ).toBe(true);
  });
});

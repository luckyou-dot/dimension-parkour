import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { OBSTACLE_KINDS, type ChunkObstacleDef } from '../../../src/gameplay/chunks/ChunkTypes';
import { validateChunk } from '../../../src/gameplay/chunks/ChunkValidator';
import { CHUNK_MANIFEST } from '../../../src/gameplay/chunks/data';
import { CrumbleObstacle } from '../../../src/gameplay/chunks/obstacles/Crumble';
import { createObstacleRuntime } from '../../../src/gameplay/chunks/obstacles/ObstacleRegistry';
import type { ObstacleRuntime } from '../../../src/gameplay/chunks/obstacles/ObstacleTypes';
import { ObstacleViewFactory, type ObstacleDimension } from '../../../src/render/ObstacleView';
import { THEMES } from '../../../src/render/themes';
import { OBSTACLE_THEME_STYLES, obstaclePaletteFor } from '../../../src/render/themes/obstaclePalette';
import type { ThemeId } from '../../../src/render/themes/types';

/** 三个主题（霓虹折纸 / 纸雕白昼 / 水墨宣纸） */
const THEME_IDS: readonly ThemeId[] = THEMES.map((theme) => theme.id);

/** 每类障碍取一个代表定义（z 固定，lane 取中道或全宽） */
const SAMPLES: Record<string, ChunkObstacleDef> = {
  low_bar: { type: 'low_bar', lane: null, z: 10 },
  pillar: { type: 'pillar', lane: 1, z: 10, variant: 'tall' },
  iron_frame: { type: 'iron_frame', lane: 1, z: 10 },
  guardrail: { type: 'guardrail', lane: 1, z: 10 },
  gap: { type: 'gap', lane: null, z: 10 },
  spike: { type: 'spike', lane: 1, z: 10 },
  laser_gate: { type: 'laser_gate', lane: 1, z: 10, period: 2.4 },
  saw: { type: 'saw', lane: 1, z: 10 },
  crumble: { type: 'crumble', lane: null, z: 10 },
  phase_wall: { type: 'phase_wall', lane: 1, z: 10, variant: 'upper', phase: '3d' },
  jump_pad: { type: 'jump_pad', lane: 1, z: 10 },
  moving_block: { type: 'moving_block', lane: 1, z: 10, variant: 'high' },
};

function isMesh(node: THREE.Object3D): node is THREE.Mesh {
  return node instanceof THREE.Mesh;
}

/** 自身与到 root 为止的祖先都可见的网格 */
function visibleMeshes(root: THREE.Object3D): THREE.Mesh[] {
  const result: THREE.Mesh[] = [];
  root.traverse((node) => {
    if (!isMesh(node)) return;
    let current: THREE.Object3D | null = node;
    while (current !== null && current !== root) {
      if (!current.visible) return;
      current = current.parent;
    }
    result.push(node);
  });
  return result;
}

function partsOf(meshes: readonly THREE.Mesh[]): string[] {
  return meshes.map((mesh) => String(mesh.userData.part));
}

function runtimeOf(kind: string): ObstacleRuntime {
  const def = SAMPLES[kind];
  if (def === undefined) throw new Error(`缺少 ${kind} 的样本`);
  return createObstacleRuntime(def, 1, def.z);
}

describe('障碍维度双风格', () => {
  const factory = new ObstacleViewFactory([]);

  it('每个主题的 2D / 3D 调色板逐键不同，三个主题之间也不同（主题变体）', () => {
    const keys = Object.keys(OBSTACLE_THEME_STYLES.neon['3d']) as Array<
      keyof (typeof OBSTACLE_THEME_STYLES)['neon']['3d']
    >;
    expect(keys).toHaveLength(11);
    expect(THEME_IDS).toEqual(['neon', 'paper', 'ink']);
    for (const theme of THEME_IDS) {
      for (const key of keys) {
        expect(obstaclePaletteFor('2d', theme)[key]).toBe(OBSTACLE_THEME_STYLES[theme]['2d'][key]);
        expect(obstaclePaletteFor('3d', theme)[key]).toBe(OBSTACLE_THEME_STYLES[theme]['3d'][key]);
        expect(OBSTACLE_THEME_STYLES[theme]['2d'][key]).not.toBe(
          OBSTACLE_THEME_STYLES[theme]['3d'][key],
        );
      }
    }
    // 致命色随主题换色相：三个主题的低梁 / 立柱 / 轻障碍色互不相同
    for (const key of ['lowBar', 'pillar', 'slow'] as const) {
      const colors = THEME_IDS.map((theme) => OBSTACLE_THEME_STYLES[theme]['3d'][key]);
      expect(new Set(colors).size, key).toBe(THEME_IDS.length);
    }
  });

  it('3D 视图只显示真实几何，2D 视图只显示切片内的代理（每个会碰撞的障碍在 2D 下都看得见）', () => {
    for (const kind of OBSTACLE_KINDS) {
      for (const theme of THEME_IDS) {
        for (const dimension of ['3d', '2d'] as const satisfies readonly ObstacleDimension[]) {
          const view = factory.create(runtimeOf(kind), dimension, theme);
          view.setView2d(false);
          const in3d = visibleMeshes(view.root);
          expect(in3d.length, `${kind} ${theme} 3D`).toBeGreaterThan(0);
          expect(
            partsOf(in3d).every((part) => part === 'real'),
            `${kind} ${theme} 3D`,
          ).toBe(true);

          view.setView2d(true);
          const in2d = visibleMeshes(view.root);
          // 相位墙只在自己的维度里显示：3d 相位墙在 2D 视图下没有可见物
          if (kind === 'phase_wall') {
            expect(in2d).toHaveLength(0);
            continue;
          }
          expect(in2d.length, `${kind} ${theme} 2D`).toBeGreaterThan(0);
          expect(
            partsOf(in2d).every((part) => part === 'proxy'),
            `${kind} ${theme} 2D`,
          ).toBe(true);
        }
      }
    }
  });

  it('2D 维度：真实几何是不受光的扁平材质，盒体带白色描边；3D 维度：体积感材质、无描边', () => {
    for (const kind of OBSTACLE_KINDS) {
      for (const theme of THEME_IDS) {
        const flat = factory.create(runtimeOf(kind), '2d', theme);
        const flatMeshes = visibleMeshes(flat.root);
        expect(flatMeshes.every((mesh) => mesh.material instanceof THREE.MeshBasicMaterial)).toBe(
          true,
        );
        const flatBoxes = flatMeshes.filter((mesh) => mesh.geometry instanceof THREE.BoxGeometry);
        expect(
          flatBoxes.every((mesh) =>
            mesh.children.some((child) => child instanceof THREE.LineSegments),
          ),
        ).toBe(true);

        const solid = factory.create(runtimeOf(kind), '3d', theme);
        const solidMeshes = visibleMeshes(solid.root);
        expect(
          solidMeshes.some((mesh) => mesh.material instanceof THREE.MeshStandardMaterial),
        ).toBe(true);
        expect(
          solidMeshes.some((mesh) =>
            mesh.children.some((child) => child instanceof THREE.LineSegments),
          ),
        ).toBe(false);
      }
    }
  });

  it('2D 代理一律带白色描边：深色填充在暗远景上也能读出来（2026-12-14 修复：摆锤锯 / 地刺曾无描边）', () => {
    for (const kind of OBSTACLE_KINDS) {
      for (const theme of THEME_IDS) {
        for (const dimension of ['3d', '2d'] as const) {
          const view = factory.create(runtimeOf(kind), dimension, theme);
          view.setView2d(true);
          const proxies = visibleMeshes(view.root);
          // 相位墙样本是 3d 相位：2D 视图下不显示
          if (kind === 'phase_wall') {
            expect(proxies).toHaveLength(0);
            continue;
          }
          expect(proxies.length, `${kind} ${theme} ${dimension}`).toBeGreaterThan(0);
          for (const mesh of proxies) {
            expect(
              mesh.children.some((child) => child instanceof THREE.LineSegments),
              `${kind} ${theme} ${dimension} 的 2D 代理缺白色描边`,
            ).toBe(true);
          }
        }
      }
    }
  });

  it('2D 段的障碍在 3D 视图里居中显示（不按车道、移动块不横移）：切过去之前看到的就是切过去之后的样子', () => {
    const pillar = createObstacleRuntime({ type: 'pillar', lane: 0, z: 10 }, 1, 10);
    const lateral = factory.create(pillar, '2d', 'neon');
    lateral.setView2d(false);
    expect(visibleMeshes(lateral.root)[0]?.position.x).toBe(2.5);

    const centered = factory.create(pillar, '2d', 'neon', true);
    centered.setView2d(false);
    expect(visibleMeshes(centered.root)[0]?.position.x).toBe(0);

    const block = createObstacleRuntime({ type: 'moving_block', lane: 1, z: 10, laneTo: 0 }, 1, 10);
    const blockView = factory.create(block, '2d', 'neon', true);
    blockView.setView2d(false);
    block.step(0, 1.2, { x: 0, z: 0, grounded: true, bottomY: 0 });
    blockView.update(1.2);
    const group = blockView.root.children.find((child) => child instanceof THREE.Group);
    expect((group as THREE.Group).position.x).toBe(0);
  });

  it('同一种障碍在每个主题的两个维度用各自的调色板', () => {
    const colorOf = (kind: string, dimension: ObstacleDimension, theme: ThemeId): number => {
      const view = factory.create(runtimeOf(kind), dimension, theme);
      const mesh = visibleMeshes(view.root)[0];
      const material = mesh?.material;
      if (
        material instanceof THREE.MeshBasicMaterial ||
        material instanceof THREE.MeshStandardMaterial
      ) {
        return material.color.getHex();
      }
      throw new Error('障碍没有任何带颜色的材质');
    };
    for (const theme of THEME_IDS) {
      expect(colorOf('pillar', '3d', theme)).toBe(OBSTACLE_THEME_STYLES[theme]['3d'].pillar);
      expect(colorOf('pillar', '2d', theme)).toBe(OBSTACLE_THEME_STYLES[theme]['2d'].pillar);
      expect(colorOf('low_bar', '3d', theme)).toBe(OBSTACLE_THEME_STYLES[theme]['3d'].lowBar);
      expect(colorOf('low_bar', '2d', theme)).toBe(OBSTACLE_THEME_STYLES[theme]['2d'].lowBar);
    }
  });

  it('动态障碍的外观跟随运行时状态：激光点亮 / 摆锤摆角 / 移动块横移 / 崩塌平台下坠', () => {
    const laser = runtimeOf('laser_gate');
    const laserView = factory.create(laser, '3d', 'neon');
    laser.step(0, 0.5, { x: 0, z: 0, grounded: true, bottomY: 0 });
    laserView.update(0.5);
    expect(visibleMeshes(laserView.root).length).toBe(3);
    laser.step(0, 1.3, { x: 0, z: 0, grounded: true, bottomY: 0 });
    laserView.update(1.3);
    expect(visibleMeshes(laserView.root).length).toBe(2);

    const saw = runtimeOf('saw');
    const sawView = factory.create(saw, '3d', 'neon');
    saw.step(0, 0.6, { x: 0, z: 0, grounded: true, bottomY: 0 });
    sawView.update(0.6);
    const arm = sawView.root.children.find((child) => child instanceof THREE.Group);
    expect(arm).toBeInstanceOf(THREE.Group);
    expect((arm as THREE.Group).rotation.x).toBeCloseTo(-Math.PI / 4, 9);

    const block = runtimeOf('moving_block');
    const blockView = factory.create(block, '3d', 'neon');
    block.step(0, 1.2, { x: 0, z: 0, grounded: true, bottomY: 0 });
    blockView.update(1.2);
    const group = blockView.root.children.find((child) => child instanceof THREE.Group);
    expect((group as THREE.Group).position.x).toBeCloseTo(2.5, 9);

    const crumble = runtimeOf('crumble');
    if (!(crumble instanceof CrumbleObstacle)) throw new Error('crumble 样本类型不对');
    const crumbleView = factory.create(crumble, '3d', 'neon');
    crumble.step(0.1, 0, { x: 0, z: 10, grounded: true, bottomY: 0 });
    crumbleView.update(0);
    const slab = visibleMeshes(crumbleView.root).find(
      (mesh) => mesh.geometry instanceof THREE.BoxGeometry && mesh.scale.y === 0.3,
    );
    expect(slab).toBeDefined();
    const restY = slab?.position.y ?? 0;
    crumble.step(0.7, 0, { x: 0, z: 30, grounded: true, bottomY: 0 });
    crumble.step(0.5, 0, { x: 0, z: 30, grounded: true, bottomY: 0 });
    crumbleView.update(0);
    expect(crumble.phase).toBe('fallen');
    expect(slab?.position.y ?? 0).toBeLessThan(restY - 1);
  });

  it('清单：2D 池全部直线，3D 池含缓弯；两个池覆盖全部类型，高柱只在 3D', () => {
    const validated = (mode: '3d' | '2d') =>
      CHUNK_MANIFEST[mode].map((raw) => {
        const result = validateChunk(raw);
        if (!result.ok) throw new Error(result.errors.join('；'));
        return result.chunk;
      });
    const pool3d = validated('3d');
    const pool2d = validated('2d');
    expect(pool2d.every((chunk) => chunk.dimension === '2d' && chunk.curve === null)).toBe(true);
    expect(pool3d.every((chunk) => chunk.dimension === '3d')).toBe(true);
    expect(pool3d.some((chunk) => chunk.curve !== null)).toBe(true);
    // 3D 有靠变道避开的侧道障碍；2D 把三条车道投影到中道，不依赖变道
    expect(pool3d.some((chunk) => chunk.obstacles.some((obstacle) => obstacle.lane !== null))).toBe(
      true,
    );

    const kinds = (chunks: typeof pool3d): Set<string> =>
      new Set(chunks.flatMap((chunk) => chunk.obstacles.map((obstacle) => obstacle.type)));
    const kinds3d = kinds(pool3d);
    const kinds2d = kinds(pool2d);
    for (const kind of OBSTACLE_KINDS) {
      expect(kinds3d.has(kind), `3d 池缺少 ${kind}`).toBe(true);
      if (kind !== 'pillar') expect(kinds2d.has(kind), `2d 池缺少 ${kind}`).toBe(true);
    }
    expect(
      pool3d.some((chunk) =>
        chunk.obstacles.some(
          (obstacle) => obstacle.type === 'pillar' && obstacle.variant === 'tall',
        ),
      ),
    ).toBe(true);
  });
});

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../../src/app/config';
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

/** 主题 id 列表（2026-12-17 起只有「纸雕白昼」） */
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
  high_platform: { type: 'high_platform', lane: 1, z: 10, depth: 16 },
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

  it('纸雕白昼（唯一主题）的 2D / 3D 调色板逐键不同、共 12 个角色', () => {
    const keys = Object.keys(OBSTACLE_THEME_STYLES.paper['3d']) as Array<
      keyof (typeof OBSTACLE_THEME_STYLES)['paper']['3d']
    >;
    expect(keys).toHaveLength(12);
    expect(THEME_IDS).toEqual(['paper']);
    for (const theme of THEME_IDS) {
      for (const key of keys) {
        expect(obstaclePaletteFor('2d', theme)[key]).toBe(OBSTACLE_THEME_STYLES[theme]['2d'][key]);
        expect(obstaclePaletteFor('3d', theme)[key]).toBe(OBSTACLE_THEME_STYLES[theme]['3d'][key]);
        expect(OBSTACLE_THEME_STYLES[theme]['2d'][key]).not.toBe(
          OBSTACLE_THEME_STYLES[theme]['3d'][key],
        );
      }
    }
    // 语义色：致命色（低梁 / 立柱）与轻障碍（黄 / 绿）明显不同色相
    expect(OBSTACLE_THEME_STYLES.paper['3d'].lowBar).not.toBe(OBSTACLE_THEME_STYLES.paper['3d'].slow);
    expect(OBSTACLE_THEME_STYLES.paper['2d'].pillar).not.toBe(OBSTACLE_THEME_STYLES.paper['2d'].slow);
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
    const lateral = factory.create(pillar, '2d', 'paper');
    lateral.setView2d(false);
    expect(visibleMeshes(lateral.root)[0]?.position.x).toBe(2.5);

    const centered = factory.create(pillar, '2d', 'paper', true);
    centered.setView2d(false);
    expect(visibleMeshes(centered.root)[0]?.position.x).toBe(0);

    const block = createObstacleRuntime({ type: 'moving_block', lane: 1, z: 10, laneTo: 0 }, 1, 10);
    const blockView = factory.create(block, '2d', 'paper', true);
    blockView.setView2d(false);
    block.step(0, 1.2, { x: 0, z: 0, grounded: true, bottomY: 0 });
    blockView.update(1.2);
    const group = blockView.root.children.find((child) => child instanceof THREE.Group);
    expect((group as THREE.Group).position.x).toBe(0);
  });

  it('2D 专属高可见配色 + 奶油白厚描边背板（2026-12-20 解决 2D 障碍与街景撞色 → 避开车道色）', () => {
    const p2 = OBSTACLE_THEME_STYLES.paper['2d'];
    // 致命：警示玫红（墨黑条带由 ObstacleView 叠加）；轻障碍：亮冷青；弹跳板翠绿；崩塌平台亮紫
    expect(p2.lowBar).toBe(0xff2e88);
    expect(p2.pillar).toBe(0xff2e88);
    expect(p2.entity).toBe(0xff2e88);
    expect(p2.wall).toBe(0xff2e88);
    expect(p2.gapEdge).toBe(0xff2e88);
    expect(p2.slow).toBe(0x17b6d9);
    expect(p2.pad).toBe(0x2ecf7a);
    expect(p2.platform).toBe(0x2f7bff);
    expect(p2.crumble).toBe(0x9a6be0);

    // 第二十一批：障碍语义色必须与车道色系（暖米 / 赭橙 / 砖红 / 藏青虚线 / 棕褐地板侧壁）拉开距离
    const lane = THEMES[0]?.palette;
    if (lane === undefined) throw new Error('缺少纸雕白昼主题调色板');
    const laneColors = [lane.floorSide, lane.curb, lane.band, lane.dash, lane.rail];
    const rgb = (hex: number): [number, number, number] => [
      (hex >> 16) & 0xff,
      (hex >> 8) & 0xff,
      hex & 0xff,
    ];
    const distance = (a: number, b: number): number => {
      const [ar, ag, ab] = rgb(a);
      const [br, bg, bb] = rgb(b);
      return Math.hypot(ar - br, ag - bg, ab - bb);
    };
    for (const dimension of ['3d', '2d'] as const) {
      const palette = OBSTACLE_THEME_STYLES.paper[dimension];
      for (const color of [
        palette.lowBar,
        palette.pillar,
        palette.entity,
        palette.wall,
        palette.slow,
        palette.beam,
        palette.pad,
        palette.platform,
        palette.crumble,
        palette.gapEdge,
      ]) {
        for (const laneColor of laneColors) {
          expect(
            distance(color, laneColor),
            `${dimension} 障碍色 #${color.toString(16)} 与车道色 #${laneColor.toString(16)} 过于接近`,
          ).toBeGreaterThan(85);
        }
      }
    }

    const HALO = 0xfff8ea;
    for (const kind of OBSTACLE_KINDS) {
      const def =
        kind === 'phase_wall'
          ? ({ type: 'phase_wall', lane: 1, z: 10, variant: 'upper', phase: '2d' } as const)
          : SAMPLES[kind];
      if (def === undefined) throw new Error(`缺少 ${kind} 的样本`);
      const runtime = createObstacleRuntime(def, 1, def.z);
      const view = factory.create(runtime, '2d', 'paper');
      view.setView2d(true);
      const proxies = visibleMeshes(view.root);
      expect(proxies.length, `${kind} 的 2D 代理`).toBeGreaterThan(0);
      const hasHalo = proxies.some(
        (mesh) =>
          mesh.material instanceof THREE.MeshBasicMaterial &&
          mesh.material.color.getHex() === HALO,
      );
      expect(hasHalo, `${kind} 的 2D 代理缺少奶油白厚描边背板`).toBe(true);
      // 3D 视图里这些背板 / 条纹 / 贴地警示带都不能出现（只显示真实几何）
      view.setView2d(false);
      const in3d = visibleMeshes(view.root);
      expect(
        in3d.every((mesh) => mesh.userData.part === 'real'),
        `${kind} 的 3D 视图混入了 2D 配件`,
      ).toBe(true);
    }
  });

  it('2D 断崖直接露出开口：没有覆盖顶部的横条方块（第三十三批）', () => {
    const view = factory.create(runtimeOf('gap'), '2d', 'paper');
    view.setView2d(true);
    const proxies = visibleMeshes(view.root);
    expect(proxies.length).toBeGreaterThan(0);
    for (const mesh of proxies) {
      const box = new THREE.Box3().setFromObject(mesh);
      // 只保留地面以下的黑色断面、奶油白描边与两侧竖边；不再有压在开口上的横条
      expect(box.max.y, `${String(mesh.userData.part)} 顶部高出地面`).toBeLessThanOrEqual(0.08);
    }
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
    const laserView = factory.create(laser, '3d', 'paper');
    laser.step(0, 0.5, { x: 0, z: 0, grounded: true, bottomY: 0 });
    laserView.update(0.5);
    expect(visibleMeshes(laserView.root).length).toBe(3);
    laser.step(0, 1.3, { x: 0, z: 0, grounded: true, bottomY: 0 });
    laserView.update(1.3);
    expect(visibleMeshes(laserView.root).length).toBe(2);

    const saw = runtimeOf('saw');
    const sawView = factory.create(saw, '3d', 'paper');
    saw.step(0, 0.6, { x: 0, z: 0, grounded: true, bottomY: 0 });
    sawView.update(0.6);
    const arm = sawView.root.children.find((child) => child instanceof THREE.Group);
    expect(arm).toBeInstanceOf(THREE.Group);
    expect((arm as THREE.Group).rotation.x).toBeCloseTo(-Math.PI / 4, 9);

    const block = runtimeOf('moving_block');
    const blockView = factory.create(block, '3d', 'paper');
    block.step(0, 1.2, { x: 0, z: 0, grounded: true, bottomY: 0 });
    blockView.update(1.2);
    const group = blockView.root.children.find((child) => child instanceof THREE.Group);
    expect((group as THREE.Group).position.x).toBeCloseTo(2.5, 9);

    const crumble = runtimeOf('crumble');
    if (!(crumble instanceof CrumbleObstacle)) throw new Error('crumble 样本类型不对');
    const crumbleView = factory.create(crumble, '3d', 'paper');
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
      // 高柱只在 3D；高台在 3D 由 chunk JSON 放在某条车道上，2D 由 ChunkSpawner 随机投放（不写进清单）
      if (kind !== 'pillar' && kind !== 'high_platform') {
        expect(kinds2d.has(kind), `2d 池缺少 ${kind}`).toBe(true);
      }
    }
    expect(kinds2d.has('high_platform')).toBe(false);
    // 3D 池里的高台都落在某一条车道上（lane 非 null），长度在合法范围内
    const platforms3d = pool3d.flatMap((chunk) =>
      chunk.obstacles.filter((obstacle) => obstacle.type === 'high_platform'),
    );
    expect(platforms3d.length).toBeGreaterThan(0);
    for (const platform of platforms3d) {
      expect(platform.lane).not.toBeNull();
      const depth = platform.depth ?? 0;
      expect(depth).toBeGreaterThanOrEqual(CONFIG.obstacle.highPlatform.minLength);
      expect(depth).toBeLessThanOrEqual(CONFIG.obstacle.highPlatform.maxLength);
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

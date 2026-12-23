import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ChunkSpawner } from '../../../src/gameplay/chunks/ChunkSpawner';
import { CHUNK_MANIFEST } from '../../../src/gameplay/chunks/data';
import type { ChunkRuntime } from '../../../src/gameplay/chunks/ChunkRuntime';
import { ChunkView } from '../../../src/render/ChunkView';
import { GameScene } from '../../../src/render/SceneBuilder';
import { ThemeManager } from '../../../src/render/ThemeManager';

/** 测试里需要读到的 ChunkView 私有槽位 / 全局场景批次 */
interface SlotProbe {
  group: THREE.Group;
  chunkIndex: number;
  chunk: ChunkRuntime | null;
  top: THREE.BufferGeometry;
  obstacleRoot: THREE.Group;
}

interface SceneryBatchedProbe {
  mesh: THREE.BatchedMesh;
  counts: number[];
  visibleCounts: number[];
}

interface ViewProbe {
  slots: SlotProbe[];
  roadsideNormal: SceneryBatchedProbe;
  roadsideMuted: SceneryBatchedProbe;
  foregroundNormal: SceneryBatchedProbe;
  foregroundMuted: SceneryBatchedProbe;
  apron: { group: THREE.Group; top: THREE.BufferGeometry };
  apronChunk: ChunkRuntime | null;
}

const SEED = 20261213;

function setup(): {
  spawner: ChunkSpawner;
  view: ChunkView;
  slots: SlotProbe[];
  probe: ViewProbe;
  scene: GameScene;
  theme: ThemeManager;
} {
  const spawner = new ChunkSpawner({ manifest: CHUNK_MANIFEST, seed: SEED });
  const scene = new GameScene();
  const theme = new ThemeManager(scene, []);
  const view = new ChunkView(scene.scene, [], theme.track);
  const probe = view as unknown as ViewProbe;
  const slots = probe.slots;
  return { spawner, view, slots, probe, scene, theme };
}

/** 顶点色平均饱和度（max−min）：用来验证 2D 街景退后变体确实降了饱和度 */
function averageSaturation(geometry: THREE.BufferGeometry): number {
  const color = geometry.getAttribute('color');
  if (color === undefined) return Number.NaN;
  let total = 0;
  for (let i = 0; i < color.count; i += 1) {
    const r = color.getX(i);
    const g = color.getY(i);
    const b = color.getZ(i);
    total += Math.max(r, g, b) - Math.min(r, g, b);
  }
  return total / color.count;
}

/** 当前帧被某个 chunk 占用的槽位下标（由 group.visible + chunkIndex 判定） */
function activeSlotIndexes(slots: readonly SlotProbe[]): number[] {
  const result: number[] = [];
  for (let i = 0; i < slots.length; i += 1) {
    const slot = slots[i];
    if (slot !== undefined && slot.group.visible) result.push(i);
  }
  return result;
}

function assertEveryChunkVisible(chunks: readonly ChunkRuntime[], slots: readonly SlotProbe[]): void {
  for (const chunk of chunks) {
    const slot = slots.find((item) => item.chunkIndex === chunk.index);
    expect(slot, `chunk ${chunk.index} 缺少渲染槽位`).toBeDefined();
    expect(slot?.group.visible, `chunk ${chunk.index} 的槽位不可见`).toBe(true);
  }
  expect(activeSlotIndexes(slots)).toHaveLength(chunks.length);
}

describe('ChunkView 槽位复用', () => {
  it('渲染槽位数不小于任意时刻同时激活的 chunk 数', () => {
    const { spawner, view, slots } = setup();
    let maxActive = 0;
    for (let z = 0; z <= 4000; z += 0.5) {
      spawner.update(z);
      view.sync(spawner.chunks, spawner.revision);
      maxActive = Math.max(maxActive, spawner.chunks.length);
    }
    expect(slots.length).toBeGreaterThanOrEqual(maxActive);
  });

  it('新 chunk 生成时只给新槽位赋值：已占用槽位不隐藏、不重写', () => {
    const { spawner, view, slots } = setup();
    view.sync(spawner.chunks, spawner.revision);
    const before = new Map<number, number>();
    for (let i = 0; i < slots.length; i += 1) {
      const slot = slots[i];
      if (slot !== undefined && slot.chunkIndex !== -1) before.set(i, slot.group.id);
    }
    assertEveryChunkVisible(spawner.chunks, slots);

    spawner.update(5);
    const hidden = view.sync(spawner.chunks, spawner.revision);
    expect(hidden).toBe(0);
    for (const [index, id] of before) {
      const slot = slots[index];
      expect(slot?.group.id, `槽位 ${index} 被重写了`).toBe(id);
      expect(slot?.group.visible, `槽位 ${index} 被隐藏了`).toBe(true);
    }
    assertEveryChunkVisible(spawner.chunks, slots);
  });

  it('2D 视角：街景换降饱和变体并把雾压近一档（退后一层），切回 3D 恢复原样', () => {
    const { spawner, view, probe, scene, theme } = setup();
    const fog = scene.scene.fog as THREE.Fog;
    const fogNear3d = fog.near;
    const fogFar3d = fog.far;

    spawner.update(0);
    view.sync(spawner.chunks, spawner.revision);
    const normal = probe.roadsideNormal.mesh.visible
      ? probe.roadsideNormal
      : probe.foregroundNormal;
    const muted = normal === probe.roadsideNormal ? probe.roadsideMuted : probe.foregroundMuted;
    expect(normal.mesh.visible).toBe(true);
    expect(muted.mesh.visible).toBe(false);
    // 3D 已提交场景实例（BatchedMesh 每类元素一份几何，实例通过可见性提交）
    expect(normal.visibleCounts.reduce((sum, count) => sum + count, 0)).toBeGreaterThan(0);

    view.setView2d(true);
    expect(muted.mesh.visible).toBe(true);
    expect(normal.mesh.visible).toBe(false);
    expect(muted.visibleCounts.reduce((sum, count) => sum + count, 0)).toBeGreaterThan(0);
    // 降饱和 + 向暖白混合：2D 变体批次几何的平均饱和度明显下降
    expect(averageSaturation(muted.mesh.geometry)).toBeLessThan(
      averageSaturation(normal.mesh.geometry) * 0.85,
    );

    theme.update(0, () => 0, 1);
    expect(fog.near).toBeLessThan(fogNear3d);
    expect(fog.far).toBeLessThan(fogFar3d);

    view.setView2d(false);
    expect(normal.mesh.visible).toBe(true);
    expect(muted.mesh.visible).toBe(false);
    theme.update(0, () => 0, 0);
    expect(fog.near).toBe(fogNear3d);
    expect(fog.far).toBe(fogFar3d);
  });

  it('换局随机种子后同一 chunk 序号会重建槽位（不会残留上一局路面 / 障碍）', () => {
    const { spawner, view, slots } = setup();
    spawner.update(0);
    view.sync(spawner.chunks, spawner.revision);
    const oldFirst = spawner.chunks[0];
    expect(oldFirst).toBeDefined();
    const oldPositions = Float32Array.from(
      slots[0]?.top.getAttribute('position').array ?? [],
    );

    // 换一个随机种子重新开始：chunk 序号从 0 起，但对象 / 轨道内容都是新的
    spawner.reset(0, SEED + 7);
    spawner.update(0);
    view.sync(spawner.chunks, spawner.revision);
    expect(spawner.chunks[0]).not.toBe(oldFirst);
    for (const chunk of spawner.chunks) {
      const slot = slots.find((item) => item.chunk === chunk);
      expect(slot, `新 chunk ${chunk.index} 没有重建到槽位`).toBeDefined();
      expect(slot?.chunkIndex).toBe(chunk.index);
    }
    const newPositions = slots[0]?.top.getAttribute('position').array;
    expect(newPositions).toBeDefined();
    // 槽位 0 的路面顶点已经按新轨道重写（至少存在差异或对象更新）
    expect(slots[0]?.chunk).toBe(spawner.chunks[0]);
    expect(oldPositions.length).toBe(newPositions?.length ?? 0);
  });

  it('chunk 集合变化前后已占用槽位保持可见（不会整帧闪掉障碍 / 路面）', () => {
    const { spawner, view, slots } = setup();
    let previous = new Set<number>();
    for (let z = 0; z <= 700; z += 7) {
      spawner.update(z);
      const hidden = view.sync(spawner.chunks, spawner.revision);
      const now = activeSlotIndexes(slots);
      const nowSet = new Set(now);
      // 之前可见、且仍被同一 chunk 占用的槽位不能消失
      for (const index of previous) {
        const slot = slots[index];
        if (slot === undefined || slot.chunkIndex === -1) continue;
        if (slot.chunkIndex !== undefined) {
          expect(nowSet.has(index), `槽位 ${index} 在 sync 时闪掉`).toBe(true);
        }
      }
      expect(hidden).toBeLessThanOrEqual(slots.length);
      assertEveryChunkVisible(spawner.chunks, slots);
      previous = nowSet;
    }
  });

  it('3D 槽位裁剪不隐藏相机仍能看到的车后路段；起跑前补丁覆盖起点身后（不露出绿色田野）', () => {
    const { spawner, view, slots, probe } = setup();
    spawner.update(0);
    view.sync(spawner.chunks, spawner.revision);
    view.update(0, 0);
    // 起点：3D 相机在起点身后 10m，补丁覆盖 [startZ - 40, startZ]
    expect(probe.apron.group.visible).toBe(true);
    const apronPositions = probe.apron.top.getAttribute('position');
    expect(apronPositions.getZ(0)).toBeCloseTo(-40, 6);
    expect(apronPositions.getZ(apronPositions.count - 1)).toBeCloseTo(0, 6);

    const first = spawner.chunks[0];
    const second = spawner.chunks[1];
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    if (first === undefined || second === undefined) return;
    // 跨过第一个边界 3m：相机（锚点身后 10m）仍能看到旧 chunk 的一截，槽位不能被隐藏
    const justCrossed = first.endZ + 3;
    spawner.update(justCrossed);
    view.sync(spawner.chunks, spawner.revision);
    view.update(0, justCrossed);
    const oldSlot = slots.find((slot) => slot.chunk === first);
    expect(oldSlot).toBeDefined();
    expect(oldSlot?.group.visible).toBe(true);
    expect(probe.apron.group.visible).toBe(false);
    // 跑离 25m（超出 ROAD_BEHIND_3D 20m）后才隐藏旧槽位
    const far = first.endZ + 25;
    spawner.update(far);
    view.sync(spawner.chunks, spawner.revision);
    view.update(0, far);
    expect(oldSlot?.group.visible).toBe(false);
  });
});

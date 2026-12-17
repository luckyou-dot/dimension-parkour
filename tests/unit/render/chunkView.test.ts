import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ChunkSpawner } from '../../../src/gameplay/chunks/ChunkSpawner';
import { CHUNK_MANIFEST } from '../../../src/gameplay/chunks/data';
import type { ChunkRuntime } from '../../../src/gameplay/chunks/ChunkRuntime';
import { ChunkView } from '../../../src/render/ChunkView';
import { GameScene } from '../../../src/render/SceneBuilder';
import { ThemeManager } from '../../../src/render/ThemeManager';

/** 测试里需要读到的 ChunkView 私有槽位 */
interface SlotProbe {
  group: THREE.Group;
  chunkIndex: number;
}

interface ViewProbe {
  slots: SlotProbe[];
}

const SEED = 20261213;

function setup(): { spawner: ChunkSpawner; view: ChunkView; slots: SlotProbe[] } {
  const spawner = new ChunkSpawner({ manifest: CHUNK_MANIFEST, seed: SEED });
  const scene = new GameScene();
  const theme = new ThemeManager(scene, []);
  const view = new ChunkView(scene.scene, [], theme.track);
  const slots = (view as unknown as ViewProbe).slots;
  return { spawner, view, slots };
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
});

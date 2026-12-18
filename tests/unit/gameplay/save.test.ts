import { describe, expect, it } from 'vitest';
import {
  SAVE_KEY,
  SAVE_VERSION,
  SaveStore,
  defaultSave,
  normalize,
  type StorageLike,
} from '../../../src/app/SaveStore';
import { DEFAULT_SETTINGS } from '../../../src/app/Settings';

/** 内存 localStorage 替身 */
class MemoryStorage implements StorageLike {
  private readonly map = new Map<string, string>();
  failWrites = false;

  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.failWrites) throw new Error('QuotaExceededError');
    this.map.set(key, value);
  }

  raw(key: string): string | null {
    return this.map.get(key) ?? null;
  }
}

describe('SaveStore', () => {
  it('空存档返回默认值：唯一外观棱镜 prism、默认设置', () => {
    const storage = new MemoryStorage();
    const store = new SaveStore(storage);
    expect(store.data).toEqual(defaultSave());
    expect(store.data.appearance).toBe('prism');
    expect(store.data.settings).toEqual(DEFAULT_SETTINGS);
    expect(store.data.bestScore).toBe(0);
    expect(store.data.bestDistance).toBe(0);
    expect(store.data.totalCoins).toBe(0);
  });

  it('写入后能读回：最高分 / 最远距离 / 累计金币 / 外观 / 设置', () => {
    const storage = new MemoryStorage();
    const store = new SaveStore(storage);
    store.update({ appearance: 'prism', settings: { ...DEFAULT_SETTINGS, masterVolume: 0.42, reduceMotion: true } });
    store.recordRun({ score: 1234.9, distance: 456.7, coins: 12 });
    // 400 分更差：不覆盖最高分 / 最远距离，但累计金币继续增加
    store.recordRun({ score: 400, distance: 100, coins: 3 });

    const reloaded = new SaveStore(storage);
    expect(reloaded.data.bestScore).toBe(1234);
    expect(reloaded.data.bestDistance).toBe(456);
    expect(reloaded.data.totalCoins).toBe(15);
    expect(reloaded.data.appearance).toBe('prism');
    expect(reloaded.data.settings.masterVolume).toBe(0.42);
    expect(reloaded.data.settings.reduceMotion).toBe(true);
    expect(reloaded.data.version).toBe(SAVE_VERSION);
  });

  it('存档键为 dimension-parkour.save.v1', () => {
    expect(SAVE_KEY).toBe('dimension-parkour.save.v1');
    const storage = new MemoryStorage();
    new SaveStore(storage).update({ appearance: 'prism' });
    expect(storage.raw('dimension-parkour.save.v1')).toContain('"appearance":"prism"');
  });

  it('损坏的 JSON：重置为默认值并写回，不抛错', () => {
    const storage = new MemoryStorage();
    storage.setItem(SAVE_KEY, '{not json');
    const store = new SaveStore(storage);
    expect(store.data).toEqual(defaultSave());
    expect(storage.raw(SAVE_KEY)).toBe(JSON.stringify(defaultSave()));
  });

  it('字段损坏：非法字段回退默认值，其余合法字段保留', () => {
    const storage = new MemoryStorage();
    storage.setItem(
      SAVE_KEY,
      JSON.stringify({
        version: SAVE_VERSION,
        bestScore: -50,
        bestDistance: 'abc',
        totalCoins: 88,
        appearance: 'unknown-skin',
        settings: { masterVolume: 5, screenShake: 'yes', reduceMotion: true },
      }),
    );
    const store = new SaveStore(storage);
    expect(store.data.bestScore).toBe(0);
    expect(store.data.bestDistance).toBe(0);
    expect(store.data.totalCoins).toBe(88);
    expect(store.data.appearance).toBe('prism');
    expect(store.data.settings).toEqual({ masterVolume: 1, screenShake: true, reduceMotion: true });
  });

  it('旧版本（无 version）安全迁移：保留可识别字段并写回新版本', () => {
    const storage = new MemoryStorage();
    // 旧存档里已删除的外观 id（anchor / wisp）在迁移时安全回退到唯一外观棱镜
    storage.setItem(SAVE_KEY, JSON.stringify({ bestScore: 500, appearance: 'anchor', totalCoins: 7 }));
    const store = new SaveStore(storage);
    expect(store.data.version).toBe(SAVE_VERSION);
    expect(store.data.bestScore).toBe(500);
    expect(store.data.totalCoins).toBe(7);
    expect(store.data.appearance).toBe('prism');
    expect(store.data.bestDistance).toBe(0);
    expect(JSON.parse(storage.raw(SAVE_KEY) ?? '{}')).toMatchObject({ version: SAVE_VERSION, bestScore: 500 });
  });

  it('未知的将来版本：安全重置为默认值，不崩溃', () => {
    const storage = new MemoryStorage();
    storage.setItem(SAVE_KEY, JSON.stringify({ version: 99, bestScore: 9999, appearance: 'anchor' }));
    const store = new SaveStore(storage);
    expect(store.data).toEqual(defaultSave());
    expect(store.data.bestScore).toBe(0);
  });

  it('normalize 对非对象输入（null / 数组 / 字符串）一律重置', () => {
    expect(normalize(null, SAVE_VERSION).reset).toBe(true);
    expect(normalize([1, 2, 3], SAVE_VERSION).data).toEqual(defaultSave());
    expect(normalize('broken', 1).data).toEqual(defaultSave());
  });

  it('存储不可用（读抛错 / 写抛错 / 传 null）时不崩溃', () => {
    const throwing: StorageLike = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    const store = new SaveStore(throwing);
    expect(store.data).toEqual(defaultSave());
    expect(() => store.update({ appearance: 'prism' })).not.toThrow();
    expect(store.data.appearance).toBe('prism');

    const noStorage = new SaveStore(null);
    expect(noStorage.data).toEqual(defaultSave());
    expect(() => noStorage.recordRun({ score: 10, distance: 10, coins: 1 })).not.toThrow();
    expect(noStorage.data.bestScore).toBe(10);

    const failing = new MemoryStorage();
    failing.failWrites = true;
    const quota = new SaveStore(failing);
    expect(() => quota.update({ appearance: 'prism' })).not.toThrow();
    expect(quota.data.appearance).toBe('prism');
  });

  it('reset 清空为默认值并写回', () => {
    const storage = new MemoryStorage();
    const store = new SaveStore(storage);
    store.update({ appearance: 'prism', bestScore: 100 });
    store.reset();
    expect(store.data).toEqual(defaultSave());
    expect(storage.raw(SAVE_KEY)).toBe(JSON.stringify(defaultSave()));
  });
});

/**
 * 存档（P7）：localStorage 键 {@link SAVE_KEY}（`dimension-parkour.save.v1`，三段用点拼接）。
 * 内容：历史最高分、历史最远距离、累计金币、外观选择、设置；另记录版本号。
 * 版本不匹配时：旧版本能识别就安全迁移，不能识别或数据损坏就重置为默认，绝不抛错崩溃。
 * 本模块不直接碰 localStorage：由调用方注入 `StorageLike`（单测用内存实现）。
 */

import { DEFAULT_SETTINGS, sanitizeSettings, type Settings } from './Settings';
import { resolveAppearanceId, type AppearanceId } from '../gameplay/appearanceCatalog';

export const SAVE_KEY = ['dimension-parkour', 'save', 'v1'].join('.');
export const SAVE_VERSION = 1;

export interface SaveData {
  readonly version: number;
  /** 历史最高分（总分向下取整） */
  readonly bestScore: number;
  /** 历史最远距离（m） */
  readonly bestDistance: number;
  /** 累计金币（仅展示；附录 A8：外观全部默认解锁） */
  readonly totalCoins: number;
  /** 已选外观 */
  readonly appearance: AppearanceId;
  readonly settings: Settings;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface LoadResult {
  readonly data: SaveData;
  /** 是否在加载过程中重置 / 迁移过（测试与调试用） */
  readonly reset: boolean;
  readonly migratedFrom: number | null;
}

export function defaultSave(): SaveData {
  return {
    version: SAVE_VERSION,
    bestScore: 0,
    bestDistance: 0,
    totalCoins: 0,
    appearance: resolveAppearanceId(undefined),
    settings: DEFAULT_SETTINGS,
  };
}

export class SaveStore {
  private current: SaveData;

  constructor(
    private readonly storage: StorageLike | null,
    private readonly key: string = SAVE_KEY,
  ) {
    this.current = this.read();
  }

  get data(): SaveData {
    return this.current;
  }

  /** 重新从存储读取并返回当前存档 */
  load(): SaveData {
    return this.read();
  }

  /** 合并新值并写回；写失败（隐私模式 / 配额满）不影响内存中的状态 */
  update(patch: Partial<Omit<SaveData, 'version'>>): SaveData {
    this.current = normalize({ ...this.current, ...patch, version: SAVE_VERSION }, SAVE_VERSION).data;
    this.persist();
    return this.current;
  }

  /** 一局结束：更新最高分 / 最远距离 / 累计金币 */
  recordRun(run: { score: number; distance: number; coins: number }): SaveData {
    const data = this.current;
    return this.update({
      bestScore: Math.max(data.bestScore, Math.floor(run.score)),
      bestDistance: Math.max(data.bestDistance, Math.floor(run.distance)),
      totalCoins: data.totalCoins + Math.max(0, Math.floor(run.coins)),
    });
  }

  reset(): SaveData {
    this.current = defaultSave();
    this.persist();
    return this.current;
  }

  private persist(): void {
    if (this.storage === null) return;
    try {
      this.storage.setItem(this.key, JSON.stringify(this.current));
    } catch {
      // 存储不可用 / 配额满：保留内存状态即可，不崩溃
    }
  }

  private read(): SaveData {
    if (this.storage === null) return defaultSave();
    let raw: string | null = null;
    try {
      raw = this.storage.getItem(this.key);
    } catch {
      return defaultSave();
    }
    if (raw === null || raw === '') return defaultSave();

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      // 损坏数据：重置
      this.current = defaultSave();
      this.persist();
      return this.current;
    }

    const version = isRecord(parsed) && typeof parsed.version === 'number' ? parsed.version : NaN;
    const result = normalize(parsed, version);
    if (result.reset || result.migratedFrom !== null) {
      // 迁移或重置后立即写回新版本（失败也不抛出）
      this.current = result.data;
      this.persist();
    }
    return result.data;
  }
}

/** 把任意值规范成合法存档；版本不匹配时迁移或重置 */
export function normalize(input: unknown, version: number): LoadResult {
  if (!isRecord(input)) {
    return { data: defaultSave(), reset: true, migratedFrom: null };
  }
  if (version === SAVE_VERSION) {
    return { data: fromRecord(input), reset: false, migratedFrom: null };
  }
  if (version === 0 || Number.isNaN(version)) {
    // 无版本号（P6 之前没有存档；容错：按 v0 迁移，保留能识别的字段）
    return { data: fromRecord(input), reset: false, migratedFrom: 0 };
  }
  // 未知版本（可能是未来版本）：安全重置
  return { data: defaultSave(), reset: true, migratedFrom: version };
}

function fromRecord(source: Record<string, unknown>): SaveData {
  return {
    version: SAVE_VERSION,
    bestScore: nonNegative(source.bestScore),
    bestDistance: nonNegative(source.bestDistance),
    totalCoins: nonNegative(source.totalCoins),
    appearance: resolveAppearanceId(source.appearance),
    settings: sanitizeSettings(source.settings),
  };
}

function nonNegative(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return 0;
  return Math.floor(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

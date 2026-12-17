/**
 * 设置（P7）：主音量 / 屏幕震动 / 减少动态效果。
 * 纯数据 + 应用逻辑，存储由 SaveStore 负责；本模块只做字段校验与默认值合并。
 */
export interface Settings {
  /** 主音量 0..1（音效在 P8 接入 AudioManager；本阶段只保存与展示） */
  readonly masterVolume: number;
  /** 屏幕震动开关 */
  readonly screenShake: boolean;
  /** 减少动态效果：P8 用它关闭色差脉冲 / 镜头晃动 / 动态模糊 / 风线脉冲 */
  readonly reduceMotion: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  masterVolume: 0.8,
  screenShake: true,
  reduceMotion: false,
};

export type SettingsKey = keyof Settings;

/** 校验任意输入 → 合法设置（非法字段回退默认值，绝不抛错） */
export function sanitizeSettings(input: unknown): Settings {
  const source = isRecord(input) ? input : {};
  const volume = source.masterVolume;
  return {
    masterVolume: typeof volume === 'number' && Number.isFinite(volume) ? clamp01(volume) : DEFAULT_SETTINGS.masterVolume,
    screenShake: typeof source.screenShake === 'boolean' ? source.screenShake : DEFAULT_SETTINGS.screenShake,
    reduceMotion: typeof source.reduceMotion === 'boolean' ? source.reduceMotion : DEFAULT_SETTINGS.reduceMotion,
  };
}

/** 返回修改一项后的新设置对象（不修改入参） */
export function withSetting<K extends SettingsKey>(settings: Settings, key: K, value: Settings[K]): Settings {
  return sanitizeSettings({ ...settings, [key]: value });
}

/** 展示用：0..1 → 0..100 的整数百分比 */
export function volumePercent(settings: Settings): number {
  return Math.round(settings.masterVolume * 100);
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

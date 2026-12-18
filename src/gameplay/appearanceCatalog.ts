/**
 * 外观目录（P7）：数据来自 `src/gameplay/appearances.json`（数据驱动，打包进产物，运行时零网络请求）。
 * 只含视觉表现（配色 / 外形 / 出场动画）；**不含任何玩法数值**——速度、碰撞体、跳跃、二段跳、滑铲、变道
 * 共用 `app/config.ts` 的同一份 `CONFIG.player` 等参数（见 `tests/unit/gameplay/appearanceParity.test.ts`）。
 * 2026-12-18 用户决定：只保留「棱镜 · Prism」，重锚 / 幽狐两个外观已删除（存档里的旧 id 安全回退到棱镜）。
 */
import raw from './appearances.json';

export type AppearanceId = 'prism';
export type AppearanceSilhouette = 'prism';
/** 出场动画风格（目前只有棱镜的 slice；保留另外两个类型名以兼容 CSS 数据字段） */
export type EntranceStyle = 'slice' | 'drop' | 'fade';

export interface AppearancePalette {
  /** 主色（角色主体） */
  readonly primary: string;
  /** 副色（装饰 / 关节） */
  readonly secondary: string;
  /** 强调色（高光 / 眼睛） */
  readonly accent: string;
  /** 残影 / 尾迹色（P8 程序化动画使用；P7 用于外观卡光晕） */
  readonly trail: string;
  /** 角色投影色（blob 阴影色调） */
  readonly shadow: string;
}

export interface AppearanceEntrance {
  /** 出场动画：slice 棱镜切面展开（原 drop / fade 已随重锚 / 幽狐删除） */
  readonly style: EntranceStyle;
  /** 时长（ms） */
  readonly durationMs: number;
  /** cubic-bezier 控制点 [x1, y1, x2, y2] */
  readonly cubicBezier: readonly [number, number, number, number];
}

export interface AppearanceDefinition {
  readonly id: AppearanceId;
  /** 中文名 */
  readonly name: string;
  /** 英文名 */
  readonly codename: string;
  /** 一句话描述（外观卡副标题） */
  readonly tagline: string;
  /** GLB 模型相对路径（public 下）；加载失败由 ProceduralCharacter 程序化兜底 */
  readonly model: string;
  readonly palette: AppearancePalette;
  readonly entrance: AppearanceEntrance;
  readonly silhouette: AppearanceSilhouette;
}

interface RawAppearances {
  defaultAppearance: string;
  appearances: RawAppearance[];
}

interface RawAppearance {
  id: string;
  name: string;
  codename: string;
  tagline: string;
  model: string;
  palette: Record<string, string>;
  entrance: { style: string; durationMs: number; cubicBezier: number[] };
  silhouette: string;
}

const RAW = raw as unknown as RawAppearances;

const isAppearanceId = (value: string): value is AppearanceId => value === 'prism';

const isEntranceStyle = (value: string): value is EntranceStyle =>
  value === 'slice' || value === 'drop' || value === 'fade';

function parseAppearance(entry: RawAppearance): AppearanceDefinition {
  if (!isAppearanceId(entry.id)) throw new Error(`外观数据非法：未知 id ${entry.id}`);
  if (!isEntranceStyle(entry.entrance.style)) {
    throw new Error(`外观数据非法：${entry.id} 未知出场动画 ${entry.entrance.style}`);
  }
  const [x1, y1, x2, y2] = entry.entrance.cubicBezier;
  if (x1 === undefined || y1 === undefined || x2 === undefined || y2 === undefined) {
    throw new Error(`外观数据非法：${entry.id} cubicBezier 需要 4 个数`);
  }
  return {
    id: entry.id,
    name: entry.name,
    codename: entry.codename,
    tagline: entry.tagline,
    model: entry.model,
    palette: {
      primary: entry.palette.primary ?? '#ffffff',
      secondary: entry.palette.secondary ?? '#888888',
      accent: entry.palette.accent ?? '#ffffff',
      trail: entry.palette.trail ?? entry.palette.primary ?? '#ffffff',
      shadow: entry.palette.shadow ?? '#000000',
    },
    entrance: {
      style: entry.entrance.style,
      durationMs: entry.entrance.durationMs,
      cubicBezier: [x1, y1, x2, y2],
    },
    silhouette: isAppearanceId(entry.silhouette) ? entry.silhouette : entry.id,
  };
}

/** 全部外观（顺序即外观选择页的卡片顺序） */
export const APPEARANCES: readonly AppearanceDefinition[] = RAW.appearances.map(parseAppearance);

export const DEFAULT_APPEARANCE_ID: AppearanceId = isAppearanceId(RAW.defaultAppearance)
  ? RAW.defaultAppearance
  : 'prism';

/** 把任意字符串安全解析成合法外观 id（未知值 / 旧存档里的 anchor / wisp 一律回退到棱镜，不抛错） */
export function resolveAppearanceId(value: unknown): AppearanceId {
  if (typeof value === 'string' && isAppearanceId(value)) return value;
  // 也接受中文名 / 英文名
  if (typeof value === 'string') {
    const hit = APPEARANCES.find((item) => item.name === value || item.codename === value);
    if (hit !== undefined) return hit.id;
  }
  return DEFAULT_APPEARANCE_ID;
}

export function appearanceById(value: unknown): AppearanceDefinition {
  const id = resolveAppearanceId(value);
  const hit = APPEARANCES.find((item) => item.id === id);
  if (hit === undefined) throw new Error(`外观目录缺少 ${id}`);
  return hit;
}

/** 外观选择页只展示外形 / 配色 / 出场动画，不展示任何数值条 */
export const APPEARANCE_FIELDS = ['id', 'name', 'codename', 'tagline', 'model', 'palette', 'entrance', 'silhouette'] as const;

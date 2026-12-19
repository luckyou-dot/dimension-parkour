/**
 * 外观目录（P7）：数据来自 `src/gameplay/appearances.json`（数据驱动，打包进产物，运行时零网络请求）。
 * 只含视觉表现（模型路径 / 配色）；**不含任何玩法数值**——速度、碰撞体、跳跃、二段跳、滑铲、变道
 * 共用 `app/config.ts` 的同一份 `CONFIG.player` 等参数（见 `tests/unit/gameplay/appearanceParity.test.ts`）。
 * 2026-12-18 用户决定：只保留「棱镜 · Prism」，重锚 / 幽狐两个外观已删除（存档里的旧 id 安全回退到棱镜）；
 * 唯一的角色外形固定，主菜单不再提供外观选择入口。
 */
import raw from './appearances.json';

export type AppearanceId = 'prism';

export interface AppearancePalette {
  /** 主色（角色主体 / 光环） */
  readonly primary: string;
  /** 副色（装饰 / 关节） */
  readonly secondary: string;
  /** 强调色（高光 / 晶片） */
  readonly accent: string;
  /** 角色投影色（blob 阴影色调） */
  readonly shadow: string;
}

export interface AppearanceDefinition {
  readonly id: AppearanceId;
  /** 中文名 */
  readonly name: string;
  /** 英文名 */
  readonly codename: string;
  /** GLB 模型相对路径（public 下）；加载失败由 ProceduralCharacter 程序化兜底 */
  readonly model: string;
  readonly palette: AppearancePalette;
}

interface RawAppearances {
  defaultAppearance: string;
  appearances: RawAppearance[];
}

interface RawAppearance {
  id: string;
  name: string;
  codename: string;
  model: string;
  palette: Record<string, string>;
}

const RAW = raw as unknown as RawAppearances;

const isAppearanceId = (value: string): value is AppearanceId => value === 'prism';

function parseAppearance(entry: RawAppearance): AppearanceDefinition {
  if (!isAppearanceId(entry.id)) throw new Error(`外观数据非法：未知 id ${entry.id}`);
  return {
    id: entry.id,
    name: entry.name,
    codename: entry.codename,
    model: entry.model,
    palette: {
      primary: entry.palette.primary ?? '#ffffff',
      secondary: entry.palette.secondary ?? '#888888',
      accent: entry.palette.accent ?? '#ffffff',
      shadow: entry.palette.shadow ?? '#000000',
    },
  };
}

/** 全部外观（当前只有棱镜一条） */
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

/** 外观数据字段（配色 / 模型路径；不含外形轮廓、出场动画或任何数值属性） */
export const APPEARANCE_FIELDS = ['id', 'name', 'codename', 'model', 'palette'] as const;

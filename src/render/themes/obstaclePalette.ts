import type { ThemeId } from './types';

/**
 * 障碍调色板：按 chunk 所属维度（3D / 2D）分套；2026-12-17 起主题只保留「纸雕白昼」。
 * 纯数据、不依赖 three，供 ObstacleView 与单测共用。
 *
 * 语义色（2026-12-20 第二十一批：全部避开「车道色系」——暖米色纸砖路面 / 米白路缘 / 棕褐地板侧壁 /
 * 赭橙 V 形速度带 / 砖红边轨 / 藏青车道虚线，换成高饱和冷色或玫红，保证与车道有明确区分度）：
 * - 致命的东西（低梁 / 立柱 / 实体墙 / 断崖警示边 / 激光束）：2D 警示玫红（配墨黑条带）、3D 洋红；
 * - 轻障碍（减速）：亮冷青；辅助物：弹跳板翠绿、高台亮天蓝、崩塌平台亮紫；发射架 / 洞口：墨紫黑；
 * - 2D 仍使用场景街景（奶油墙 / 朱红顶 / 绿树 / 木棕）里不出现的「墨黑 + 警示色」体系，
 *   叠加 ObstacleView 的厚奶油白描边与贴地警示带，同时避开 2D 街景与车道颜色。
 */
export interface ObstaclePalette {
  /** 低梁（致命） */
  readonly lowBar: number;
  /** 立柱（致命） */
  readonly pillar: number;
  /** 移动块（实体，撞上即失败） */
  readonly entity: number;
  /** 相位墙（实体，撞上即失败） */
  readonly wall: number;
  /** 铁架 / 护栏 / 地刺（减速，不致命） */
  readonly slow: number;
  /** 激光门的光束（减速） */
  readonly beam: number;
  /** 激光门的发射架（不参与判定） */
  readonly frame: number;
  /** 弹跳板（辅助） */
  readonly pad: number;
  /** 高台（两段跳高度平台，辅助地形，2026-12-20 第二十三批） */
  readonly platform: number;
  /** 崩塌平台（踩上后坠落） */
  readonly crumble: number;
  /** 断崖洞口 */
  readonly gap: number;
  /** 断崖警示边（致命） */
  readonly gapEdge: number;
}

/** 纸雕白昼 3D：受光的哑光卡纸；2026-12-20 第二十一批避开车道暖米 / 赭橙 / 砖红色系（洋红 / 冷青 / 翠绿 / 亮紫） */
const PAPER_3D: ObstaclePalette = {
  lowBar: 0xd81e86,
  pillar: 0xd81e86,
  entity: 0xd81e86,
  wall: 0xd81e86,
  slow: 0x16accb,
  beam: 0xd81e86,
  frame: 0x443858,
  pad: 0x28b477,
  platform: 0x2a72f2,
  crumble: 0x8460dc,
  gap: 0x2b2118,
  gapEdge: 0xd81e86,
};

/**
 * 纸雕白昼 2D：高可见「墨黑 + 警示色」体系（2026-12-20 解决 2D 障碍与街景撞色 → 第二十一批避开车道色）。
 * - 致命：警示玫红（墨黑条带 / 墨黑洞口由 ObstacleView 叠加），与暖米色车道 / 街景都拉开色相；
 * - 轻障碍：亮冷青；辅助：弹跳板亮翠绿、崩塌平台亮紫；激光架 / 洞口：墨紫黑。
 */
const PAPER_2D: ObstaclePalette = {
  lowBar: 0xff2e88,
  pillar: 0xff2e88,
  entity: 0xff2e88,
  wall: 0xff2e88,
  slow: 0x17b6d9,
  beam: 0xff4ba0,
  frame: 0x2b2233,
  pad: 0x2ecf7a,
  platform: 0x2f7bff,
  crumble: 0x9a6be0,
  gap: 0x17121f,
  gapEdge: 0xff2e88,
};

export interface ObstacleThemeStyle {
  readonly '3d': ObstaclePalette;
  readonly '2d': ObstaclePalette;
  /** 3D 真实几何的自发光强度系数：纸雕偏哑光 */
  readonly emissive: number;
}

export const OBSTACLE_THEME_STYLES: Readonly<Record<ThemeId, ObstacleThemeStyle>> = {
  paper: { '3d': PAPER_3D, '2d': PAPER_2D, emissive: 0.3 },
};

export function obstaclePaletteFor(dimension: '3d' | '2d', theme: ThemeId = 'paper'): ObstaclePalette {
  return OBSTACLE_THEME_STYLES[theme][dimension];
}

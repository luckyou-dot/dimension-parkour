import type { ThemeId } from './types';

/**
 * 障碍调色板：按 chunk 所属维度（3D / 2D）分套；2026-12-17 起主题只保留「纸雕白昼」。
 * 纯数据、不依赖 three，供 ObstacleView 与单测共用。
 *
 * 语义色：
 * - 致命的东西（低梁 / 立柱 / 实体墙 / 断崖警示边 / 激光束）用最醒目的红 / 橙 / 品红；
 * - 轻障碍（减速）用黄 / 青绿，辅助物（弹跳板 / 崩塌平台）用与危险色明显不同的颜色；
 * - 2D 一律是深色填充（白色描边由 ObstacleView 加），在浅色纸面上对比最强。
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
  /** 崩塌平台（踩上后坠落） */
  readonly crumble: number;
  /** 断崖洞口 */
  readonly gap: number;
  /** 断崖警示边（致命） */
  readonly gapEdge: number;
}

/** 纸雕白昼 3D：受光的哑光卡纸，朱红 / 赭黄 / 牛皮纸色 */
const PAPER_3D: ObstaclePalette = {
  lowBar: 0xe76f51,
  pillar: 0xd62828,
  entity: 0xd62828,
  wall: 0xc2185b,
  slow: 0xe9a23b,
  beam: 0xd62828,
  frame: 0x8d7b5e,
  pad: 0x2a9d8f,
  crumble: 0xb08968,
  gap: 0x2b2118,
  gapEdge: 0xd62828,
};

/** 纸雕白昼 2D：深色剪纸片，压在米白纸面上对比最强 */
const PAPER_2D: ObstaclePalette = {
  lowBar: 0xa4161a,
  pillar: 0x660708,
  entity: 0x660708,
  wall: 0x8a1c5c,
  slow: 0x386641,
  beam: 0xa4161a,
  frame: 0x5c5346,
  pad: 0x1b7f79,
  crumble: 0x6f5e4a,
  gap: 0x1b1b1f,
  gapEdge: 0xa4161a,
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

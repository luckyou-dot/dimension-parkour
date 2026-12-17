import type { ThemeId } from './types';

/**
 * 障碍调色板：按 chunk 所属维度（3D / 2D）与主题（霓虹折纸 / 纸雕白昼 / 水墨宣纸）分套。
 * 纯数据、不依赖 three，供 ObstacleView 与单测共用。
 *
 * 语义色在所有主题里保持一致，只换色相与明度：
 * - 致命的东西（低梁 / 立柱 / 实体墙 / 断崖警示边 / 激光束）用最醒目的红 / 橙 / 品红；
 * - 轻障碍（减速）用黄 / 青绿，辅助物（弹跳板 / 崩塌平台）用与危险色明显不同的颜色；
 * - 2D 一律是深色填充（白色描边由 ObstacleView 加），在深色远景与浅色纸面上都读得出来。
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

/** 霓虹折纸：体积感着色 + 自发光，暖色霓虹 */
const NEON_3D: ObstaclePalette = {
  lowBar: 0xff8a3d,
  pillar: 0xff3b30,
  entity: 0xff3b30,
  wall: 0xff2d95,
  slow: 0xffd166,
  beam: 0xff3b30,
  frame: 0x4a5068,
  pad: 0x3df2c0,
  crumble: 0xc9b48f,
  gap: 0x05070f,
  gapEdge: 0xff3b30,
};

/** 霓虹折纸 2D：扁平纸片 + 白色描边，深红 / 墨绿 / 墨黑 */
const NEON_2D: ObstaclePalette = {
  lowBar: 0xc1121f,
  pillar: 0x780000,
  entity: 0x780000,
  wall: 0x9d1d78,
  slow: 0x1f6f5c,
  beam: 0xe63946,
  frame: 0x4a5568,
  pad: 0x2a9d8f,
  crumble: 0x8d7b5e,
  gap: 0x1b1b1f,
  gapEdge: 0xc1121f,
};

/** 纸雕白昼：受光的哑光卡纸，朱红 / 赭黄 / 牛皮纸色 */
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

/** 水墨宣纸：朱砂 / 赭石 / 藤黄 / 石绿，浓墨做框架 */
const INK_3D: ObstaclePalette = {
  lowBar: 0xc8553d,
  pillar: 0xb3202a,
  entity: 0xb3202a,
  wall: 0x8e2a6b,
  slow: 0xc9a227,
  beam: 0xb3202a,
  frame: 0x3a3a3a,
  pad: 0x2f7d6d,
  crumble: 0x8a8172,
  gap: 0x101010,
  gapEdge: 0xb3202a,
};

/** 水墨宣纸 2D：浓墨色块 + 白色描边 */
const INK_2D: ObstaclePalette = {
  lowBar: 0x7f1d1d,
  pillar: 0x4a0e0e,
  entity: 0x4a0e0e,
  wall: 0x5b1a4a,
  slow: 0x7a6410,
  beam: 0x991b1b,
  frame: 0x333333,
  pad: 0x1f5f55,
  crumble: 0x5d5548,
  gap: 0x111111,
  gapEdge: 0x7f1d1d,
};

export interface ObstacleThemeStyle {
  readonly '3d': ObstaclePalette;
  readonly '2d': ObstaclePalette;
  /** 3D 真实几何的自发光强度系数：霓虹最亮，纸雕 / 水墨偏哑光 */
  readonly emissive: number;
}

export const OBSTACLE_THEME_STYLES: Readonly<Record<ThemeId, ObstacleThemeStyle>> = {
  neon: { '3d': NEON_3D, '2d': NEON_2D, emissive: 1 },
  paper: { '3d': PAPER_3D, '2d': PAPER_2D, emissive: 0.3 },
  ink: { '3d': INK_3D, '2d': INK_2D, emissive: 0.45 },
};

export function obstaclePaletteFor(dimension: '3d' | '2d', theme: ThemeId): ObstaclePalette {
  return OBSTACLE_THEME_STYLES[theme][dimension];
}

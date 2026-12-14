/**
 * 障碍调色板：按 chunk 所属维度分两套（2D 维度不是 3D 的换皮）。
 * 纯数据、不依赖 three，供 ObstacleView 与单测共用。
 * 致命的东西（低梁 / 立柱 / 实体墙 / 断崖警示边 / 激光束）用最醒目的红 / 橙 / 品红，
 * 轻障碍（减速）用黄 / 青绿，辅助物（弹跳板 / 崩塌平台）用与危险色明显不同的颜色。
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

/** 3D 维度：体积感着色 + 自发光，暖色霓虹 */
export const OBSTACLE_PALETTE_3D: ObstaclePalette = {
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

/** 2D 维度：扁平纸片 + 白色描边，深红 / 墨绿 / 墨黑，在纸面上对比最强 */
export const OBSTACLE_PALETTE_2D: ObstaclePalette = {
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

export function obstaclePaletteFor(dimension: '3d' | '2d'): ObstaclePalette {
  return dimension === '2d' ? OBSTACLE_PALETTE_2D : OBSTACLE_PALETTE_3D;
}

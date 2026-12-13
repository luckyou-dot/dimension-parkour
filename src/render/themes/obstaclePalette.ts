/**
 * 障碍调色板：按 chunk 所属维度分两套（2D 维度不是 3D 的换皮）。
 * 纯数据、不依赖 three，供 ObstacleVisual 与单测共用。
 */
export interface ObstaclePalette {
  /** 低栏（致命） */
  readonly lowBar: number;
  /** 立柱（致命） */
  readonly pillar: number;
  /** 铁架 / 护栏（减速，不致命） */
  readonly slow: number;
  /** 断崖洞口 */
  readonly gap: number;
  /** 断崖警示边（致命） */
  readonly gapEdge: number;
}

/** 3D 维度：体积感着色 + 自发光，暖色霓虹 */
export const OBSTACLE_PALETTE_3D: ObstaclePalette = {
  lowBar: 0xff8a3d,
  pillar: 0xff3b30,
  slow: 0xffd166,
  gap: 0x05070f,
  gapEdge: 0xff3b30,
};

/** 2D 维度：扁平纸片 + 白色描边，深红 / 墨绿 / 墨黑，在纸面上对比最强 */
export const OBSTACLE_PALETTE_2D: ObstaclePalette = {
  lowBar: 0xc1121f,
  pillar: 0x780000,
  slow: 0x1f6f5c,
  gap: 0x1b1b1f,
  gapEdge: 0xc1121f,
};

export function obstaclePaletteFor(dimension: '3d' | '2d'): ObstaclePalette {
  return dimension === '2d' ? OBSTACLE_PALETTE_2D : OBSTACLE_PALETTE_3D;
}

import * as THREE from 'three';
import {
  ballPart,
  boxPart,
  cylinderPart,
  diamondPart,
  extrudePart,
  merge,
  PAPER_TONES as T,
  pyramidPart,
  taperPart,
  torusPart,
  trianglePart,
  shade,
  type GeometryPart,
} from '../models/paperKit';
import { createRidgeSilhouette } from './geometry';
import {
  createCollageTexture,
  createPaperGrainTexture,
  createPaperSkyTexture,
} from './surfaceTextures';
import { BACKDROP_LENGTH, type RoadsideElement, type ThemeDefinition } from './types';

/**
 * 纸雕白昼（唯一主题）：受光的哑光卡纸，双面可见。
 * 多色零件通过顶点色烘焙进同一个几何体 → 每种元素仍只需一次实例化绘制。
 * 2026-12-19 第十六批画风升级：
 * - 路侧 / 近景资产库大幅扩容：5 种树（绿树 / 樱花 / 松 / 柏 / 枫）+ 多种建筑（小屋 / 联排小楼 /
 *   谷仓 + 筒仓 / 风车 / 灯塔 / 水井 / 花车）+ 拱门 / 热气球 / 旗杆 / 彩旗 / 集市箱，全部多层纸雕细节；
 * - 前景新增灌木 / 岩石 / 向日葵；
 * - 远景改为 6 层纸雕山景（雪线远山 / 蓝绿山脉 / 缓丘 / 尖顶树线 / 近丘 / 草坡），层次与色彩更丰富。
 */
const PAPER_MATERIAL = new THREE.MeshStandardMaterial({
  color: 0xffffff,
  vertexColors: true,
  map: createPaperGrainTexture(),
  side: THREE.DoubleSide,
  roughness: 0.93,
  metalness: 0,
});

function paperCraft(parts: readonly GeometryPart[]): RoadsideElement {
  return { geometry: merge(parts), material: PAPER_MATERIAL };
}

const STONE = 0x9a8a70;
const STONE_DARK = 0x7b6c56;
const STONE_LIGHT = 0xb5a58a;
const WOOD = 0x8d6a4f;
const WOOD_DARK = 0x6f5840;
const BRICK = 0xb06b52;
const WALL_CREAM = 0xf6e9cc;
const WALL_PEACH = 0xf7dcb8;
const ROOF_RED = 0xc4482e;
const ROOF_DARK = 0x993723;
const ROOF_NAVY = 0x35597f;

/** 两坡人字屋顶：三角截面在 YZ 平面、沿 x 方向挤出宽度 width（底面在 y，屋脊高 rise） */
function gableRoof(
  width: number,
  depth: number,
  rise: number,
  x: number,
  y: number,
  z: number,
  color: number,
  overhang = 0,
): GeometryPart {
  const points: ReadonlyArray<readonly [number, number]> = [
    [-depth / 2 - overhang, 0],
    [depth / 2 + overhang, 0],
    [0, rise],
  ];
  return extrudePart(points, width, x, y, z, color, [0, Math.PI / 2, 0]);
}

/** 由三角波叠加而成的起伏山脊 */
function hills(seed: number, segments: number, min: number, max: number): THREE.BufferGeometry {
  const phase = seed * 0.7;
  return createRidgeSilhouette(BACKDROP_LENGTH, segments, -3, (t) => {
    const peak = (k: number, p: number): number =>
      1 - Math.pow(Math.abs(Math.sin(Math.PI * k * t + p)), 0.72);
    const main = peak(2, phase) * 0.52 + peak(3, phase * 1.3) * 0.28 + peak(5, phase * 2.1) * 0.14;
    const jag = peak(13, phase * 3.1) * 0.06;
    return min + (max - min) * Math.min(1, main * 0.95 + jag);
  });
}

/** 尖峰雪线远山：更高更陡的三角峰 + 细碎锯齿 */
function alpineRidge(
  seed: number,
  segments: number,
  min: number,
  max: number,
): THREE.BufferGeometry {
  const phase = seed * 0.9;
  return createRidgeSilhouette(BACKDROP_LENGTH, segments, -3, (t) => {
    const peak = (k: number, p: number): number =>
      Math.pow(0.5 + 0.5 * Math.cos(Math.PI * k * t + p), 2.2);
    const main = peak(2, phase) * 0.46 + peak(3, phase * 1.4) * 0.3 + peak(5, phase * 0.6) * 0.18;
    const jag = peak(17, phase * 2.3) * 0.12;
    return min + (max - min) * Math.min(1, main * 0.92 + jag);
  });
}

/** 树线剪影：缓丘上叠一排清晰尖顶小树（整数频率，跨层无缝） */
function treeLine(seed: number, segments: number, min: number, max: number): THREE.BufferGeometry {
  const phase = seed * 0.9;
  return createRidgeSilhouette(BACKDROP_LENGTH, segments, -3, (t) => {
    const wave = 0.5 + 0.5 * Math.sin(Math.PI * 2 * 2 * t + phase);
    const p = (((t * 26 + phase * 0.5) % 1) + 1) % 1;
    const tree = 1 - Math.abs(p - 0.5) * 2;
    const sharp = Math.pow(tree, 1.35);
    const p2 = (((t * 14 + phase * 0.8 + 0.3) % 1) + 1) % 1;
    const big = Math.pow(1 - Math.abs(p2 - 0.5) * 2, 1.5);
    return min + (max - min) * (wave * 0.34 + sharp * 0.32 + big * 0.34);
  });
}

/* ================================================================
 * 路侧建筑与景物
 * ================================================================ */

/** 纸雕拱门：石座花坛 + 折面朱红立柱 + 奶油腰带 + 杏黄横梁 + 藏青门匾 + 双挂灯 + 金顶饰 */
const arch = paperCraft([
  // 底座花坛与矮花
  boxPart(0.8, 0.28, 0.8, -1.42, 0.14, 0, STONE),
  boxPart(0.8, 0.28, 0.8, 1.42, 0.14, 0, STONE),
  boxPart(0.66, 0.1, 0.66, -1.42, 0.33, 0, T.cream),
  boxPart(0.66, 0.1, 0.66, 1.42, 0.33, 0, T.cream),
  ballPart(0.17, 0, -1.62, 0.46, -0.26, 0x5f9e6e, [1, 0.8, 1]),
  ballPart(0.13, 0, -1.42, 0.44, -0.3, 0xf4a6b8),
  ballPart(0.11, 0, -1.22, 0.42, -0.26, 0xfff3f6),
  ballPart(0.17, 0, 1.62, 0.46, -0.26, 0x5f9e6e, [1, 0.8, 1]),
  ballPart(0.13, 0, 1.42, 0.44, -0.3, 0xf2b544),
  ballPart(0.11, 0, 1.22, 0.42, -0.26, 0xf4a6b8),
  // 折面立柱
  taperPart(0.42, 0.42, 0.3, 0.3, 2.95, -1.42, 1.85, 0, T.red),
  taperPart(0.42, 0.42, 0.3, 0.3, 2.95, 1.42, 1.85, 0, T.red),
  boxPart(0.44, 0.12, 0.44, -1.42, 0.88, 0, T.cream),
  boxPart(0.44, 0.12, 0.44, 1.42, 0.88, 0, T.cream),
  boxPart(0.42, 0.12, 0.42, -1.42, 2.62, 0, T.cream),
  boxPart(0.42, 0.12, 0.42, 1.42, 2.62, 0, T.cream),
  boxPart(0.36, 0.1, 0.36, -1.42, 1.72, 0, 0xe8a23f),
  boxPart(0.36, 0.1, 0.36, 1.42, 1.72, 0, 0xe8a23f),
  // 横梁 + 挑檐 + 金顶饰
  boxPart(3.72, 0.36, 0.48, 0, 3.48, 0, T.amber),
  boxPart(4.24, 0.14, 0.56, 0, 3.74, 0, 0x9e3523),
  boxPart(4.4, 0.08, 0.62, 0, 3.86, 0, T.amber),
  pyramidPart(0.32, 0.32, 0.28, -2.1, 3.9, 0, 0xf2b544),
  pyramidPart(0.32, 0.32, 0.28, 2.1, 3.9, 0, 0xf2b544),
  ballPart(0.1, 0, -2.1, 4.26, 0, T.red),
  ballPart(0.1, 0, 2.1, 4.26, 0, T.red),
  // 门匾（正反两面）
  boxPart(1.16, 0.5, 0.16, 0, 3.48, 0.25, T.navy),
  boxPart(1.16, 0.5, 0.16, 0, 3.48, -0.25, T.navy),
  boxPart(1.3, 0.1, 0.2, 0, 3.76, 0.25, T.cream),
  boxPart(1.3, 0.1, 0.2, 0, 3.76, -0.25, T.cream),
  diamondPart(0.4, 0.4, 0.06, 0, 3.48, 0.34, T.cream),
  diamondPart(0.4, 0.4, 0.06, 0, 3.48, -0.34, T.cream),
  diamondPart(0.2, 0.2, 0.07, 0, 3.48, 0.37, T.red),
  diamondPart(0.2, 0.2, 0.07, 0, 3.48, -0.37, T.red),
  // 挂灯（两侧，带金芯）
  ...[-0.82, 0.82].flatMap((x): GeometryPart[] => [
    boxPart(0.06, 0.36, 0.06, x, 3.2, 0, WOOD_DARK),
    cylinderPart(0.17, 0.13, 0.34, 6, x, 2.82, 0, T.red),
    boxPart(0.22, 0.05, 0.22, x, 2.8, 0, T.cream),
    ballPart(0.09, 0, x, 2.99, -0.08, T.amber),
    ballPart(0.09, 0, x, 2.99, 0.08, T.amber),
    boxPart(0.05, 0.18, 0.05, x, 2.58, 0, T.amber),
  ]),
]);

/** 通用树干 + 根部（纸雕小树墩） */
function trunkParts(
  height: number,
  bottomR: number,
  topR: number,
  color: number,
  baseY = 0,
): GeometryPart[] {
  return [
    cylinderPart(bottomR * 1.7, bottomR * 1.15, 0.22, 7, 0, baseY, 0, color),
    cylinderPart(bottomR * 1.15, bottomR * 0.9, 0.24, 7, 0, baseY + 0.2, 0, color),
    cylinderPart(bottomR * 0.9, topR, height, 7, 0, baseY + 0.42, 0, color),
    diamondPart(0.2, 0.28, 0.08, 0.05, baseY + 0.75, bottomR * 0.78, shade(color, 0.78)),
  ];
}

/** 圆形纸树：粗树干 + 六团层叠绿冠 + 琥珀小果 + 树顶纸鸟 */
function roundTreeParts(): GeometryPart[] {
  const parts: GeometryPart[] = trunkParts(2.1, 0.32, 0.18, WOOD);
  // 枝桠
  parts.push(
    cylinderPart(0.11, 0.06, 0.95, 5, -0.42, 1.75, 0.05, WOOD, [0.15, 0, 0.62]),
    cylinderPart(0.11, 0.06, 0.9, 5, 0.42, 1.9, -0.05, WOOD, [-0.12, 0, -0.58]),
  );
  // 层叠树冠（后下压暗 → 前上受光）
  parts.push(
    ballPart(1.1, 1, -0.62, 2.42, 0.16, 0x4c8a63),
    ballPart(1.18, 1, 0.68, 2.52, 0.1, 0x57986d),
    ballPart(1.32, 1, 0.02, 2.72, 0, 0x62a06f),
    ballPart(0.98, 1, -0.86, 2.86, -0.16, 0x6eac76),
    ballPart(1.0, 1, 0.86, 2.98, -0.14, 0x7ab77e),
    ballPart(1.06, 1, 0.04, 3.46, 0.06, 0x84bf86),
    ballPart(0.78, 1, -0.1, 4.06, -0.04, 0xa0d396),
    ballPart(0.44, 1, 0.34, 4.46, 0.14, 0xbde29f),
  );
  // 果实
  for (const [x, y, z, c] of [
    [0.95, 2.55, -0.52, T.amber],
    [-0.98, 2.82, 0.42, T.red],
    [0.2, 3.22, -0.92, T.amber],
    [-0.35, 3.95, 0.62, T.red],
    [0.72, 3.7, 0.48, T.amber],
  ] as const) {
    parts.push(ballPart(0.115, 0, x, y, z, c));
  }
  // 树顶纸鸟
  parts.push(
    trianglePart(0.18, 0.16, 0.05, 0.1, 4.86, 0, T.red, [0, 0, -0.35]),
    trianglePart(0.16, 0.14, 0.05, -0.08, 4.84, 0.02, T.navy, [0, 0, 0.3]),
    ballPart(0.05, 0, 0.1, 4.94, 0, T.amber),
  );
  return parts;
}

const treeRound = paperCraft(roundTreeParts());

/** 樱花纸树：深褐弯干 + 粉白层叠花冠 + 垂枝花瓣 */
function blossomParts(): GeometryPart[] {
  const parts: GeometryPart[] = [
    cylinderPart(0.5, 0.32, 0.24, 7, 0, 0, 0, 0x6f4d3c),
    cylinderPart(0.3, 0.24, 0.8, 7, 0, 0.2, 0, 0x7a5544),
    cylinderPart(0.24, 0.16, 1.25, 7, -0.14, 0.92, 0.04, 0x7a5544, [0.08, 0, 0.2]),
    cylinderPart(0.12, 0.06, 0.95, 5, 0.48, 1.72, 0.08, 0x6f4d3c, [-0.1, 0, -0.66]),
    cylinderPart(0.12, 0.06, 0.9, 5, -0.58, 1.62, -0.06, 0x6f4d3c, [0.1, 0, 0.6]),
    // 花冠：暗玫瑰底 → 粉 → 浅粉 → 粉白高光
    ballPart(1.12, 1, 0.56, 2.42, 0.18, 0xd96d92),
    ballPart(1.08, 1, -0.62, 2.52, 0.12, 0xe37fa0),
    ballPart(1.28, 1, -0.02, 2.72, 0, 0xea87a8),
    ballPart(0.94, 1, 0.86, 2.84, -0.12, 0xf19ab4),
    ballPart(0.98, 1, -0.84, 2.92, -0.1, 0xf4a6bc),
    ballPart(1.04, 1, 0.02, 3.42, 0.04, 0xf6b4c6),
    ballPart(0.76, 1, -0.08, 3.98, -0.04, 0xfbd0da),
    ballPart(0.42, 1, 0.34, 4.34, 0.12, 0xffe8ee),
    // 花簇小亮点
    diamondPart(0.22, 0.22, 0.08, 0.78, 3.2, -0.6, 0xfff3f6),
    diamondPart(0.18, 0.18, 0.08, -0.72, 2.7, -0.68, 0xfff3f6),
    diamondPart(0.2, 0.2, 0.08, 0.18, 2.2, 0.92, 0xffe8ee),
    diamondPart(0.16, 0.16, 0.07, -0.34, 3.32, -0.85, 0xffe8ee),
    // 垂枝上的小灯笼
    boxPart(0.04, 0.32, 0.04, 0.4, 2.08, -0.86, WOOD_DARK, [0, 0, 0.1]),
    cylinderPart(0.1, 0.08, 0.2, 6, 0.4, 1.78, -0.86, T.red),
    boxPart(0.13, 0.04, 0.13, 0.4, 1.77, -0.86, T.cream),
  ];
  return parts;
}

const blossom = paperCraft(blossomParts());

/** 松树：层叠五层折面针叶塔 + 棕干 + 金顶星 */
function pineParts(): GeometryPart[] {
  const parts: GeometryPart[] = [
    cylinderPart(0.62, 0.4, 0.22, 6, 0, 0, 0, WOOD),
    cylinderPart(0.3, 0.16, 1.85, 6, 0, 0.18, 0, WOOD),
  ];
  const tiers: ReadonlyArray<readonly [number, number, number, number, number]> = [
    [1.32, 1.05, 1.18, 0x3f7f63, 0],
    [1.12, 1.0, 1.86, 0x4a8c6c, 1],
    [0.92, 0.94, 2.52, 0x569a75, 2],
    [0.72, 0.86, 3.14, 0x66aa80, 3],
    [0.5, 0.78, 3.72, 0x7dbc8e, 4],
  ];
  for (const [radius, height, baseY, color] of tiers) {
    parts.push(cylinderPart(radius, 0, height, 8, 0, baseY, 0, color));
    // 每层下沿的受光折边
    parts.push(cylinderPart(radius * 0.94, radius * 0.82, 0.1, 8, 0, baseY, 0, shade(color, 1.12)));
  }
  parts.push(
    ballPart(0.12, 0, 0, 4.64, 0, T.amber),
    ballPart(0.08, 0, 0, 4.78, 0, 0xfff1b8),
    diamondPart(0.16, 0.18, 0.05, 0.12, 4.52, 0.42, T.red),
  );
  return parts;
}

const pine = paperCraft(pineParts());

/** 柏树（细高柱形）：七节折面椭圆塔 + 深绿渐变 + 小果 */
function cypressParts(): GeometryPart[] {
  const parts: GeometryPart[] = [
    cylinderPart(0.48, 0.34, 0.18, 7, 0, 0, 0, WOOD),
    cylinderPart(0.24, 0.16, 0.95, 6, 0, 0.15, 0, WOOD),
  ];
  const colors = [0x3f7f5f, 0x478b68, 0x52996f, 0x5fa676, 0x6eb57f, 0x7fc38a, 0x92d096];
  for (let i = 0; i < 7; i += 1) {
    const t = i / 6;
    const y = 0.85 + i * 0.44;
    const rx = 0.72 * Math.sin(Math.PI * (0.18 + t * 0.7)) + 0.08;
    parts.push(ballPart(rx, 0, 0, y + 0.22, 0, colors[i] ?? 0x5fa676, [1, 1.45, 1]));
  }
  parts.push(
    ballPart(0.12, 0, 0.42, 2.5, -0.28, T.amber),
    ballPart(0.1, 0, -0.38, 3.2, 0.24, T.red),
    ballPart(0.1, 0, 0.28, 3.78, 0.3, T.amber),
  );
  return parts;
}

const cypress = paperCraft(cypressParts());

/** 枫树：秋色纸树（朱红 → 橙 → 金 → 浅黄层叠树冠） */
function mapleParts(): GeometryPart[] {
  const parts: GeometryPart[] = trunkParts(1.95, 0.3, 0.17, 0x7a5540);
  parts.push(
    cylinderPart(0.1, 0.05, 0.85, 5, -0.4, 1.6, 0.04, 0x7a5540, [0.14, 0, 0.6]),
    cylinderPart(0.1, 0.05, 0.8, 5, 0.4, 1.75, -0.04, 0x7a5540, [-0.12, 0, -0.56]),
    ballPart(1.06, 1, -0.58, 2.3, 0.16, 0xc9542e),
    ballPart(1.12, 1, 0.64, 2.38, 0.1, 0xd66033),
    ballPart(1.26, 1, 0.02, 2.58, 0, 0xe0703a),
    ballPart(0.94, 1, -0.82, 2.72, -0.14, 0xeb8542),
    ballPart(0.96, 1, 0.82, 2.86, -0.12, 0xf0934a),
    ballPart(1.0, 1, 0.02, 3.3, 0.05, 0xf5a852),
    ballPart(0.72, 1, -0.08, 3.86, -0.04, 0xf9c168),
    ballPart(0.4, 1, 0.32, 4.22, 0.12, 0xffdf8f),
    // 树底落叶
    diamondPart(0.22, 0.16, 0.05, 0.85, 0.06, -0.6, 0xe0703a, [0, 0.4, 0.1]),
    diamondPart(0.2, 0.14, 0.05, -0.7, 0.06, -0.75, 0xf0934a, [0, -0.3, -0.08]),
    diamondPart(0.18, 0.14, 0.05, 0.2, 0.06, 0.85, 0xf9c168, [0, 0.2, 0.06]),
  );
  return parts;
}

const maple = paperCraft(mapleParts());

/** 带框小窗（朝向 ±z：face = -1 正面朝 -z，+1 朝 +z） */
function windowZ(
  x: number,
  y: number,
  z: number,
  face: 1 | -1,
  w: number,
  h: number,
  frame: number,
  glass: number,
): GeometryPart[] {
  const d = 0.07 * face;
  return [
    boxPart(w + 0.14, h + 0.14, 0.08, x, y, z + d * 0.6, frame),
    boxPart(w, h, 0.07, x, y, z + d, glass),
    boxPart(0.06, h, 0.09, x, y, z + d * 1.2, frame),
    boxPart(w, 0.06, 0.09, x, y, z + d * 1.2, frame),
    boxPart(w + 0.24, 0.1, 0.14, x, y - h / 2 - 0.06, z + d * 1.3, WOOD),
  ];
}

/** 带框小窗（朝向 ±x：face = -1 朝 -x，+1 朝 +x） */
function windowX(
  x: number,
  y: number,
  z: number,
  face: 1 | -1,
  w: number,
  h: number,
  frame: number,
  glass: number,
): GeometryPart[] {
  const d = 0.07 * face;
  return [
    boxPart(0.08, h + 0.14, w + 0.14, x + d * 0.6, y, z, frame),
    boxPart(0.07, h, w, x + d, y, z, glass),
    boxPart(0.09, h, 0.06, x + d * 1.2, y, z, frame),
    boxPart(0.09, 0.06, w, x + d * 1.2, y, z, frame),
    boxPart(0.14, 0.1, w + 0.24, x + d * 1.3, y - h / 2 - 0.06, z, WOOD),
  ];
}

/** 窗下花箱（朝 ±z） */
function flowerBoxZ(x: number, y: number, z: number, face: 1 | -1): GeometryPart[] {
  const zz = z + face * 0.14;
  return [
    boxPart(0.64, 0.14, 0.18, x, y, zz, WOOD),
    ballPart(0.1, 0, x - 0.2, y + 0.12, zz, 0xe98aa8),
    ballPart(0.09, 0, x, y + 0.14, zz, 0xfff3f6),
    ballPart(0.1, 0, x + 0.2, y + 0.12, zz, T.amber),
    ballPart(0.08, 0, x - 0.1, y + 0.15, zz + face * 0.02, 0x5f9e6e, [1, 0.7, 1]),
  ];
}

/** 纸雕小屋 v2：石基 + 奶油半木构墙体 + 两坡红瓦顶 + 烟囱炊烟 + 四向门窗花箱 + 门灯 */
function cottageParts(): GeometryPart[] {
  const parts: GeometryPart[] = [
    // 石基与墙体
    boxPart(3.16, 0.26, 2.5, 0, 0.13, 0, STONE),
    boxPart(3.0, 0.12, 2.34, 0, 0.3, 0, STONE_LIGHT),
    boxPart(2.86, 1.78, 2.2, 0, 1.19, 0, WALL_CREAM),
    // 四角木立柱
    boxPart(0.14, 1.78, 0.14, -1.38, 1.19, -1.06, WOOD),
    boxPart(0.14, 1.78, 0.14, 1.38, 1.19, -1.06, WOOD),
    boxPart(0.14, 1.78, 0.14, -1.38, 1.19, 1.06, WOOD),
    boxPart(0.14, 1.78, 0.14, 1.38, 1.19, 1.06, WOOD),
    // 上下横梁（±z 与 ±x 面）
    boxPart(2.86, 0.12, 0.08, 0, 2.02, -1.1, WOOD),
    boxPart(2.86, 0.12, 0.08, 0, 2.02, 1.1, WOOD),
    boxPart(0.08, 0.12, 2.2, -1.43, 2.02, 0, WOOD),
    boxPart(0.08, 0.12, 2.2, 1.43, 2.02, 0, WOOD),
    boxPart(2.86, 0.1, 0.08, 0, 0.38, -1.1, WOOD),
    boxPart(2.86, 0.1, 0.08, 0, 0.38, 1.1, WOOD),
    // 斜撑
    boxPart(0.8, 0.08, 0.07, -0.92, 1.5, -1.11, WOOD, [0, 0, 0.62]),
    boxPart(0.8, 0.08, 0.07, 0.92, 1.5, -1.11, WOOD, [0, 0, -0.62]),
    boxPart(0.74, 0.08, 0.07, 0, 1.78, 1.12, WOOD, [0, 0, 0.06]),
    // 屋顶 + 屋脊 + 檐板
    gableRoof(3.36, 2.76, 1.16, 0, 2.08, 0, ROOF_RED),
    boxPart(3.42, 0.12, 0.18, 0, 3.24, 0, ROOF_DARK),
    boxPart(3.42, 0.1, 0.14, 0, 2.08, -1.38, WALL_CREAM),
    boxPart(3.42, 0.1, 0.14, 0, 2.08, 1.38, WALL_CREAM),
    // 山墙圆窗（正反）
    torusPart(0.2, 0.3, 5, 12, 0, 2.72, -1.14, WALL_CREAM),
    cylinderPart(0.17, 0.17, 0.07, 8, 0, 2.72, -1.12, T.navy, [Math.PI / 2, 0, 0]),
    torusPart(0.2, 0.3, 5, 12, 0, 2.72, 1.14, WALL_CREAM),
    cylinderPart(0.17, 0.17, 0.07, 8, 0, 2.72, 1.1, T.navy, [Math.PI / 2, 0, 0]),
    // 烟囱 + 炊烟
    boxPart(0.38, 1.36, 0.38, 0.78, 3.1, -0.34, BRICK),
    boxPart(0.48, 0.12, 0.48, 0.78, 3.84, -0.34, STONE_LIGHT),
    ballPart(0.17, 0, 0.88, 4.12, -0.36, 0xfff8ec),
    ballPart(0.13, 0, 1.12, 4.42, -0.42, 0xfff8ec),
    ballPart(0.09, 0, 1.02, 4.68, -0.36, 0xfff8ec),
  ];
  // 正门（-z 面，偏左）与门罩、门灯
  parts.push(
    boxPart(0.74, 1.12, 0.12, -0.62, 0.9, -1.12, WOOD),
    boxPart(0.56, 0.98, 0.1, -0.62, 0.85, -1.15, T.navy),
    boxPart(0.1, 0.1, 0.08, -0.42, 0.85, -1.22, T.amber),
    boxPart(1.0, 0.12, 0.34, -0.62, 1.62, -1.2, T.red, [0.16, 0, 0]),
    boxPart(1.02, 0.06, 0.36, -0.62, 1.6, -1.22, T.cream, [0.16, 0, 0]),
    boxPart(0.06, 0.28, 0.06, -1.28, 1.44, -1.16, WOOD_DARK),
    cylinderPart(0.11, 0.09, 0.22, 6, -1.28, 1.2, -1.16, T.amber),
    boxPart(0.14, 0.04, 0.14, -1.28, 1.19, -1.16, WOOD_DARK),
  );
  // 正面窗（-z 右侧）+ 花箱
  parts.push(...windowZ(0.62, 1.28, -1.1, -1, 0.56, 0.6, WALL_CREAM, T.amber));
  parts.push(...flowerBoxZ(0.62, 0.94, -1.1, -1));
  // 背面窗（+z）+ 花箱 + 后门
  parts.push(...windowZ(-0.66, 1.28, 1.1, 1, 0.56, 0.6, WALL_CREAM, T.amber));
  parts.push(...flowerBoxZ(-0.66, 0.94, 1.1, 1));
  parts.push(
    boxPart(0.68, 1.02, 0.12, 0.66, 0.86, 1.12, WOOD),
    boxPart(0.52, 0.9, 0.1, 0.66, 0.82, 1.15, 0x2f5d8a),
    boxPart(0.08, 0.08, 0.08, 0.86, 0.82, 1.22, T.amber),
  );
  // 两侧窗（±x，朝赛道方向也能看到）+ 花箱
  parts.push(...windowX(-1.43, 1.26, 0.25, -1, 0.6, 0.6, WALL_CREAM, T.amber));
  parts.push(...windowX(1.43, 1.26, -0.25, 1, 0.6, 0.6, WALL_CREAM, T.amber));
  parts.push(
    boxPart(0.18, 0.14, 0.64, -1.52, 0.86, 0.25, WOOD),
    ballPart(0.1, 0, -1.56, 0.98, 0.1, 0xf4a6b8),
    ballPart(0.09, 0, -1.56, 1.0, 0.28, 0xfff3f6),
    ballPart(0.1, 0, -1.56, 0.98, 0.44, T.amber),
    boxPart(0.18, 0.14, 0.64, 1.52, 0.86, -0.25, WOOD),
    ballPart(0.1, 0, 1.56, 0.98, -0.1, T.amber),
    ballPart(0.09, 0, 1.56, 1.0, -0.28, 0xe98aa8),
    ballPart(0.1, 0, 1.56, 0.98, -0.44, 0xfff3f6),
  );
  return parts;
}

const cottage = paperCraft(cottageParts());

/** 纸雕联排小楼（两层商铺）：桃色墙体 + 藏青屋顶 + 阁楼老虎窗 + 条纹遮阳篷 + 阳台花箱 */
function townhouseParts(): GeometryPart[] {
  const parts: GeometryPart[] = [
    boxPart(3.2, 0.3, 2.56, 0, 0.15, 0, STONE),
    boxPart(2.94, 3.26, 2.3, 0, 1.9, 0, WALL_PEACH),
    // 楼层腰线
    boxPart(3.04, 0.14, 2.4, 0, 1.98, 0, WALL_CREAM),
    boxPart(3.08, 0.1, 2.44, 0, 0.44, 0, T.navy),
    // 四角立柱
    boxPart(0.16, 3.26, 0.16, -1.42, 1.9, -1.1, WALL_CREAM),
    boxPart(0.16, 3.26, 0.16, 1.42, 1.9, -1.1, WALL_CREAM),
    boxPart(0.16, 3.26, 0.16, -1.42, 1.9, 1.1, WALL_CREAM),
    boxPart(0.16, 3.26, 0.16, 1.42, 1.9, 1.1, WALL_CREAM),
    // 屋顶 + 檐口 + 屋脊
    gableRoof(3.44, 2.84, 1.02, 0, 3.52, 0, ROOF_NAVY),
    boxPart(3.5, 0.12, 0.2, 0, 4.54, 0, 0x274666),
    boxPart(3.5, 0.12, 0.16, 0, 3.52, -1.42, WALL_CREAM),
    boxPart(3.5, 0.12, 0.16, 0, 3.52, 1.42, WALL_CREAM),
    // 阁楼老虎窗（正面 -z）
    boxPart(0.86, 0.66, 0.5, 0, 3.92, -1.06, WALL_CREAM),
    gableRoof(0.98, 0.66, 0.38, 0, 4.24, -1.06, ROOF_NAVY),
    ...windowZ(0, 3.94, -1.3, -1, 0.4, 0.4, WALL_CREAM, T.amber),
    // 烟囱
    boxPart(0.4, 1.3, 0.4, -0.92, 4.42, 0.36, BRICK),
    boxPart(0.5, 0.12, 0.5, -0.92, 5.12, 0.36, STONE_LIGHT),
    ballPart(0.16, 0, -0.98, 5.4, 0.38, 0xfff8ec),
    ballPart(0.12, 0, -1.16, 5.68, 0.44, 0xfff8ec),
  ];
  // 二层窗（正反面各两扇，带窗台花箱）
  for (const x of [-0.74, 0.74]) {
    parts.push(...windowZ(x, 2.72, -1.15, -1, 0.54, 0.66, WALL_CREAM, T.amber));
    parts.push(...flowerBoxZ(x, 2.36, -1.15, -1));
    parts.push(...windowZ(-x, 2.72, 1.15, 1, 0.54, 0.66, WALL_CREAM, T.amber));
    parts.push(...flowerBoxZ(-x, 2.36, 1.15, 1));
  }
  // 一层商铺橱窗（-z）+ 条纹遮阳篷
  parts.push(
    ...windowZ(0.78, 1.22, -1.15, -1, 0.86, 0.82, WALL_CREAM, 0x9fd0dc),
    boxPart(1.2, 0.16, 0.5, 0.78, 1.86, -1.34, T.red, [0.34, 0, 0]),
    boxPart(1.2, 0.06, 0.52, 0.78, 1.84, -1.36, T.cream, [0.34, 0, 0]),
    boxPart(1.2, 0.14, 0.46, 0.78, 1.44, -1.36, T.cream),
    // 商铺门
    boxPart(0.62, 1.28, 0.1, -0.74, 0.9, -1.17, T.navy),
    boxPart(0.62, 0.36, 0.12, -0.74, 1.2, -1.18, 0x9fd0dc),
    boxPart(0.08, 0.1, 0.08, -0.52, 0.86, -1.24, T.amber),
  );
  // 店招（门上方小旗板）
  parts.push(
    boxPart(0.86, 0.34, 0.1, -0.74, 1.94, -1.26, T.navy),
    diamondPart(0.24, 0.24, 0.06, -0.74, 1.94, -1.32, T.amber),
    boxPart(0.06, 0.22, 0.06, -1.1, 2.12, -1.24, WOOD_DARK),
    boxPart(0.06, 0.22, 0.06, -0.38, 2.12, -1.24, WOOD_DARK),
  );
  // ±x 侧面窗（每侧两层各两扇）
  for (const xFace of [-1, 1] as const) {
    const x = xFace * 1.48;
    parts.push(...windowX(x, 2.66, xFace * 0.42, xFace, 0.52, 0.62, WALL_CREAM, T.amber));
    parts.push(...windowX(x, 2.66, -xFace * 0.42, xFace, 0.52, 0.62, WALL_CREAM, T.amber));
    parts.push(...windowX(x, 1.24, xFace * 0.42, xFace, 0.52, 0.62, WALL_CREAM, T.amber));
    parts.push(...windowX(x, 1.24, -xFace * 0.42, xFace, 0.52, 0.62, WALL_CREAM, T.amber));
  }
  // 背面阳台（+z）
  parts.push(
    boxPart(1.9, 0.12, 0.52, 0, 2.06, 1.34, WOOD),
    boxPart(1.9, 0.08, 0.08, 0, 2.72, 1.6, WOOD),
    boxPart(0.08, 0.66, 0.08, -0.92, 2.4, 1.6, WOOD),
    boxPart(0.08, 0.66, 0.08, 0.92, 2.4, 1.6, WOOD),
    boxPart(0.06, 0.6, 0.06, -0.46, 2.4, 1.6, WOOD),
    boxPart(0.06, 0.6, 0.06, 0, 2.4, 1.6, WOOD),
    boxPart(0.06, 0.6, 0.06, 0.46, 2.4, 1.6, WOOD),
    ballPart(0.12, 0, -0.62, 2.22, 1.38, 0x5f9e6e),
    ballPart(0.11, 0, -0.62, 2.3, 1.4, 0xf4a6b8),
    ballPart(0.11, 0, 0.58, 2.3, 1.4, T.amber),
  );
  return parts;
}

const townhouse = paperCraft(townhouseParts());

/** 纸雕谷仓 + 筒仓：朱红木墙 + 白边人字顶 + X 形大门 + 干草捆 + 圆顶筒仓 */
function barnParts(): GeometryPart[] {
  const parts: GeometryPart[] = [
    boxPart(3.5, 0.26, 2.7, -0.5, 0.13, 0, STONE),
    boxPart(3.2, 2.06, 2.42, -0.5, 1.29, 0, 0xb84230),
    // 白色包角与腰线
    boxPart(0.16, 2.06, 0.16, -2.02, 1.29, -1.13, WALL_CREAM),
    boxPart(0.16, 2.06, 0.16, 1.02, 1.29, -1.13, WALL_CREAM),
    boxPart(0.16, 2.06, 0.16, -2.02, 1.29, 1.13, WALL_CREAM),
    boxPart(0.16, 2.06, 0.16, 1.02, 1.29, 1.13, WALL_CREAM),
    boxPart(3.2, 0.14, 0.1, -0.5, 1.24, -1.18, WALL_CREAM),
    boxPart(3.2, 0.14, 0.1, -0.5, 1.24, 1.18, WALL_CREAM),
    // 谷仓折线屋顶（高人字顶）
    gableRoof(3.64, 3.0, 1.56, -0.5, 2.32, 0, 0x9e3a2a),
    boxPart(3.72, 0.12, 0.2, -0.5, 3.86, 0, WALL_CREAM),
    // 正面 X 形大门（-z）
    boxPart(1.56, 1.62, 0.12, -0.5, 1.06, -1.24, 0xd5553c),
    boxPart(0.12, 1.66, 0.14, -1.28, 1.06, -1.26, WALL_CREAM),
    boxPart(0.12, 1.66, 0.14, 0.28, 1.06, -1.26, WALL_CREAM),
    boxPart(1.56, 0.12, 0.14, -0.5, 1.84, -1.26, WALL_CREAM),
    boxPart(1.56, 0.12, 0.14, -0.5, 0.28, -1.26, WALL_CREAM),
    boxPart(0.1, 0.1, 0.08, -0.86, 1.06, -1.3, WALL_CREAM),
    boxPart(1.9, 0.1, 0.08, -0.5, 1.06, -1.25, WALL_CREAM, [0, 0, 0.66]),
    boxPart(1.9, 0.1, 0.08, -0.5, 1.06, -1.25, WALL_CREAM, [0, 0, -0.66]),
    // 阁楼窗 + 滑轮
    boxPart(0.66, 0.5, 0.1, -0.5, 2.82, -1.2, WALL_CREAM),
    boxPart(0.5, 0.34, 0.1, -0.5, 2.82, -1.22, T.navy),
    boxPart(0.06, 0.5, 0.06, -0.5, 2.46, -1.3, WOOD_DARK),
    // 干草捆
    boxPart(0.92, 0.54, 0.62, 0.82, 0.53, -1.56, 0xe8c56a),
    boxPart(0.92, 0.54, 0.62, 0.02, 0.53, -1.6, 0xd9b45a),
    boxPart(0.08, 0.56, 0.64, 0.6, 0.53, -1.56, T.red),
    boxPart(0.08, 0.56, 0.64, 0.92, 0.53, -1.56, T.red),
    // 筒仓（右侧独立圆柱 + 圆顶）
    cylinderPart(0.6, 0.56, 3.1, 10, 1.9, 0.1, 0.55, 0xe8dcc2),
    cylinderPart(0.62, 0.62, 0.18, 10, 1.9, 0.1, 0.55, STONE),
    cylinderPart(0.6, 0.6, 0.14, 10, 1.9, 1.42, 0.55, T.red),
    cylinderPart(0.6, 0.6, 0.14, 10, 1.9, 2.56, 0.55, T.red),
    cylinderPart(0.68, 0, 0.66, 10, 1.9, 3.2, 0.55, ROOF_NAVY),
    ballPart(0.1, 0, 1.9, 3.94, 0.55, T.amber),
    // 筒仓门
    boxPart(0.4, 0.72, 0.1, 1.5, 0.56, -0.02, WOOD_DARK, [0, 0.55, 0]),
  ];
  // 背面窗
  parts.push(...windowZ(-0.5, 2.86, 1.18, 1, 0.56, 0.44, WALL_CREAM, T.navy));
  return parts;
}

const barn = paperCraft(barnParts());

/** 纸风车 v2：石座 + 折面塔身 + 观景木廊 + 格栅风叶 + 朱红帽 + 小旗 */
function windmillParts(): GeometryPart[] {
  const parts: GeometryPart[] = [
    cylinderPart(1.12, 1.02, 0.34, 8, 0, 0, 0, STONE),
    cylinderPart(0.98, 0.86, 0.16, 8, 0, 0.32, 0, STONE_LIGHT),
    cylinderPart(0.86, 0.56, 3.0, 8, 0, 0.46, 0, 0xf3e7cc),
    cylinderPart(0.85, 0.82, 0.16, 8, 0, 1.58, 0, T.navy),
    cylinderPart(0.74, 0.7, 0.16, 8, 0, 2.72, 0, T.red),
    cylinderPart(0.66, 0.6, 0.14, 8, 0, 3.42, 0, WOOD),
    cylinderPart(0.62, 0, 0.86, 8, 0, 3.56, 0, ROOF_RED),
    ballPart(0.12, 0, 0, 4.48, 0, T.amber),
    boxPart(0.04, 0.56, 0.04, 0, 4.66, 0, WOOD_DARK),
    trianglePart(0.34, 0.24, 0.04, 0.19, 4.96, 0, T.red),
    // 门与窗
    boxPart(0.52, 1.04, 0.14, 0, 1.02, -0.84, WOOD_DARK),
    boxPart(0.4, 0.92, 0.12, 0, 0.98, -0.88, T.navy),
    boxPart(0.07, 0.07, 0.06, 0.12, 0.98, -0.95, T.amber),
    boxPart(0.64, 0.14, 0.18, 0, 1.58, -0.86, WALL_CREAM),
    ...windowZ(0, 2.12, -0.72, -1, 0.34, 0.42, WALL_CREAM, T.amber),
    // 观景木廊 + 栏杆
    cylinderPart(1.06, 1.06, 0.12, 8, 0, 2.34, 0, WOOD),
    torusPart(0.98, 0.08, 5, 16, 0, 2.78, 0, WOOD_DARK, [Math.PI / 2, 0, 0]),
    // 风叶（朝 -z，8 片叶瓣 + 横档）
    cylinderPart(0.2, 0.2, 0.44, 8, 0, 2.86, -0.56, WOOD_DARK, [Math.PI / 2, 0, 0]),
    cylinderPart(0.12, 0.12, 0.5, 8, 0, 2.86, -0.66, T.amber, [Math.PI / 2, 0, 0]),
  ];
  for (let i = 0; i < 8; i += 1) {
    parts.push(
      boxPart(0.07, 0.44, 0.07, Math.cos((i / 8) * Math.PI * 2) * 1.0, 2.46, Math.sin((i / 8) * Math.PI * 2) * 1.0, WOOD_DARK),
    );
  }
  for (let i = 0; i < 4; i += 1) {
    const angle = (i * Math.PI) / 2 + Math.PI / 4;
    const cx = Math.cos(angle);
    const cy = Math.sin(angle);
    const arm = 0.86;
    const fx = cx * arm;
    const fy = 2.86 + cy * arm;
    const sail = i % 2 === 0 ? T.amber : 0xe7824a;
    const rot: readonly [number, number, number] = [0, 0, angle - Math.PI / 2];
    parts.push(
      boxPart(0.13, 1.86, 0.1, fx, fy, -0.62, WOOD_DARK, rot),
      boxPart(0.48, 1.32, 0.06, fx + Math.cos(angle + Math.PI / 2) * 0.22, fy + Math.sin(angle + Math.PI / 2) * 0.22, -0.66, sail, rot),
      boxPart(0.56, 0.08, 0.1, cx * 0.5 + Math.cos(angle + Math.PI / 2) * 0.22, 2.86 + cy * 0.5 + Math.sin(angle + Math.PI / 2) * 0.22, -0.7, WALL_CREAM, rot),
      boxPart(0.56, 0.08, 0.1, cx * 0.92 + Math.cos(angle + Math.PI / 2) * 0.22, 2.86 + cy * 0.92 + Math.sin(angle + Math.PI / 2) * 0.22, -0.7, WALL_CREAM, rot),
      boxPart(0.56, 0.08, 0.1, cx * 1.34 + Math.cos(angle + Math.PI / 2) * 0.22, 2.86 + cy * 1.34 + Math.sin(angle + Math.PI / 2) * 0.22, -0.7, WALL_CREAM, rot),
    );
  }
  return parts;
}

const windmill = paperCraft(windmillParts());

/** 纸灯塔 v2：礁石 + 奶油塔身 + 双朱红腰线 + 观景台栏杆 + 发光灯室 + 朱红尖顶 + 守塔小屋 */
function lighthouseParts(): GeometryPart[] {
  const parts: GeometryPart[] = [
    // 礁石基座
    ballPart(1.2, 0, 0.2, 0.08, 0.2, STONE_DARK, [1.2, 0.4, 1.1]),
    ballPart(0.8, 0, -0.72, 0.14, 0.35, STONE, [1.1, 0.5, 1]),
    ballPart(0.65, 0, 0.82, 0.12, -0.4, STONE, [1, 0.46, 1]),
    // 塔身与腰线
    cylinderPart(1.14, 0.98, 0.34, 8, 0, 0, 0, STONE),
    cylinderPart(0.9, 0.58, 3.1, 8, 0, 0.3, 0, 0xf5ead2),
    cylinderPart(0.87, 0.82, 0.26, 8, 0, 0.88, 0, T.red),
    cylinderPart(0.75, 0.7, 0.26, 8, 0, 2.06, 0, T.red),
    // 门与窗
    boxPart(0.44, 0.76, 0.14, 0, 0.84, -0.88, T.navy),
    boxPart(0.54, 0.12, 0.18, 0, 1.22, -0.9, WALL_CREAM),
    boxPart(0.08, 0.08, 0.08, 0.14, 0.9, -0.97, T.amber),
    ...windowZ(0, 2.3, -0.66, -1, 0.28, 0.4, WALL_CREAM, T.amber),
    ...[0, 1, 2, 3].map((i) => {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      return cylinderPart(0.14, 0.12, 0.24, 6, Math.cos(a) * 0.8, 0.55, Math.sin(a) * 0.8, STONE_LIGHT);
    }),
    // 观景台 + 栏杆
    cylinderPart(0.98, 0.98, 0.16, 8, 0, 3.32, 0, WOOD_DARK),
    torusPart(0.9, 0.08, 5, 18, 0, 3.86, 0, WOOD_DARK, [Math.PI / 2, 0, 0]),
    // 灯室底座 + 发光玻璃 + 竖棂
    cylinderPart(0.54, 0.54, 0.14, 8, 0, 3.48, 0, WOOD_DARK),
    cylinderPart(0.46, 0.46, 0.52, 8, 0, 3.62, 0, 0xfff0b0),
    cylinderPart(0.48, 0.48, 0.08, 8, 0, 3.88, 0, T.amber),
    // 屋顶 + 尖顶 + 风向标 + 小旗
    cylinderPart(0.72, 0, 0.74, 8, 0, 4.02, 0, ROOF_RED),
    ballPart(0.13, 0, 0, 4.84, 0, T.amber),
    boxPart(0.05, 0.5, 0.05, 0, 4.98, 0, WOOD_DARK),
    trianglePart(0.36, 0.24, 0.05, 0.2, 5.3, 0, T.red),
    // 守塔小屋
    boxPart(1.3, 1.1, 1.1, 1.62, 0.62, 0.55, WALL_CREAM),
    gableRoof(1.52, 1.32, 0.58, 1.62, 1.17, 0.55, ROOF_NAVY),
    boxPart(0.36, 0.54, 0.1, 1.4, 0.56, -0.02, T.navy),
    // 礁石上的小花丛
    ballPart(0.2, 0, -1.18, 0.32, -0.1, 0x5f9e6e, [1, 0.7, 1]),
    ballPart(0.11, 0, -1.24, 0.46, -0.2, 0xf4a6b8),
    ballPart(0.1, 0, -1.02, 0.42, 0.0, T.amber),
  ];
  for (let i = 0; i < 8; i += 1) {
    const angle = (i / 8) * Math.PI * 2;
    parts.push(
      boxPart(0.07, 0.44, 0.07, Math.cos(angle) * 0.9, 3.64, Math.sin(angle) * 0.9, WOOD_DARK),
    );
  }
  // 灯室竖棂（四向）
  parts.push(
    boxPart(0.06, 0.54, 0.06, -0.45, 3.88, 0, WOOD_DARK),
    boxPart(0.06, 0.54, 0.06, 0.45, 3.88, 0, WOOD_DARK),
    boxPart(0.06, 0.54, 0.06, 0, 3.88, 0.45, WOOD_DARK),
    boxPart(0.06, 0.54, 0.06, 0, 3.88, -0.45, WOOD_DARK),
  );
  return parts;
}

const lighthouse = paperCraft(lighthouseParts());

/** 纸雕热气球 v2：条纹大球囊 + 环带 + 吊索 + 编织吊篮 + 燃烧器 + 顶旗 */
const balloon = paperCraft([
  // 吊篮与沙袋
  boxPart(0.7, 0.46, 0.7, 0, 1.48, 0, 0x8d6a4f),
  boxPart(0.78, 0.08, 0.78, 0, 1.74, 0, T.amber),
  boxPart(0.74, 0.08, 0.74, 0, 1.26, 0, WOOD_DARK),
  boxPart(0.84, 0.06, 0.16, 0, 1.56, 0, WALL_CREAM),
  boxPart(0.16, 0.06, 0.84, 0, 1.56, 0, WALL_CREAM),
  ballPart(0.12, 0, -0.44, 1.42, 0.3, 0xc98b5e),
  ballPart(0.12, 0, 0.44, 1.42, -0.3, 0xc98b5e),
  // 吊索
  boxPart(0.07, 1.3, 0.07, -0.28, 2.35, 0.22, WOOD, [0.14, 0, 0]),
  boxPart(0.07, 1.3, 0.07, 0.28, 2.35, 0.22, WOOD, [0.14, 0, 0]),
  boxPart(0.07, 1.3, 0.07, -0.28, 2.35, -0.22, WOOD, [-0.14, 0, 0]),
  boxPart(0.07, 1.3, 0.07, 0.28, 2.35, -0.22, WOOD, [-0.14, 0, 0]),
  // 球囊：主球 + 经纬带 + 收口 + 燃烧器
  ballPart(1.34, 1, 0, 3.78, 0, T.amber, [1, 1.14, 1]),
  torusPart(1.32, 0.085, 6, 20, 0, 3.78, 0, T.red, [Math.PI / 2, 0, 0]),
  torusPart(1.3, 0.07, 6, 20, 0, 3.78, 0, T.cream, [0, Math.PI / 2, 0]),
  torusPart(1.3, 0.07, 6, 20, 0, 3.78, 0, T.navy, [0, 0, Math.PI / 2]),
  ballPart(0.68, 1, 0, 2.84, 0, T.red, [1, 0.72, 1]),
  cylinderPart(0.52, 0.26, 0.44, 8, 0, 2.42, 0, T.navy),
  cylinderPart(0.26, 0.2, 0.2, 8, 0, 2.22, 0, WOOD_DARK),
  ballPart(0.14, 0, 0, 2.28, 0, 0xffd27a),
  // 顶旗
  boxPart(0.05, 0.44, 0.05, 0, 5.38, 0, WOOD_DARK),
  trianglePart(0.36, 0.26, 0.05, 0.2, 5.66, 0, T.red),
  ballPart(0.09, 0, 0, 5.84, 0, T.amber),
]);

/** 纸旗杆 v2：石座花坛 + 高旗杆 + 三折长旗 + 金顶 */
const flagpole = paperCraft([
  boxPart(0.72, 0.26, 0.72, 0, 0.13, 0, STONE),
  boxPart(0.56, 0.12, 0.56, 0, 0.32, 0, T.cream),
  boxPart(0.48, 0.1, 0.48, 0, 0.43, 0, T.red),
  ballPart(0.18, 0, -0.36, 0.4, -0.26, 0x5f9e6e, [1, 0.8, 1]),
  ballPart(0.12, 0, -0.3, 0.42, -0.34, 0xf4a6b8),
  ballPart(0.12, 0, 0.36, 0.42, -0.28, T.amber),
  cylinderPart(0.08, 0.055, 4.1, 6, 0, 0.44, 0, 0xf3e7cc),
  ballPart(0.12, 0, 0, 4.62, 0, T.amber),
  // 三折旗面（藏青 + 杏黄带）
  boxPart(0.52, 0.9, 0.05, 0.34, 3.92, 0, T.navy, [0, 0.08, 0.05]),
  boxPart(0.52, 0.86, 0.05, 0.84, 3.88, 0.04, T.navy, [0, -0.1, -0.06]),
  boxPart(0.48, 0.8, 0.05, 1.32, 3.86, 0.08, 0x274b74, [0, 0.12, 0.07]),
  boxPart(0.52, 0.22, 0.06, 0.34, 3.92, 0.01, T.amber, [0, 0.08, 0.05]),
  boxPart(0.52, 0.22, 0.06, 0.84, 3.88, 0.05, T.amber, [0, -0.1, -0.06]),
  boxPart(0.48, 0.2, 0.06, 1.32, 3.86, 0.09, T.amber, [0, 0.12, 0.07]),
  // 顶部小旗
  trianglePart(0.24, 0.2, 0.04, 0.14, 4.7, 0, T.red),
]);

/** 彩旗架 v2：两根木杆 + 花篮 + 四段垂绳 + 九面小旗 + 纸灯笼 */
function buntingParts(): GeometryPart[] {
  const parts: GeometryPart[] = [
    boxPart(0.22, 3.7, 0.22, -1.52, 1.85, 0, WOOD),
    boxPart(0.22, 3.7, 0.22, 1.52, 1.85, 0, WOOD),
    boxPart(0.3, 0.12, 0.3, -1.52, 0.06, 0, WOOD_DARK),
    boxPart(0.3, 0.12, 0.3, 1.52, 0.06, 0, WOOD_DARK),
    ballPart(0.13, 0, -1.52, 3.78, 0, T.amber),
    ballPart(0.13, 0, 1.52, 3.78, 0, T.amber),
    // 花篮
    ballPart(0.2, 0, -1.52, 2.9, -0.1, 0x5f9e6e, [1, 0.8, 1]),
    ballPart(0.13, 0, -1.62, 3.04, -0.14, 0xf4a6b8),
    ballPart(0.11, 0, -1.44, 3.02, -0.1, T.amber),
    ballPart(0.2, 0, 1.52, 2.9, -0.1, 0x5f9e6e, [1, 0.8, 1]),
    ballPart(0.13, 0, 1.42, 3.04, -0.14, 0xfff3f6),
    ballPart(0.11, 0, 1.6, 3.02, -0.1, 0xe98aa8),
    // 四段垂绳
    boxPart(1.1, 0.06, 0.06, -1.08, 3.45, 0, WOOD_DARK, [0, 0, -0.16]),
    boxPart(1.1, 0.06, 0.06, -0.36, 3.32, 0, WOOD_DARK),
    boxPart(1.1, 0.06, 0.06, 0.36, 3.32, 0, WOOD_DARK),
    boxPart(1.1, 0.06, 0.06, 1.08, 3.45, 0, WOOD_DARK, [0, 0, 0.16]),
    // 纸灯笼 ×2
    boxPart(0.04, 0.2, 0.04, -0.72, 3.26, 0, WOOD_DARK),
    cylinderPart(0.12, 0.1, 0.22, 6, -0.72, 2.94, 0, T.red),
    boxPart(0.04, 0.2, 0.04, 0.72, 3.26, 0, WOOD_DARK),
    cylinderPart(0.12, 0.1, 0.22, 6, 0.72, 2.94, 0, T.red),
  ];
  const colors = [0xc2452d, 0xf2b544, 0x2f5d8a, 0x2a9d8f, 0xe7824a, 0xe98aa8, 0xfff3df, 0x7fb082, 0xc2452d];
  for (let i = 0; i < 9; i += 1) {
    const x = -1.28 + i * 0.32;
    const droop = Math.pow(Math.abs(x) / 1.52, 1.7) * 0.42;
    const ropeY = 3.45 - droop - Math.abs(x) * 0.06;
    parts.push(trianglePart(0.26, 0.44, 0.05, x, ropeY - 0.44, 0, colors[i] ?? T.amber));
  }
  return parts;
}

const bunting = paperCraft(buntingParts());

/** 集市纸箱堆 v2：四色纸箱 + 木桶 + 一箱水果 + 胶带标签 */
const crates = paperCraft([
  boxPart(1.56, 1.0, 1.52, 0, 0.5, 0, 0xc98b5e),
  boxPart(1.16, 0.86, 1.16, 0.12, 1.44, 0, 0xdba170, [0, 0.36, 0]),
  boxPart(0.76, 0.62, 0.76, -0.1, 2.16, 0.04, 0xc98b5e, [0, 0.84, 0]),
  boxPart(0.64, 0.52, 0.64, 0.9, 0.26, 0.42, 0xb07a52, [0, 0.2, 0]),
  // 胶带
  boxPart(1.59, 0.08, 0.22, 0, 1.0, 0, 0xf2e4c4),
  boxPart(0.22, 0.08, 1.55, 0, 1.0, 0, 0xf2e4c4),
  boxPart(1.18, 0.08, 0.2, 0.12, 1.88, 0, 0xf2e4c4, [0, 0.36, 0]),
  boxPart(0.78, 0.07, 0.18, -0.1, 2.48, 0.04, 0xf2e4c4, [0, 0.84, 0]),
  // 标签
  boxPart(0.36, 0.28, 0.04, -0.36, 0.62, 0.77, 0xfff6e8),
  boxPart(0.13, 0.13, 0.05, -0.36, 0.62, 0.79, T.red),
  boxPart(0.32, 0.24, 0.04, 0.32, 1.48, 0.58, 0xfff6e8, [0, 0.36, 0]),
  diamondPart(0.2, 0.2, 0.05, 0.3, 1.48, 0.6, T.navy, [0, 0.36, 0]),
  // 翻盖
  boxPart(0.38, 0.05, 0.42, -0.44, 2.49, 0.04, 0xdba170, [0, 0.84, 0.24]),
  boxPart(0.38, 0.05, 0.42, 0.22, 2.49, -0.22, 0xdba170, [0, 0.84, -0.24]),
  // 木桶
  cylinderPart(0.36, 0.32, 0.82, 10, -1.0, 0, -0.32, 0xa5744c),
  cylinderPart(0.375, 0.375, 0.07, 10, -1.0, 0.18, -0.32, 0x5c4a38),
  cylinderPart(0.35, 0.35, 0.07, 10, -1.0, 0.6, -0.32, 0x5c4a38),
  // 水果箱（右上）
  boxPart(0.56, 0.24, 0.5, 0.9, 0.93, 0.42, 0xe8c56a, [0, 0.2, 0]),
  ballPart(0.11, 0, 0.76, 1.1, 0.54, 0xf08a3c),
  ballPart(0.11, 0, 0.92, 1.1, 0.48, 0xe25a3c),
  ballPart(0.11, 0, 1.04, 1.1, 0.42, 0xf2b544),
  ballPart(0.1, 0, 0.86, 1.1, 0.36, 0x7fb082),
]);

/** 纸雕水井：石砌井台 + 双木柱 + 红瓦小顶 + 辘轳吊桶 + 花草 */
const well = paperCraft([
  cylinderPart(0.86, 0.8, 0.62, 10, 0, 0, 0, STONE),
  cylinderPart(0.82, 0.78, 0.12, 10, 0, 0.6, 0, STONE_LIGHT),
  cylinderPart(0.62, 0.62, 0.06, 10, 0, 0.62, 0, 0x2f4a5e),
  boxPart(0.18, 2.2, 0.18, -0.78, 1.1, 0, WOOD),
  boxPart(0.18, 2.2, 0.18, 0.78, 1.1, 0, WOOD),
  boxPart(1.9, 0.14, 0.18, 0, 2.2, 0, WOOD_DARK),
  gableRoof(2.1, 1.5, 0.62, 0, 2.24, 0, ROOF_RED),
  cylinderPart(0.11, 0.11, 0.7, 8, 0, 1.74, 0, WOOD_DARK, [0, 0, Math.PI / 2]),
  boxPart(0.05, 0.5, 0.05, 0.05, 1.5, -0.02, 0x5c4a38),
  cylinderPart(0.2, 0.16, 0.26, 8, 0.05, 1.08, -0.02, WOOD),
  cylinderPart(0.17, 0.17, 0.04, 8, 0.05, 1.08, -0.02, 0x2f4a5e),
  // 花草
  ballPart(0.22, 0, -0.82, 0.2, -0.5, 0x5f9e6e, [1, 0.8, 1]),
  ballPart(0.12, 0, -0.88, 0.36, -0.58, 0xf4a6b8),
  ballPart(0.1, 0, -0.7, 0.34, -0.56, T.amber),
  ballPart(0.18, 0, 0.84, 0.16, -0.42, 0x79b386, [1, 0.75, 1]),
  ballPart(0.1, 0, 0.88, 0.28, -0.48, 0xfff3f6),
]);

/** 花车：木轮 + 木车斗 + 条纹花棚 + 满车鲜花与花盆 + 拉杆 */
const flowerCart = paperCraft([
  // 车斗
  boxPart(1.7, 0.52, 0.98, 0, 0.92, 0, 0xb98a5c),
  boxPart(1.78, 0.1, 1.04, 0, 1.2, 0, 0xd9ab78),
  boxPart(1.78, 0.1, 1.04, 0, 0.66, 0, WOOD_DARK),
  boxPart(1.76, 0.06, 1.02, 0, 0.86, 0, WOOD),
  // 车轮 ×2（带辐条）
  torusPart(0.46, 0.14, 6, 14, 0.55, 0.48, -0.56, WOOD_DARK),
  torusPart(0.46, 0.14, 6, 14, -0.55, 0.48, -0.56, WOOD_DARK),
  torusPart(0.46, 0.14, 6, 14, 0.55, 0.48, 0.56, WOOD_DARK),
  torusPart(0.46, 0.14, 6, 14, -0.55, 0.48, 0.56, WOOD_DARK),
  boxPart(0.08, 0.84, 0.1, 0.55, 0.48, -0.58, 0xb98a5c),
  boxPart(0.08, 0.84, 0.1, -0.55, 0.48, -0.58, 0xb98a5c),
  cylinderPart(0.12, 0.12, 1.36, 8, 0, 0.48, -0.58, T.amber, [Math.PI / 2, 0, 0]),
  boxPart(0.08, 0.84, 0.1, 0.55, 0.48, 0.58, 0xb98a5c),
  boxPart(0.08, 0.84, 0.1, -0.55, 0.48, 0.58, 0xb98a5c),
  // 花棚立柱 + 条纹棚顶
  boxPart(0.1, 1.5, 0.1, -0.76, 1.95, -0.4, WOOD),
  boxPart(0.1, 1.5, 0.1, 0.76, 1.95, -0.4, WOOD),
  boxPart(0.1, 1.5, 0.1, -0.76, 1.95, 0.4, WOOD),
  boxPart(0.1, 1.5, 0.1, 0.76, 1.95, 0.4, WOOD),
  boxPart(2.1, 0.12, 1.26, 0, 2.74, 0, T.red),
  boxPart(2.14, 0.08, 1.3, 0, 2.82, 0, T.cream),
  boxPart(0.46, 0.06, 1.3, -0.52, 2.86, 0, T.amber),
  boxPart(0.46, 0.06, 1.3, 0.0, 2.86, 0, T.amber),
  boxPart(0.46, 0.06, 1.3, 0.52, 2.86, 0, T.amber),
  // 花堆：绿叶底 + 多色花球
  ballPart(0.62, 1, -0.36, 1.46, 0, 0x5f9e6e, [1.1, 0.7, 0.9]),
  ballPart(0.58, 1, 0.38, 1.46, 0.04, 0x79b386, [1.1, 0.7, 0.9]),
  ballPart(0.24, 0, -0.55, 1.72, -0.16, 0xf4a6b8),
  ballPart(0.22, 0, -0.2, 1.86, 0.1, 0xfff3f6),
  ballPart(0.24, 0, 0.2, 1.78, -0.14, T.amber),
  ballPart(0.22, 0, 0.56, 1.72, 0.12, 0xe98aa8),
  ballPart(0.2, 0, 0.0, 1.72, 0.28, 0xf2b544),
  ballPart(0.18, 0, -0.38, 1.62, 0.26, 0xa3d19b),
  // 车把
  boxPart(0.9, 0.1, 0.1, 1.2, 0.98, 0.2, WOOD, [0, 0, 0.16]),
  boxPart(0.9, 0.1, 0.1, 1.2, 0.98, -0.2, WOOD, [0, 0, 0.16]),
]);

/* ================================================================
 * 近景低矮元素
 * ================================================================ */

/** 近景 · 花丛：八朵彩色纸花 + 叶片 + 草叶 */
function flowersParts(): GeometryPart[] {
  const parts: GeometryPart[] = [];
  const flowers: ReadonlyArray<readonly [number, number, number, number, number]> = [
    [-0.56, 0.54, 0, 0xf4a6b8, 0.15],
    [-0.24, 0.74, 0.1, 0xfbe0e6, 0.14],
    [0.1, 0.48, -0.08, 0xf2b544, 0.15],
    [0.42, 0.68, 0.06, 0xe98aa8, 0.14],
    [0.7, 0.42, -0.1, 0xfff3f6, 0.13],
    [-0.72, 0.34, 0.12, 0x8ec6e8, 0.12],
    [0.24, 0.9, 0.14, 0xfbe0e6, 0.12],
    [-0.04, 0.62, -0.2, 0xf2b544, 0.12],
  ];
  for (const [x, h, z, color, r] of flowers) {
    parts.push(
      boxPart(0.05, h, 0.05, x, h / 2, z, 0x5f9e6e),
      ballPart(r, 0, x, h + 0.05, z, color, [1, 0.7, 1]),
      ballPart(r * 0.45, 0, x, h + 0.08, z + 0.07, T.amber),
    );
  }
  parts.push(
    diamondPart(0.26, 0.38, 0.04, -0.34, 0.22, 0.1, 0x79b386, [0, 0, 0.7]),
    diamondPart(0.26, 0.38, 0.04, 0.3, 0.18, -0.02, 0x5f9e6e, [0, 0, -0.7]),
    diamondPart(0.22, 0.32, 0.04, 0.54, 0.15, 0.08, 0xa3d19b, [0, 0, -0.5]),
    diamondPart(0.2, 0.3, 0.04, -0.62, 0.14, -0.06, 0x5f9e6e, [0, 0, 0.55]),
    // 草叶
    pyramidPart(0.12, 0.08, 0.5, 0.16, 0, 0.22, 0x4e8a63, [0.2, 0, -0.16]),
    pyramidPart(0.12, 0.08, 0.46, -0.16, 0, -0.16, 0x79b386, [-0.18, 0, 0.2]),
  );
  return parts;
}

const flowers = paperCraft(flowersParts());

/** 近景 · 草丛：九片折纸草叶 + 狗尾草 + 小白花 */
const grass = paperCraft([
  pyramidPart(0.18, 0.13, 0.82, 0, 0, 0, 0x4e8a63),
  pyramidPart(0.16, 0.11, 0.7, -0.24, 0, 0.05, 0x5f9e6e, [0, 0, 0.28]),
  pyramidPart(0.16, 0.11, 0.66, 0.26, 0, -0.04, 0x5f9e6e, [0, 0, -0.3]),
  pyramidPart(0.14, 0.1, 0.58, -0.44, 0, -0.07, 0x7fb98a, [0.18, 0, 0.36]),
  pyramidPart(0.14, 0.1, 0.56, 0.46, 0, 0.08, 0x7fb98a, [-0.18, 0, -0.36]),
  pyramidPart(0.12, 0.09, 0.46, -0.08, 0, -0.16, 0x4e8a63, [0.32, 0, 0.12]),
  pyramidPart(0.12, 0.09, 0.48, 0.12, 0, 0.14, 0x79b386, [-0.32, 0, -0.08]),
  pyramidPart(0.11, 0.09, 0.42, 0.62, 0, -0.02, 0xa3d19b, [-0.12, 0, -0.42]),
  pyramidPart(0.11, 0.09, 0.4, -0.62, 0, 0.02, 0xa3d19b, [0.12, 0, 0.42]),
  // 狗尾草 ×2
  boxPart(0.035, 0.66, 0.035, 0.3, 0.33, 0.16, 0x5f9e6e, [0.12, 0, -0.1]),
  ballPart(0.09, 0, 0.35, 0.7, 0.2, 0xe8c56a, [1, 1.9, 1]),
  boxPart(0.03, 0.5, 0.03, -0.36, 0.25, 0.22, 0x5f9e6e, [-0.14, 0, 0.12]),
  ballPart(0.07, 0, -0.4, 0.54, 0.26, 0xe8c56a, [1, 1.8, 1]),
  // 小白花
  ballPart(0.09, 0, 0.06, 0.32, 0.34, 0xfff6e8),
  ballPart(0.05, 0, 0.06, 0.34, 0.4, T.amber),
]);

/** 近景 · 尖头矮栅栏：六根白色尖木条 + 两道横栏 + 立柱 + 攀爬花 */
function fenceParts(): GeometryPart[] {
  const parts: GeometryPart[] = [
    boxPart(2.4, 0.11, 0.08, 0, 0.52, -0.04, 0xf6ead2),
    boxPart(2.4, 0.11, 0.08, 0, 0.24, -0.04, 0xf6ead2),
    boxPart(0.16, 0.86, 0.16, -1.16, 0.43, 0, WOOD),
    boxPart(0.16, 0.86, 0.16, 1.16, 0.43, 0, WOOD),
    pyramidPart(0.2, 0.2, 0.16, -1.16, 0.86, 0, WOOD),
    pyramidPart(0.2, 0.2, 0.16, 1.16, 0.86, 0, WOOD),
  ];
  for (let i = 0; i < 6; i += 1) {
    const x = -0.9 + i * 0.36;
    const tone = i % 2 === 0 ? 0xfff6e6 : 0xf3e7cc;
    parts.push(
      boxPart(0.17, 0.68, 0.06, x, 0.36, 0, tone),
      trianglePart(0.17, 0.17, 0.06, x, 0.7, 0, tone),
    );
  }
  parts.push(
    // 攀爬花藤（沿右柱）
    ballPart(0.13, 0, 1.16, 0.62, -0.1, 0x5f9e6e, [1, 1.2, 0.8]),
    ballPart(0.12, 0, 1.04, 0.82, -0.08, 0x79b386, [1, 0.9, 0.8]),
    ballPart(0.09, 0, 1.2, 0.74, -0.14, 0xf4a6b8),
    ballPart(0.08, 0, 1.06, 0.94, -0.12, 0xfff3f6),
    ballPart(0.08, 0, 1.24, 0.96, -0.12, T.amber),
  );
  return parts;
}

const fence = paperCraft(fenceParts());

/** 近景 · 蘑菇：五朵高低不同的纸蘑菇（红 / 橙 / 奶油） + 草叶 */
const mushroom = paperCraft([
  cylinderPart(0.15, 0.1, 0.38, 6, 0, 0, 0, 0xf3e7cc),
  ballPart(0.4, 0, 0, 0.38, 0, 0xc2452d, [1, 0.68, 1]),
  diamondPart(0.13, 0.13, 0.06, 0.17, 0.53, 0.18, 0xfff3f6, [0.4, 0, 0]),
  diamondPart(0.12, 0.12, 0.06, -0.2, 0.49, 0.12, 0xfff3f6, [0.3, 0, 0]),
  diamondPart(0.11, 0.11, 0.06, 0.02, 0.57, -0.22, 0xfff3f6, [-0.4, 0, 0]),
  diamondPart(0.09, 0.09, 0.05, -0.14, 0.55, 0.26, 0xfff3f6),
  cylinderPart(0.1, 0.07, 0.26, 6, -0.46, 0, 0.16, 0xf3e7cc),
  ballPart(0.25, 0, -0.46, 0.27, 0.16, 0xe7824a, [1, 0.66, 1]),
  diamondPart(0.09, 0.09, 0.05, -0.4, 0.37, 0.32, 0xfff3f6),
  diamondPart(0.08, 0.08, 0.05, -0.54, 0.35, 0.26, 0xfff3f6),
  cylinderPart(0.08, 0.055, 0.2, 6, 0.4, 0, -0.22, 0xf3e7cc),
  ballPart(0.2, 0, 0.4, 0.21, -0.22, 0xc2452d, [1, 0.64, 1]),
  diamondPart(0.08, 0.08, 0.05, 0.46, 0.3, -0.34, 0xfff3f6),
  diamondPart(0.07, 0.07, 0.05, 0.34, 0.28, -0.36, 0xfff3f6),
  cylinderPart(0.07, 0.05, 0.16, 6, 0.78, 0, 0.34, 0xf3e7cc),
  ballPart(0.16, 0, 0.78, 0.17, 0.34, 0xf2b544, [1, 0.6, 1]),
  cylinderPart(0.06, 0.045, 0.14, 6, -0.84, 0, -0.34, 0xf3e7cc),
  ballPart(0.14, 0, -0.84, 0.14, -0.34, 0xe7824a, [1, 0.6, 1]),
  pyramidPart(0.09, 0.07, 0.26, -0.14, 0, 0.3, 0x79b386, [0, 0, 0.22]),
  pyramidPart(0.09, 0.07, 0.24, 0.12, 0, 0.32, 0x5f9e6e, [0, 0, -0.24]),
  pyramidPart(0.08, 0.06, 0.22, 0.62, 0, -0.1, 0x79b386, [0.1, 0, 0.2]),
]);

/** 近景 · 灌木：四团层叠绿叶 + 红 / 蓝小浆果 + 两朵花 */
const bush = paperCraft([
  ballPart(0.5, 1, -0.34, 0.36, 0.04, 0x4c8a63, [1, 0.85, 1]),
  ballPart(0.54, 1, 0.3, 0.4, -0.02, 0x5a9a6c, [1, 0.86, 1]),
  ballPart(0.62, 1, 0, 0.54, 0, 0x6aaa76, [1.05, 0.86, 1]),
  ballPart(0.42, 1, -0.06, 0.82, 0.06, 0x84bf86, [1, 0.85, 1]),
  ballPart(0.3, 1, 0.44, 0.7, 0.1, 0x9bcf93, [1, 0.85, 1]),
  // 浆果
  ballPart(0.075, 0, 0.22, 0.48, -0.46, T.red),
  ballPart(0.07, 0, 0.44, 0.4, -0.36, T.red),
  ballPart(0.07, 0, -0.34, 0.44, -0.44, 0x4f86b8),
  ballPart(0.065, 0, -0.12, 0.76, -0.34, T.red),
  ballPart(0.065, 0, 0.14, 0.9, -0.28, 0x4f86b8),
  // 花
  ballPart(0.09, 0, -0.5, 0.62, -0.3, 0xf4a6b8),
  ballPart(0.05, 0, -0.5, 0.64, -0.36, T.amber),
  ballPart(0.085, 0, 0.62, 0.48, -0.26, 0xfff3f6),
  ballPart(0.045, 0, 0.62, 0.5, -0.32, T.amber),
  // 根部草叶
  pyramidPart(0.1, 0.08, 0.32, -0.62, 0, 0.12, 0x5f9e6e, [0, 0, 0.3]),
  pyramidPart(0.1, 0.08, 0.28, 0.68, 0, 0.1, 0x79b386, [0, 0, -0.3]),
]);

/** 近景 · 岩石堆：四块折面纸岩 + 苔藓 + 小花草 */
const rocks = paperCraft([
  ballPart(0.56, 0, 0, 0.32, 0, 0x9a8f80, [1.2, 0.72, 1]),
  ballPart(0.38, 0, 0.56, 0.22, 0.14, 0xa89c8a, [1.1, 0.78, 1]),
  ballPart(0.34, 0, -0.5, 0.2, 0.12, 0x8a8072, [1.1, 0.74, 1]),
  ballPart(0.28, 0, 0.14, 0.56, -0.14, 0xb0a492, [1.15, 0.7, 1]),
  ballPart(0.22, 0, -0.22, 0.44, 0.14, 0x7b7366, [1.1, 0.6, 1]),
  // 苔藓
  ballPart(0.3, 0, -0.1, 0.62, 0.02, 0x7fb47a, [1.25, 0.34, 1.05]),
  ballPart(0.2, 0, 0.54, 0.42, 0.16, 0x8fc486, [1.15, 0.36, 1]),
  // 小花 / 草
  ballPart(0.09, 0, -0.7, 0.16, -0.1, 0xf4a6b8),
  ballPart(0.05, 0, -0.7, 0.18, -0.15, T.amber),
  pyramidPart(0.1, 0.08, 0.36, 0.72, 0, -0.06, 0x5f9e6e, [0, 0, -0.28]),
  pyramidPart(0.09, 0.07, 0.3, -0.74, 0, 0.14, 0x79b386, [0, 0, 0.3]),
]);

/** 近景 · 向日葵：三株高低不同的向日葵（大花盘 + 棕芯 + 宽叶） + 草丛 */
function sunflowerParts(): GeometryPart[] {
  const parts: GeometryPart[] = [];
  const heads: ReadonlyArray<readonly [number, number, number, number]> = [
    [-0.36, 1.55, 0.06, 0.34],
    [0.14, 1.98, -0.04, 0.4],
    [0.52, 1.32, 0.1, 0.3],
  ];
  for (const [x, h, z, r] of heads) {
    parts.push(
      cylinderPart(0.045, 0.035, h, 5, x, 0, z, 0x5f9e6e),
      // 叶片（左右各一）
      diamondPart(0.34, 0.46, 0.035, x - 0.26, h * 0.48, z + 0.04, 0x6faa7a, [0.1, 0, 0.7]),
      diamondPart(0.32, 0.44, 0.035, x + 0.26, h * 0.62, z - 0.04, 0x5f9e6e, [-0.08, 0, -0.7]),
      // 花盘：外圈金黄花瓣 + 内圈橙黄 + 深褐花心（正反两面可见）
      ballPart(r, 0, x, h + 0.02, z, 0xf2b544, [1, 1, 0.42]),
      ballPart(r * 0.8, 0, x, h + 0.02, z, 0xf7c94f, [1, 1, 0.5]),
      ballPart(r * 0.5, 0, x, h + 0.02, z, 0x7a4a2a, [1, 1, 0.66], [Math.PI / 2, 0, 0]),
      ballPart(r * 0.2, 0, x, h + 0.02, z - 0.16, 0x5c3520, [1, 1, 0.5]),
    );
  }
  parts.push(
    pyramidPart(0.14, 0.1, 0.5, -0.66, 0, 0.12, 0x4e8a63, [0, 0, 0.26]),
    pyramidPart(0.12, 0.09, 0.42, 0.74, 0, 0.08, 0x79b386, [0, 0, -0.28]),
    pyramidPart(0.1, 0.08, 0.34, -0.06, 0, -0.24, 0x5f9e6e, [0.2, 0, 0.06]),
    ballPart(0.09, 0, 0.32, 0.3, 0.34, 0xfff6e8),
  );
  return parts;
}

const sunflowers = paperCraft(sunflowerParts());

export const PAPER_DAYLIGHT: ThemeDefinition = {
  id: 'paper',
  label: '纸雕白昼',
  palette: {
    background: 0xcfe3ea,
    sky2d: 0xf3ead8,
    fog: 0xf6e7cf,
    fogNear: 48,
    fogFar: 185,
    hemiSky: 0xe2f0ff,
    hemiGround: 0xe0c9a0,
    hemiIntensity: 1.08,
    sunColor: 0xfff0cf,
    sunIntensity: 2.7,
    floorTop: 0xffffff,
    floorSide: 0xb9a98c,
    verge: 0xffffff,
    curb: 0xf6ead2,
    dash: 0x2f5d8a,
    band: 0xd98f63,
    rail: 0xc2452d,
    post: 0x2f5d8a,
  },
  roadside: [
    arch,
    treeRound,
    blossom,
    pine,
    cypress,
    maple,
    cottage,
    townhouse,
    barn,
    windmill,
    lighthouse,
    balloon,
    flagpole,
    bunting,
    crates,
    well,
    flowerCart,
  ],
  foreground: [flowers, grass, fence, mushroom, bush, rocks, sunflowers],
  backdrop: [
    { geometry: alpineRidge(1, 96, 12, 22), color: 0xdbe8ef, opacity: 0.96, offset: 68, parallax: 0.1 },
    { geometry: hills(2, 80, 8, 15), color: 0xb7d4db, opacity: 0.94, offset: 58, parallax: 0.24 },
    { geometry: hills(3, 80, 5.4, 10), color: 0x9dc8ae, opacity: 0.93, offset: 49, parallax: 0.4 },
    { geometry: treeLine(4, 120, 4.2, 8.6), color: 0x7fb18a, opacity: 0.92, offset: 41, parallax: 0.56 },
    { geometry: hills(5, 76, 2.6, 6.0), color: 0x679d74, opacity: 0.9, offset: 34, parallax: 0.72 },
    { geometry: hills(6, 72, 1.0, 2.6), color: 0x568f68, opacity: 0.88, offset: 27, parallax: 0.86 },
  ],
  surface: new THREE.MeshBasicMaterial({
    map: createCollageTexture(),
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  }),
  sky: createPaperSkyTexture(),
};

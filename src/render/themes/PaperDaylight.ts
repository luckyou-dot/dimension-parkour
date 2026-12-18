import * as THREE from 'three';
import { createRidgeSilhouette, mergeParts, type GeometryPart } from './geometry';
import { createCollageTexture, createPaperSkyTexture } from './surfaceTextures';
import { BACKDROP_LENGTH, type RoadsideElement, type ThemeDefinition } from './types';

/**
 * 纸雕白昼（唯一主题）：受光的哑光卡纸，双面可见（剪纸片没有厚度）。
 * 多色零件通过顶点色烘焙进同一个几何体 → 每种元素仍只需一次实例化绘制。
 */
const PAPER_MATERIAL = new THREE.MeshStandardMaterial({
  color: 0xffffff,
  vertexColors: true,
  side: THREE.DoubleSide,
  roughness: 0.95,
  metalness: 0,
});

function paperCraft(parts: readonly GeometryPart[]): RoadsideElement {
  return { geometry: mergeParts(parts), material: PAPER_MATERIAL };
}

/** 圆片（可旋转成十字交叉的两片） */
function disc(radius: number, segments: number, y: number, color: number): GeometryPart[] {
  return [
    { geometry: new THREE.CircleGeometry(radius, segments), position: [0, y, 0], color },
    {
      geometry: new THREE.CircleGeometry(radius, segments),
      position: [0, y, 0],
      rotation: [0, Math.PI / 2, 0],
      color,
    },
  ];
}

/** 起伏的纸山：整数频率的正弦叠加，天然以 1 为周期 */
function hills(seed: number, segments: number, min: number, max: number): THREE.BufferGeometry {
  const phase = seed * 0.7;
  return createRidgeSilhouette(BACKDROP_LENGTH, segments, -3, (t) => {
    const wave = 0.5 + 0.5 * Math.sin(Math.PI * 2 * 2 * t + phase);
    const ripple = 0.5 + 0.5 * Math.sin(Math.PI * 2 * 5 * t + phase * 1.7);
    return min + (max - min) * (wave * 0.7 + ripple * 0.3);
  });
}

/** 树线剪影：低频丘陵上叠一排圆冠小树（整数频率，跨层无缝） */
function treeLine(seed: number, segments: number, min: number, max: number): THREE.BufferGeometry {
  const phase = seed * 0.9;
  return createRidgeSilhouette(BACKDROP_LENGTH, segments, -3, (t) => {
    const wave = 0.5 + 0.5 * Math.sin(Math.PI * 2 * 3 * t + phase);
    const trees = Math.pow(Math.abs(Math.sin(Math.PI * 2 * 9 * t + phase * 2.3)), 0.7);
    return min + (max - min) * (wave * 0.5 + trees * 0.5);
  });
}

/** 纸雕拱门：朱红立柱 + 牛皮纸底座 + 杏黄横梁 + 藏青门匾 + 小三角旗 */
const arch = paperCraft([
  { geometry: new THREE.BoxGeometry(0.34, 3.4, 0.34), position: [-1.35, 1.7, 0], color: 0xc2452d },
  { geometry: new THREE.BoxGeometry(0.34, 3.4, 0.34), position: [1.35, 1.7, 0], color: 0xc2452d },
  { geometry: new THREE.BoxGeometry(0.62, 0.3, 0.62), position: [-1.35, 0.15, 0], color: 0x8d7b5e },
  { geometry: new THREE.BoxGeometry(0.62, 0.3, 0.62), position: [1.35, 0.15, 0], color: 0x8d7b5e },
  { geometry: new THREE.BoxGeometry(3.5, 0.4, 0.4), position: [0, 3.62, 0], color: 0xf2b544 },
  { geometry: new THREE.BoxGeometry(0.86, 0.5, 0.2), position: [0, 2.9, 0], color: 0x2f5d8a },
  {
    geometry: new THREE.ConeGeometry(0.22, 0.42, 3),
    position: [-1.35, 4.02, 0],
    rotation: [0, 0, Math.PI],
    color: 0x2f5d8a,
  },
  {
    geometry: new THREE.ConeGeometry(0.22, 0.42, 3),
    position: [1.35, 4.02, 0],
    rotation: [0, 0, Math.PI],
    color: 0x2f5d8a,
  },
]);

/** 剪纸树：牛皮纸树干 + 十字交叉的层叠圆片（三层绿） */
const tree = paperCraft([
  { geometry: new THREE.BoxGeometry(0.28, 1.7, 0.28), position: [0, 0.85, 0], color: 0x8d6a4f },
  ...disc(1.35, 12, 2.85, 0x5f9e6e),
  ...disc(0.98, 10, 3.62, 0x79b386),
  ...disc(0.62, 8, 4.28, 0xa3d19b),
]);

/** 樱花纸树：为绿色纸山补一抹粉色 */
const blossom = paperCraft([
  { geometry: new THREE.BoxGeometry(0.26, 1.6, 0.26), position: [0, 0.8, 0], color: 0x8d6a4f },
  ...disc(1.22, 12, 2.7, 0xe98aa8),
  ...disc(0.9, 10, 3.42, 0xf4a6b8),
  ...disc(0.56, 8, 4.02, 0xfbe0e6),
  { geometry: new THREE.OctahedronGeometry(0.16, 0), position: [0.55, 3.9, 0], color: 0xfff3f6 },
  { geometry: new THREE.OctahedronGeometry(0.13, 0), position: [-0.62, 3.98, 0.05], color: 0xfff3f6 },
]);

/** 纸箱堆：三个错位叠放的小纸箱 + 封箱胶带 */
const boxes = paperCraft([
  { geometry: new THREE.BoxGeometry(1.5, 1, 1.5), position: [0, 0.5, 0], color: 0xc98b5e },
  { geometry: new THREE.BoxGeometry(1.1, 0.8, 1.1), position: [0.1, 1.4, 0], rotation: [0, 0.4, 0], color: 0xdba170 },
  { geometry: new THREE.BoxGeometry(0.7, 0.6, 0.7), position: [-0.1, 2.1, 0.05], rotation: [0, 0.9, 0], color: 0xc98b5e },
  { geometry: new THREE.BoxGeometry(1.52, 0.07, 0.18), position: [0, 1.0, 0], color: 0xf2e4c4 },
  { geometry: new THREE.BoxGeometry(1.12, 0.07, 0.16), position: [0.1, 1.8, 0], rotation: [0, 0.4, 0], color: 0xf2e4c4 },
]);

/** 纸房子：米白墙体 + 朱红四坡屋顶 + 藏青门 + 杏黄窗 + 牛皮纸烟囱 */
const house = paperCraft([
  { geometry: new THREE.BoxGeometry(2.2, 1.7, 1.7), position: [0, 0.85, 0], color: 0xf3e7cc },
  {
    geometry: new THREE.ConeGeometry(1.86, 1.3, 4),
    position: [0, 2.35, 0],
    rotation: [0, Math.PI / 4, 0],
    scale: [1, 1, 0.86],
    color: 0xc2452d,
  },
  { geometry: new THREE.BoxGeometry(0.5, 0.95, 0.12), position: [-0.3, 0.48, 0.86], color: 0x2f5d8a },
  { geometry: new THREE.BoxGeometry(0.44, 0.44, 0.12), position: [0.62, 1.12, 0.86], color: 0xf2b544 },
  { geometry: new THREE.BoxGeometry(0.3, 0.72, 0.3), position: [0.5, 2.9, -0.24], color: 0x8d7b5e },
]);

/** 纸风车：锥形塔身 + 四片错色风叶 */
const windmill = paperCraft([
  { geometry: new THREE.BoxGeometry(0.92, 0.34, 0.92), position: [0, 0.17, 0], color: 0x8d7b5e },
  { geometry: new THREE.ConeGeometry(0.56, 2.5, 6), position: [0, 1.55, 0], color: 0xf3e7cc },
  { geometry: new THREE.BoxGeometry(0.3, 0.3, 0.34), position: [0, 2.8, 0.14], color: 0xc2452d },
  ...([0, 1, 2, 3] as const).map((i): GeometryPart => {
    const angle = (i * Math.PI) / 2 + Math.PI / 4;
    const arm = 0.92;
    return {
      geometry: new THREE.BoxGeometry(0.24, 1.55, 0.08),
      position: [Math.cos(angle) * arm, 2.8 + Math.sin(angle) * arm, 0.16],
      rotation: [0, 0, angle - Math.PI / 2],
      color: i % 2 === 0 ? 0xf2b544 : 0xe7824a,
    };
  }),
]);

/** 纸旗杆：牛皮纸杆 + 藏青长旗 + 杏黄条纹 */
const flagpole = paperCraft([
  { geometry: new THREE.BoxGeometry(0.52, 0.22, 0.52), position: [0, 0.11, 0], color: 0x8d7b5e },
  { geometry: new THREE.CylinderGeometry(0.06, 0.09, 3.5, 6), position: [0, 1.85, 0], color: 0x8d7b5e },
  { geometry: new THREE.BoxGeometry(1.15, 0.72, 0.06), position: [0.63, 3.16, 0], color: 0x2f5d8a },
  { geometry: new THREE.BoxGeometry(1.15, 0.2, 0.075), position: [0.63, 3.16, 0], color: 0xf2b544 },
]);

/** 纸雕热气球：条纹球囊 + 吊篮 + 绳索 */
const balloon = paperCraft([
  { geometry: new THREE.BoxGeometry(0.6, 0.4, 0.6), position: [0, 1.35, 0], color: 0x8d6a4f },
  { geometry: new THREE.BoxGeometry(0.08, 1.3, 0.08), position: [-0.26, 2.2, 0], color: 0x8d7b5e },
  { geometry: new THREE.BoxGeometry(0.08, 1.3, 0.08), position: [0.26, 2.2, 0], color: 0x8d7b5e },
  { geometry: new THREE.SphereGeometry(0.95, 12, 9), position: [0, 3.35, 0], scale: [1, 1.12, 1], color: 0xf2b544 },
  {
    geometry: new THREE.TorusGeometry(0.94, 0.09, 6, 18),
    position: [0, 3.35, 0],
    rotation: [Math.PI / 2, 0, 0],
    color: 0xc2452d,
  },
  { geometry: new THREE.ConeGeometry(0.36, 0.42, 8), position: [0, 2.42, 0], rotation: [Math.PI, 0, 0], color: 0x2f5d8a },
]);

/** 纸灯塔：奶油塔身 + 朱红条带 + 杏黄灯室 + 朱红顶 */
const lighthouse = paperCraft([
  { geometry: new THREE.BoxGeometry(1.5, 0.3, 1.5), position: [0, 0.15, 0], color: 0x8d7b5e },
  { geometry: new THREE.CylinderGeometry(0.6, 0.78, 2.6, 8), position: [0, 1.6, 0], color: 0xf3e7cc },
  {
    geometry: new THREE.TorusGeometry(0.69, 0.07, 5, 16),
    position: [0, 1.15, 0],
    rotation: [Math.PI / 2, 0, 0],
    color: 0xc2452d,
  },
  {
    geometry: new THREE.TorusGeometry(0.64, 0.07, 5, 16),
    position: [0, 2.2, 0],
    rotation: [Math.PI / 2, 0, 0],
    color: 0xc2452d,
  },
  { geometry: new THREE.CylinderGeometry(0.36, 0.44, 0.5, 8), position: [0, 3.1, 0], color: 0xf2b544 },
  { geometry: new THREE.ConeGeometry(0.52, 0.52, 8), position: [0, 3.6, 0], color: 0xc2452d },
]);

/** 彩旗架：两根木杆之间挂 5 面三角小旗（朱红 / 杏黄 / 藏青 / 青绿轮换） */
const bunting = paperCraft([
  { geometry: new THREE.BoxGeometry(0.12, 3.3, 0.12), position: [-1.3, 1.65, 0], color: 0x8d7b5e },
  { geometry: new THREE.BoxGeometry(0.12, 3.3, 0.12), position: [1.3, 1.65, 0], color: 0x8d7b5e },
  { geometry: new THREE.BoxGeometry(2.7, 0.06, 0.06), position: [0, 3.22, 0], color: 0x8d7b5e },
  ...[-1.02, -0.51, 0, 0.51, 1.02].map((x, i): GeometryPart => ({
    geometry: new THREE.ConeGeometry(0.2, 0.44, 3),
    position: [x, 2.94, 0],
    rotation: [Math.PI, 0, 0],
    color: [0xc2452d, 0xf2b544, 0x2f5d8a, 0x2a9d8f, 0xe7824a][i] ?? 0xf2b544,
  })),
]);

/** 近景 · 花丛：三根细茎 + 三朵错色小花 */
const flowers = paperCraft([
  { geometry: new THREE.BoxGeometry(0.06, 0.5, 0.06), position: [-0.36, 0.25, 0], color: 0x5f9e6e },
  { geometry: new THREE.BoxGeometry(0.06, 0.62, 0.06), position: [0, 0.31, 0.06], color: 0x79b386 },
  { geometry: new THREE.BoxGeometry(0.06, 0.44, 0.06), position: [0.34, 0.22, -0.04], color: 0x5f9e6e },
  ...disc(0.17, 6, 0.56, 0xfbe0e6),
  { geometry: new THREE.OctahedronGeometry(0.14, 0), position: [-0.36, 0.56, 0], color: 0xf4a6b8 },
  { geometry: new THREE.OctahedronGeometry(0.16, 0), position: [0, 0.72, 0.06], color: 0xf2b544 },
  { geometry: new THREE.OctahedronGeometry(0.13, 0), position: [0.34, 0.5, -0.04], color: 0xfff3f6 },
]);

/** 近景 · 草丛：五片深浅不一的锥形草叶 */
const grass = paperCraft([
  { geometry: new THREE.ConeGeometry(0.09, 0.62, 4), position: [0, 0.3, 0], color: 0x5f9e6e },
  {
    geometry: new THREE.ConeGeometry(0.08, 0.52, 4),
    position: [-0.2, 0.25, 0.05],
    rotation: [0, 0, 0.28],
    color: 0x7fb98a,
  },
  {
    geometry: new THREE.ConeGeometry(0.08, 0.48, 4),
    position: [0.22, 0.23, -0.04],
    rotation: [0, 0, -0.3],
    color: 0x5f9e6e,
  },
  {
    geometry: new THREE.ConeGeometry(0.07, 0.42, 4),
    position: [-0.36, 0.2, -0.08],
    rotation: [0.2, 0, 0.36],
    color: 0xa3d19b,
  },
  {
    geometry: new THREE.ConeGeometry(0.07, 0.4, 4),
    position: [0.38, 0.19, 0.08],
    rotation: [-0.2, 0, -0.36],
    color: 0x7fb98a,
  },
]);

/** 近景 · 矮栅栏：三根木桩 + 两道横栏 */
const fence = paperCraft([
  { geometry: new THREE.BoxGeometry(0.11, 0.66, 0.11), position: [-0.7, 0.33, 0], color: 0x8d7b5e },
  { geometry: new THREE.BoxGeometry(0.11, 0.66, 0.11), position: [0, 0.33, 0], color: 0x8d7b5e },
  { geometry: new THREE.BoxGeometry(0.11, 0.66, 0.11), position: [0.7, 0.33, 0], color: 0x8d7b5e },
  { geometry: new THREE.BoxGeometry(1.8, 0.09, 0.06), position: [0, 0.48, 0.05], color: 0xf3e7cc },
  { geometry: new THREE.BoxGeometry(1.8, 0.09, 0.06), position: [0, 0.24, 0.05], color: 0xf3e7cc },
]);

/** 近景 · 蘑菇：奶油菌柄 + 朱红菌盖 + 白点 */
const mushroom = paperCraft([
  { geometry: new THREE.BoxGeometry(0.16, 0.34, 0.16), position: [0, 0.17, 0], color: 0xf3e7cc },
  { geometry: new THREE.SphereGeometry(0.36, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), position: [0, 0.33, 0], scale: [1, 0.72, 1], color: 0xc2452d },
  { geometry: new THREE.OctahedronGeometry(0.07, 0), position: [0.16, 0.5, 0.12], color: 0xfff3f6 },
  { geometry: new THREE.OctahedronGeometry(0.06, 0), position: [-0.18, 0.47, -0.1], color: 0xfff3f6 },
  { geometry: new THREE.OctahedronGeometry(0.055, 0), position: [0.02, 0.56, -0.16], color: 0xfff3f6 },
]);

export const PAPER_DAYLIGHT: ThemeDefinition = {
  id: 'paper',
  label: '纸雕白昼',
  palette: {
    background: 0xcfe3ea,
    sky2d: 0xf3ead8,
    fog: 0xf2e7d2,
    fogNear: 42,
    fogFar: 165,
    hemiSky: 0xfff6e4,
    hemiGround: 0xd8c4a0,
    hemiIntensity: 1.02,
    sunColor: 0xfff1d4,
    sunIntensity: 2.55,
    floorTop: 0xe9dcc3,
    floorSide: 0xb9a98c,
    dash: 0x2f5d8a,
    band: 0xd0b98f,
    rail: 0xc2452d,
    post: 0x2f5d8a,
  },
  roadside: [arch, tree, blossom, boxes, house, windmill, flagpole, balloon, lighthouse, bunting],
  foreground: [flowers, grass, fence, mushroom],
  backdrop: [
    { geometry: hills(1, 48, 11, 19), color: 0xd7e6ec, opacity: 0.95, offset: 62, parallax: 0.14 },
    { geometry: hills(2, 48, 7, 13), color: 0xbcd9d6, opacity: 0.93, offset: 52, parallax: 0.3 },
    { geometry: treeLine(3, 72, 4.6, 8.6), color: 0x9bc5aa, opacity: 0.92, offset: 44, parallax: 0.48 },
    { geometry: hills(4, 56, 2.8, 6.4), color: 0x7fb082, opacity: 0.9, offset: 36, parallax: 0.68 },
    { geometry: hills(5, 48, 0.8, 1.9), color: 0x5e986c, opacity: 0.86, offset: 27, parallax: 0.85 },
  ],
  surface: new THREE.MeshBasicMaterial({
    map: createCollageTexture(),
    transparent: true,
    opacity: 0.75,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  }),
  sky: createPaperSkyTexture(),
};

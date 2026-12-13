import * as THREE from 'three';
import { createRidgeSilhouette, mergeParts } from './geometry';
import { createCollageTexture } from './surfaceTextures';
import { BACKDROP_LENGTH, type ThemeDefinition } from './types';

/** 纸雕白昼：受光的哑光色纸，双面可见（剪纸片没有厚度） */
function paper(color: number): THREE.MeshLambertMaterial {
  return new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide });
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

/** 纸雕拱门：两根立柱 + 横梁，轮廓是门框 */
const arch = mergeParts([
  { geometry: new THREE.BoxGeometry(0.4, 3.2, 0.4), position: [-1.3, 1.6, 0] },
  { geometry: new THREE.BoxGeometry(0.4, 3.2, 0.4), position: [1.3, 1.6, 0] },
  { geometry: new THREE.BoxGeometry(3, 0.4, 0.4), position: [0, 3.4, 0] },
]);

/** 剪纸树：树干 + 两片十字交叉的圆片 */
const tree = mergeParts([
  { geometry: new THREE.BoxGeometry(0.25, 1.6, 0.25), position: [0, 0.8, 0] },
  { geometry: new THREE.CircleGeometry(1.25, 10), position: [0, 2.7, 0] },
  { geometry: new THREE.CircleGeometry(1.25, 10), position: [0, 2.7, 0], rotation: [0, Math.PI / 2, 0] },
]);

/** 纸箱堆：三个错位叠放的小纸箱 */
const boxes = mergeParts([
  { geometry: new THREE.BoxGeometry(1.5, 1, 1.5), position: [0, 0.5, 0] },
  { geometry: new THREE.BoxGeometry(1.1, 0.8, 1.1), position: [0.1, 1.4, 0], rotation: [0, 0.4, 0] },
  { geometry: new THREE.BoxGeometry(0.7, 0.6, 0.7), position: [-0.1, 2.1, 0.05], rotation: [0, 0.9, 0] },
]);

export const PAPER_DAYLIGHT: ThemeDefinition = {
  id: 'paper',
  label: '纸雕白昼',
  palette: {
    background: 0xf3ead8,
    sky2d: 0xf3ead8,
    fog: 0xf3ead8,
    fogNear: 40,
    fogFar: 150,
    hemiSky: 0xffffff,
    hemiGround: 0xe0cfae,
    hemiIntensity: 1.15,
    sunColor: 0xfff1d6,
    sunIntensity: 1.6,
    floorTop: 0xe9dcc3,
    floorSide: 0xb9a98c,
    dash: 0x2f5d8a,
    band: 0xd3c1a0,
    rail: 0xc2452d,
    post: 0x2f5d8a,
  },
  roadside: [
    { geometry: arch, material: paper(0xf2b544) },
    { geometry: tree, material: paper(0x5f9e6e) },
    { geometry: boxes, material: paper(0xc98b5e) },
  ],
  backdrop: [
    { geometry: hills(1, 48, 5, 12), color: 0xdfe9ee, opacity: 0.95, offset: 58, parallax: 0.2 },
    { geometry: hills(2, 48, 3, 8), color: 0xb9d2b0, opacity: 0.9, offset: 44, parallax: 0.45 },
  ],
  surface: new THREE.MeshBasicMaterial({
    map: createCollageTexture(),
    transparent: true,
    opacity: 0.6,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  }),
};

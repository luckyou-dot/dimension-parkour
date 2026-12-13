import * as THREE from 'three';
import { createRidgeSilhouette, mergeParts, tintByHeight } from './geometry';
import { createInkWashTexture } from './surfaceTextures';
import { BACKDROP_LENGTH, type ThemeDefinition } from './types';

/** 水墨宣纸：不受光，靠顶点色做「下浓上淡」的晕染 */
function ink(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
}

function triangle(t: number, frequency: number): number {
  const phase = t * frequency - Math.floor(t * frequency);
  return 1 - Math.abs(2 * phase - 1);
}

/** 远山：整数频率的三角波叠加出尖峰 */
function peaks(seed: number, segments: number, min: number, max: number): THREE.BufferGeometry {
  return createRidgeSilhouette(BACKDROP_LENGTH, segments, -3, (t) => {
    const sharp = triangle(t + seed * 0.13, 3) * 0.6 + triangle(t + seed * 0.29, 7) * 0.4;
    return min + (max - min) * sharp;
  });
}

/** 墨石：压扁的二十面体，棱角分明 */
const rock = tintByHeight(
  mergeParts([
    { geometry: new THREE.IcosahedronGeometry(1.4, 0), position: [0, 0.9, 0], scale: [1.3, 0.85, 1] },
  ]),
  0x16161c,
  0x6b6b74,
);

/** 竹：三根细高竹竿 + 几片斜叶 */
const bamboo = tintByHeight(
  mergeParts([
    { geometry: new THREE.CylinderGeometry(0.07, 0.09, 5.2, 6), position: [-0.3, 2.6, 0], rotation: [0, 0, 0.05] },
    { geometry: new THREE.CylinderGeometry(0.07, 0.09, 6.1, 6), position: [0.05, 3.05, 0.1], rotation: [0.04, 0, -0.03] },
    { geometry: new THREE.CylinderGeometry(0.06, 0.08, 4.4, 6), position: [0.35, 2.2, -0.1], rotation: [-0.05, 0, -0.08] },
    { geometry: new THREE.PlaneGeometry(0.9, 0.22), position: [-0.75, 4.1, 0], rotation: [0, 0, 0.5] },
    { geometry: new THREE.PlaneGeometry(0.8, 0.2), position: [0.6, 5, 0.1], rotation: [0, 0, -0.4] },
    { geometry: new THREE.PlaneGeometry(0.7, 0.18), position: [0.75, 3.3, -0.1], rotation: [0, 0, -0.6] },
  ]),
  0x1e2a24,
  0x8fa196,
);

/** 屏风：薄立板 + 压顶横木 + 两只底脚 */
const screen = tintByHeight(
  mergeParts([
    { geometry: new THREE.BoxGeometry(2.4, 2.6, 0.12), position: [0, 1.5, 0] },
    { geometry: new THREE.BoxGeometry(2.8, 0.16, 0.24), position: [0, 2.88, 0] },
    { geometry: new THREE.BoxGeometry(0.3, 0.2, 0.7), position: [-0.9, 0.1, 0] },
    { geometry: new THREE.BoxGeometry(0.3, 0.2, 0.7), position: [0.9, 0.1, 0] },
  ]),
  0x23232b,
  0xa9a399,
);

export const INK_WASH: ThemeDefinition = {
  id: 'ink',
  label: '水墨宣纸',
  palette: {
    background: 0xe6e1d6,
    sky2d: 0xe6e1d6,
    fog: 0xe6e1d6,
    fogNear: 35,
    fogFar: 130,
    hemiSky: 0xffffff,
    hemiGround: 0xcfc8ba,
    hemiIntensity: 1.2,
    sunColor: 0xffffff,
    sunIntensity: 1.2,
    floorTop: 0xd9d3c6,
    floorSide: 0x8c867a,
    dash: 0x1b1b22,
    band: 0xc4bdae,
    rail: 0x1b1b22,
    post: 0x1b1b22,
  },
  roadside: [
    { geometry: rock, material: ink() },
    { geometry: bamboo, material: ink() },
    { geometry: screen, material: ink() },
  ],
  backdrop: [
    { geometry: peaks(1, 60, 10, 26), color: 0xc9c4b8, opacity: 0.95, offset: 60, parallax: 0.15 },
    { geometry: peaks(2, 60, 7, 18), color: 0xa39e93, opacity: 0.9, offset: 50, parallax: 0.3 },
    { geometry: peaks(3, 60, 3, 9), color: 0x77736b, opacity: 0.85, offset: 42, parallax: 0.5 },
  ],
  surface: new THREE.MeshBasicMaterial({
    map: createInkWashTexture(),
    transparent: true,
    opacity: 0.7,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  }),
};

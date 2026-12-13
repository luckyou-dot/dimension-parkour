import * as THREE from 'three';
import { createRng, randomRange } from '../../core/rng';
import { createSteppedSilhouette, mergeParts } from './geometry';
import { createCreaseTexture } from './surfaceTextures';
import { BACKDROP_LENGTH, type ThemeDefinition } from './types';

/** 霓虹折纸：深色折面 + 自发光棱线（flatShading 保留折纸的硬折面） */
function glow(color: number, emissive: number, emissiveIntensity: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    emissive,
    emissiveIntensity,
    flatShading: true,
    roughness: 0.35,
    metalness: 0.2,
  });
}

function skyline(seed: number, blocks: number, min: number, max: number): THREE.BufferGeometry {
  const rng = createRng(seed);
  return createSteppedSilhouette(BACKDROP_LENGTH, blocks, -3, () => randomRange(rng, min, max));
}

/** 折纸尖塔：四面锥 + 底座 */
const spire = mergeParts([
  { geometry: new THREE.BoxGeometry(1.6, 0.3, 1.6), position: [0, 0.15, 0] },
  { geometry: new THREE.ConeGeometry(1.1, 5.2, 4), position: [0, 2.9, 0], rotation: [0, Math.PI / 4, 0] },
]);

/** 霓虹灯牌：细杆 + 竖直发光牌面 */
const sign = mergeParts([
  { geometry: new THREE.BoxGeometry(0.5, 0.14, 0.5), position: [0, 0.07, 0] },
  { geometry: new THREE.BoxGeometry(0.14, 3.4, 0.14), position: [0, 1.7, 0] },
  { geometry: new THREE.BoxGeometry(1.1, 1.7, 0.16), position: [0, 2.6, 0] },
]);

/** 折纸树：三层错位三棱锥，轮廓是锯齿状折线 */
const tree = mergeParts([
  { geometry: new THREE.CylinderGeometry(0.12, 0.16, 1, 4), position: [0, 0.5, 0] },
  { geometry: new THREE.ConeGeometry(1.35, 1.7, 3), position: [0, 1.85, 0] },
  { geometry: new THREE.ConeGeometry(1, 1.5, 3), position: [0, 2.95, 0], rotation: [0, Math.PI / 3, 0] },
  { geometry: new THREE.ConeGeometry(0.65, 1.3, 3), position: [0, 3.85, 0], rotation: [0, Math.PI / 6, 0] },
]);

export const NEON_ORIGAMI: ThemeDefinition = {
  id: 'neon',
  label: '霓虹折纸',
  palette: {
    background: 0x070b16,
    sky2d: 0x3350b0,
    fog: 0x070b16,
    fogNear: 30,
    fogFar: 110,
    hemiSky: 0x6f8cff,
    hemiGround: 0x101a3a,
    hemiIntensity: 0.9,
    sunColor: 0xbfe9ff,
    sunIntensity: 1.1,
    floorTop: 0x1a2440,
    floorSide: 0x0b1124,
    dash: 0x58e6ff,
    band: 0x2c3d6b,
    rail: 0x3aa0d8,
    post: 0x7af0ff,
  },
  roadside: [
    { geometry: spire, material: glow(0x1a2a7a, 0x2bd9ff, 0.55) },
    { geometry: sign, material: glow(0x241046, 0xff3fa4, 0.9) },
    { geometry: tree, material: glow(0x1d1b5e, 0x8a5cff, 0.6) },
  ],
  backdrop: [
    { geometry: skyline(0x51, 24, 6, 20), color: 0x0e1838, opacity: 0.95, offset: 58, parallax: 0.25 },
    { geometry: skyline(0x52, 32, 4, 14), color: 0x182a66, opacity: 0.9, offset: 46, parallax: 0.5 },
  ],
  surface: new THREE.MeshBasicMaterial({
    map: createCreaseTexture(),
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  }),
};

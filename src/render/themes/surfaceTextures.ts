import * as THREE from 'three';
import { createRng, randomRange } from '../../core/rng';

const SIZE = 512;

/**
 * 路面细节贴图：纯代码写入 RGBA 的 DataTexture（不经过 canvas / DOM，Node 下也能生成）。
 * 所有图案在 u / v 两个方向上都以 1 为周期，贴图可无缝平铺。
 */
function createTexture(paint: (data: Uint8Array, size: number) => void): THREE.DataTexture {
  const data = new Uint8Array(SIZE * SIZE * 4);
  paint(data, SIZE);
  const texture = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** 霓虹折纸：两个方向的折痕把地面分成明暗交替的折面 */
export function createCreaseTexture(): THREE.DataTexture {
  const FOLD_U = 4;
  const FOLD_V = 3;
  const norm = Math.hypot(FOLD_U, FOLD_V);
  const LINE = 0.012;
  return createTexture((data, size) => {
    for (let y = 0; y < size; y += 1) {
      const v = y / size;
      for (let x = 0; x < size; x += 1) {
        const u = x / size;
        const s = FOLD_U * u + FOLD_V * v;
        const d = FOLD_U * u - FOLD_V * v;
        const fs = s - Math.floor(s);
        const fd = d - Math.floor(d);
        const distance = Math.min(Math.min(fs, 1 - fs), Math.min(fd, 1 - fd)) / norm;
        const crease = Math.max(0, 1 - distance / LINE);
        const facet = (Math.floor(s) + Math.floor(d)) % 2 === 0 ? 0.16 : 0.05;
        const index = (y * size + x) * 4;
        data[index] = 40 + crease * 150;
        data[index + 1] = 80 + crease * 150;
        data[index + 2] = 190 + crease * 65;
        data[index + 3] = (facet + crease * 0.6) * 255;
      }
    }
  });
}

/** 纸雕白昼：拼贴纸片的色块与接缝 */
export function createCollageTexture(): THREE.DataTexture {
  const COLS = 4;
  const ROWS = 3;
  const TONES = [
    [246, 239, 222],
    [233, 221, 198],
    [216, 228, 234],
    [240, 226, 205],
  ] as const;
  const SEAM = 0.006;
  return createTexture((data, size) => {
    for (let y = 0; y < size; y += 1) {
      const cv = (y / size) * ROWS;
      const cellY = Math.floor(cv);
      const fv = cv - cellY;
      for (let x = 0; x < size; x += 1) {
        const cu = (x / size) * COLS;
        const cellX = Math.floor(cu);
        const fu = cu - cellX;
        const tone = TONES[(cellX * 7 + cellY * 13) % TONES.length] ?? TONES[0];
        const edge = Math.min(Math.min(fu, 1 - fu) / COLS, Math.min(fv, 1 - fv) / ROWS);
        const seam = Math.max(0, 1 - edge / SEAM);
        const index = (y * size + x) * 4;
        data[index] = tone[0] + (120 - tone[0]) * seam;
        data[index + 1] = tone[1] + (92 - tone[1]) * seam;
        data[index + 2] = tone[2] + (66 - tone[2]) * seam;
        data[index + 3] = (0.32 + seam * 0.5) * 255;
      }
    }
  });
}

/** 水墨宣纸：边缘柔和的墨晕与几道横向笔触 */
export function createInkWashTexture(): THREE.DataTexture {
  const rng = createRng(0x1a2b3c);
  const blobs = Array.from({ length: 9 }, () => ({
    u: rng(),
    v: rng(),
    radius: randomRange(rng, 0.07, 0.2),
    strength: randomRange(rng, 0.25, 0.6),
  }));
  const streaks = Array.from({ length: 3 }, () => ({
    v: rng(),
    width: randomRange(rng, 0.006, 0.014),
    strength: randomRange(rng, 0.15, 0.3),
    frequency: Math.floor(randomRange(rng, 1, 4)),
    phase: rng() * Math.PI * 2,
  }));
  return createTexture((data, size) => {
    for (let y = 0; y < size; y += 1) {
      const v = y / size;
      for (let x = 0; x < size; x += 1) {
        const u = x / size;
        let alpha = 0;
        for (const blob of blobs) {
          let du = Math.abs(u - blob.u);
          du = Math.min(du, 1 - du);
          let dv = Math.abs(v - blob.v);
          dv = Math.min(dv, 1 - dv);
          const k = 1 - Math.hypot(du, dv) / blob.radius;
          if (k > 0) alpha = Math.max(alpha, blob.strength * k * k);
        }
        for (const streak of streaks) {
          let dv = Math.abs(v - streak.v);
          dv = Math.min(dv, 1 - dv);
          const falloff = Math.exp(-(dv * dv) / (streak.width * streak.width));
          const along = 0.55 + 0.45 * Math.sin(Math.PI * 2 * streak.frequency * u + streak.phase);
          alpha = Math.max(alpha, streak.strength * falloff * along);
        }
        const index = (y * size + x) * 4;
        data[index] = 24;
        data[index + 1] = 24;
        data[index + 2] = 30;
        data[index + 3] = alpha * 255;
      }
    }
  });
}

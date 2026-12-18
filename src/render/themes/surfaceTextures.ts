import * as THREE from 'three';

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

/** 纸雕白昼：拼贴纸片的色块与接缝（2026-12-17 画质提升：加入纸纤维噪点与纸片错位的明暗层次） */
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
  // 纸纤维：叠加确定性的细粒度明暗噪点（每个格子的纹理相位不同，避免跨格重复）
  const grain = (x: number, y: number): number => {
    const h = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
    return h - Math.floor(h);
  };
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
        // 每张纸片略有明暗差异 + 纸纤维噪点
        const fiber = (grain(x * 0.9 + cellX * 31.7, y * 0.9 + cellY * 57.3) - 0.5) * 10;
        const sheetShade = ((cellX * 3 + cellY * 5) % 3 - 1) * 3;
        const index = (y * size + x) * 4;
        data[index] = tone[0] + (120 - tone[0]) * seam + fiber + sheetShade;
        data[index + 1] = tone[1] + (92 - tone[1]) * seam + fiber + sheetShade;
        data[index + 2] = tone[2] + (66 - tone[2]) * seam + fiber + sheetShade;
        data[index + 3] = (0.36 + seam * 0.5) * 255;
      }
    }
  });
}

interface CloudPatch {
  u: number;
  /** 从底部（地平线）起算的高度比例 0..1 */
  v: number;
  width: number;
  puff: number;
  /** 遮挡强度 0..1 */
  alpha: number;
}

interface BirdPatch {
  u: number;
  v: number;
  size: number;
}

/** 纸雕白昼天空：四段竖向渐变（深天蓝 → 软青 → 暖米白）+ 带光芒的暖阳 + 带投影的层叠剪纸云 + 远处纸鸟（scene.background 全屏贴图） */
export function createPaperSkyTexture(): THREE.DataTexture {
  const W = 256;
  const H = 256;
  const data = new Uint8Array(W * H * 4);
  const top: readonly [number, number, number] = [80, 146, 204];
  const mid: readonly [number, number, number] = [144, 198, 226];
  const low: readonly [number, number, number] = [206, 228, 231];
  const horizon: readonly [number, number, number] = [252, 241, 220];
  const sunU = 0.73;
  const sunV = 0.3;
  const clouds: readonly CloudPatch[] = [
    { u: 0.16, v: 0.62, width: 0.2, puff: 0.036, alpha: 0.92 },
    { u: 0.5, v: 0.76, width: 0.15, puff: 0.03, alpha: 0.82 },
    { u: 0.88, v: 0.66, width: 0.18, puff: 0.034, alpha: 0.9 },
    { u: 0.34, v: 0.86, width: 0.12, puff: 0.024, alpha: 0.66 },
    { u: 0.68, v: 0.5, width: 0.12, puff: 0.022, alpha: 0.62 },
  ];
  const birds: readonly BirdPatch[] = [
    { u: 0.58, v: 0.46, size: 0.022 },
    { u: 0.63, v: 0.51, size: 0.016 },
    { u: 0.54, v: 0.53, size: 0.014 },
  ];
  const lerp3 = (
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    t: number,
  ): [number, number, number] => {
    const [ar, ag, ab] = a;
    const [br, bg, bb] = b;
    return [ar + (br - ar) * t, ag + (bg - ag) * t, ab + (bb - ab) * t];
  };
  const smooth = (t: number): number => t * t * (3 - 2 * t);
  for (let y = 0; y < H; y += 1) {
    const v = y / (H - 1); // 0 = 底部（地平线）→ 1 = 顶部
    let base: [number, number, number];
    if (v < 0.3) base = lerp3(horizon, low, smooth(v / 0.3));
    else if (v < 0.56) base = lerp3(low, mid, smooth((v - 0.3) / 0.26));
    else base = lerp3(mid, top, smooth((v - 0.56) / 0.44));
    const [br, bg, bb] = base;
    for (let x = 0; x < W; x += 1) {
      const u = x / (W - 1);
      let r = br;
      let g = bg;
      let b = bb;
      // 暖阳光晕 + 放射光芒（12 道细光楔，只加亮）
      const du = (u - sunU) * 1.55;
      const dv = v - sunV;
      const dist = Math.hypot(du, dv);
      const glow = Math.max(0, 1 - dist / 0.46);
      const glow2 = glow * glow;
      const angle = Math.atan2(dv, du);
      const ray = Math.pow(Math.max(0, Math.sin(angle * 12)), 10) * glow * glow;
      r += 62 * glow2 + 38 * glow2 * glow2 + 40 * ray;
      g += 55 * glow2 + 32 * glow2 * glow2 + 34 * ray;
      b += 30 * glow2 + 20 * glow2 * glow2 + 14 * ray;
      const disc = Math.max(0, 1 - dist / 0.075);
      r += 110 * disc;
      g += 102 * disc;
      b += 78 * disc;
      // 层叠剪纸云：先画底部冷灰投影，再画白色云体（带一点奶油色高光）
      for (const cloud of clouds) {
        const cu = (u - cloud.u) / cloud.width;
        const cv = (v - cloud.v) / cloud.puff;
        if (cu < -1.2 || cu > 1.2 || cv < -1.6 || cv > 1.6) continue;
        const shape = (ox: number, oy: number, stretch: number): number => {
          const body = Math.max(0, 1 - Math.hypot(cu - ox, (cv - oy) / 0.62));
          const puffs = [0.42, 0, -0.45].reduce((acc, offset, index) => {
            const px = (cu - ox - offset) / 0.36;
            const py = (cv - oy + 0.12 * index) / 0.8;
            return Math.max(acc, 1 - Math.hypot(px, py));
          }, 0);
          return Math.min(1, Math.max(body, puffs) * 1.55 * stretch);
        };
        // 投影：云体向下偏移一点，用冷蓝灰压暗
        const shadeMask = shape(0, -0.42, 1.0) * cloud.alpha;
        if (shadeMask > 0) {
          r += (120 - r) * shadeMask * 0.4;
          g += (162 - g) * shadeMask * 0.36;
          b += (192 - b) * shadeMask * 0.3;
        }
        const cloudMask = shape(0, 0, 1.0) * cloud.alpha;
        if (cloudMask > 0) {
          r += (255 - r) * cloudMask;
          g += (253 - g) * cloudMask;
          b += (242 - b) * cloudMask;
        }
      }
      // 远处纸鸟：两笔斜线组成的小 "v"
      for (const bird of birds) {
        const bx = u - bird.u;
        const by = v - bird.v;
        if (Math.abs(bx) > bird.size * 1.2 || Math.abs(by) > bird.size * 1.2) continue;
        const wing = Math.abs(by - Math.abs(bx) * 0.62 + bird.size * 0.12);
        if (wing < bird.size * 0.28) {
          r += (86 - r) * 0.62;
          g += (110 - g) * 0.62;
          b += (146 - b) * 0.62;
        }
      }
      const index = (y * W + x) * 4;
      data[index] = Math.max(0, Math.min(255, r));
      data[index + 1] = Math.max(0, Math.min(255, g));
      data[index + 2] = Math.max(0, Math.min(255, b));
      data[index + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

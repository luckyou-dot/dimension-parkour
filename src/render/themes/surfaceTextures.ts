import * as THREE from 'three';
import { createRng } from '../../core/rng';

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

let floorStrataCache: THREE.DataTexture | null = null;

/**
 * 地板侧壁（2D 正交侧视里的地面剖面）的纸层纹理：u = 深度方向（0 顶面 → 1 底部），
 * v = 沿路方向（无缝）。近白灰度乘到 floorSide 颜色上：分出草皮压边、纸土夹层与深色底纸，
 * 让 2D 的地面不再是纯色大色块。
 */
export function createFloorStrataTexture(): THREE.DataTexture {
  if (floorStrataCache !== null) return floorStrataCache;
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  // 纸层剖面：草皮压边 → 浅奶油纸层 → 暖褐纸层 → 深土层，接缝沿 v 方向呈波浪状（周期函数保证无缝）
  const seams: ReadonlyArray<readonly [number, number, number]> = [
    // 基准 u、波长相位、缝深
    [0.18, 0.3, 0.05],
    [0.38, 1.1, 0.06],
    [0.58, 2.0, 0.07],
    [0.78, 0.7, 0.06],
  ];
  const waveAt = (base: number, phase: number, v: number): number =>
    base +
    0.016 * Math.sin(Math.PI * 2 * (v * 2 + phase)) +
    0.008 * Math.sin(Math.PI * 2 * (v * 5 + phase * 1.7));
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / (size - 1);
      let level = 0.95;
      // 顶面草皮压边
      if (u < 0.045) level = 0.7;
      else if (u < 0.085) level = 0.85;
      else {
        // 由深到浅逐层叠放（越往下越深）
        level = 0.94;
        let depth = 0;
        for (const [base, phase, seam] of seams) {
          const su = waveAt(base, phase, v);
          if (u > su) {
            depth += 1;
            level = 0.9 - depth * 0.04;
          }
          // 纸层接缝：一条细深线 + 紧邻的浅色高光（切面感）
          const d = u - su;
          if (d > -seam * 0.5 && d < seam * 0.5) {
            const k = 1 - Math.abs(d) / (seam * 0.5);
            level = d < 0 ? level - 0.1 * k : level + 0.08 * k;
          }
        }
      }
      // 沿 v 周期性的纸纤维与颗粒（无缝）
      const fiber =
        Math.sin(v * Math.PI * 2 * 3 + Math.sin(u * 19) * 1.2) * 0.02 +
        Math.sin(v * Math.PI * 2 * 7 + u * 11) * 0.014 +
        Math.sin(v * Math.PI * 2 * 13 + u * 31 + 0.4) * 0.01;
      // 零星深色小石粒（周期分布）
      const pebV = (((v * 5 + u * 2.7) % 1) + 1) % 1;
      const pebU = (u * 11 + Math.sin(v * Math.PI * 2 * 3) * 0.6) % 1;
      if (u > 0.3 && pebV > 0.47 && pebV < 0.53 && pebU > 0.46 && pebU < 0.54) {
        level -= 0.14;
      }
      const shade = Math.max(0, Math.min(1, level + fiber));
      const value = Math.round(shade * 255);
      const index = (y * size + x) * 4;
      data[index] = value;
      data[index + 1] = value;
      data[index + 2] = value;
      data[index + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  floorStrataCache = texture;
  return texture;
}

let paperGrainCache: THREE.DataTexture | null = null;

/**
 * 纸纤维颗粒贴图（近白灰度，作为 3D 纸雕材质的 map 相乘）：无缝平铺，
 * 给纯色纸面加一点哑光纤维与轻微明暗起伏，避免塑料感。线性空间。
 */
export function createPaperGrainTexture(): THREE.DataTexture {
  if (paperGrainCache !== null) return paperGrainCache;
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      // 多频噪声：细颗粒 + 粗纤维纹（整数频率保证无缝）
      const fx = x / size;
      const fy = y / size;
      const fine = Math.sin(fx * Math.PI * 2 * 37 + fy * Math.PI * 2 * 53) * 43758.5453;
      const fineNoise = fine - Math.floor(fine);
      const fiber =
        Math.sin(fx * Math.PI * 2 * 3 + Math.sin(fy * Math.PI * 2 * 2) * 1.4) * 0.5 + 0.5;
      const value = 236 + (fineNoise - 0.5) * 16 + (fiber - 0.5) * 12;
      const v = Math.max(0, Math.min(255, Math.round(value)));
      const index = (y * size + x) * 4;
      data[index] = v;
      data[index + 1] = v;
      data[index + 2] = v;
      data[index + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.repeat.set(3, 3);
  texture.needsUpdate = true;
  paperGrainCache = texture;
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

interface BirdPatch {
  u: number;
  v: number;
  size: number;
}

interface CloudLobe {
  readonly dx: number;
  readonly dy: number;
  readonly r: number;
}

interface LayeredCloud {
  readonly u: number;
  /** 从底部（地平线）起算的高度比例 0..1 */
  readonly v: number;
  readonly width: number;
  /** 高度与宽度的比例（云越薄 puff 越小） */
  readonly aspect: number;
  readonly lobes: readonly CloudLobe[];
  readonly alpha: number;
  /** 底部投影厚度（局部 y 单位） */
  readonly shadow: number;
}

type RGB = readonly [number, number, number];

const lerpRgb = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

const smooth01 = (t: number): number => t * t * (3 - 2 * t);

const smoothStep = (edge0: number, edge1: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

/**
 * 纸雕白昼天空（2026-12-19 第十六批重绘 · 画风升级）：
 * 512² 多段晴空渐变（深天青 → 晴蓝 → 浅青 → 暖米白天际线）+ 右上方暖阳（同心剪纸光晕 + 长短放射光芒）
 * + 天际线两层卷云带 + 九朵立体层叠剪纸云（冷蓝紫投影 / 亮白顶光 / 暖色底缘）+ 五只纸鸟 + 纸纤维颗粒。
 * 3D 追尾镜头只看见 v ≳ 0.68 的上半部，因此主云朵与太阳都布置在 v 0.68–0.96。
 * scene.background 全屏贴图。
 */
export function createPaperSkyTexture(): THREE.DataTexture {
  const W = 512;
  const H = 512;
  const data = new Uint8Array(W * H * 4);
  const stops: ReadonlyArray<readonly [number, RGB]> = [
    [0.0, [255, 236, 206]],
    [0.34, [255, 232, 202]],
    [0.5, [252, 228, 196]],
    [0.62, [218, 234, 230]],
    [0.7, [162, 215, 238]],
    [0.8, [102, 178, 230]],
    [0.9, [66, 144, 218]],
    [1.0, [42, 108, 194]],
  ];
  const sunU = 0.77;
  const sunV = 0.84;
  const clouds: readonly LayeredCloud[] = [
    {
      u: 0.2,
      v: 0.89,
      width: 0.25,
      aspect: 0.34,
      alpha: 0.97,
      shadow: 0.45,
      lobes: [
        { dx: -0.44, dy: -0.04, r: 0.24 },
        { dx: -0.2, dy: 0.14, r: 0.32 },
        { dx: 0.08, dy: 0.2, r: 0.36 },
        { dx: 0.34, dy: 0.08, r: 0.28 },
        { dx: 0.5, dy: -0.08, r: 0.2 },
        { dx: -0.06, dy: -0.16, r: 0.34 },
      ],
    },
    {
      u: 0.55,
      v: 0.83,
      width: 0.17,
      aspect: 0.36,
      alpha: 0.9,
      shadow: 0.42,
      lobes: [
        { dx: -0.34, dy: -0.06, r: 0.28 },
        { dx: -0.08, dy: 0.14, r: 0.34 },
        { dx: 0.2, dy: 0.06, r: 0.3 },
        { dx: 0.42, dy: -0.08, r: 0.22 },
        { dx: 0.02, dy: -0.16, r: 0.34 },
      ],
    },
    {
      u: 0.86,
      v: 0.91,
      width: 0.21,
      aspect: 0.34,
      alpha: 0.95,
      shadow: 0.44,
      lobes: [
        { dx: -0.42, dy: -0.06, r: 0.23 },
        { dx: -0.14, dy: 0.12, r: 0.31 },
        { dx: 0.16, dy: 0.16, r: 0.32 },
        { dx: 0.42, dy: -0.04, r: 0.24 },
        { dx: 0.0, dy: -0.16, r: 0.33 },
      ],
    },
    {
      u: 0.08,
      v: 0.78,
      width: 0.12,
      aspect: 0.38,
      alpha: 0.72,
      shadow: 0.36,
      lobes: [
        { dx: -0.28, dy: -0.06, r: 0.3 },
        { dx: 0.04, dy: 0.12, r: 0.34 },
        { dx: 0.32, dy: -0.08, r: 0.26 },
      ],
    },
    {
      u: 0.42,
      v: 0.93,
      width: 0.13,
      aspect: 0.38,
      alpha: 0.78,
      shadow: 0.38,
      lobes: [
        { dx: -0.3, dy: -0.06, r: 0.28 },
        { dx: 0.02, dy: 0.1, r: 0.32 },
        { dx: 0.34, dy: -0.1, r: 0.24 },
      ],
    },
    {
      u: 0.68,
      v: 0.74,
      width: 0.14,
      aspect: 0.36,
      alpha: 0.8,
      shadow: 0.36,
      lobes: [
        { dx: -0.3, dy: -0.06, r: 0.28 },
        { dx: 0.02, dy: 0.1, r: 0.32 },
        { dx: 0.34, dy: -0.1, r: 0.24 },
      ],
    },
    {
      u: 0.95,
      v: 0.76,
      width: 0.1,
      aspect: 0.38,
      alpha: 0.66,
      shadow: 0.32,
      lobes: [
        { dx: -0.2, dy: -0.08, r: 0.28 },
        { dx: 0.14, dy: 0.1, r: 0.32 },
        { dx: 0.34, dy: -0.06, r: 0.22 },
      ],
    },
    {
      u: 0.32,
      v: 0.73,
      width: 0.09,
      aspect: 0.4,
      alpha: 0.62,
      shadow: 0.3,
      lobes: [
        { dx: -0.18, dy: -0.08, r: 0.3 },
        { dx: 0.2, dy: -0.04, r: 0.28 },
      ],
    },
    {
      u: 0.6,
      v: 0.96,
      width: 0.1,
      aspect: 0.36,
      alpha: 0.6,
      shadow: 0.3,
      lobes: [
        { dx: -0.24, dy: -0.08, r: 0.28 },
        { dx: 0.04, dy: 0.08, r: 0.32 },
        { dx: 0.3, dy: -0.08, r: 0.24 },
      ],
    },
  ];
  const birds: readonly BirdPatch[] = [
    { u: 0.5, v: 0.79, size: 0.022 },
    { u: 0.56, v: 0.83, size: 0.017 },
    { u: 0.46, v: 0.85, size: 0.014 },
    { u: 0.33, v: 0.81, size: 0.012 },
    { u: 0.38, v: 0.87, size: 0.011 },
  ];
  /** 云形的有符号距离场（> 0 在云内）：圆瓣并集 + 平底矩形托底，底部以下硬切边 */
  const cloudField = (
    cloud: LayeredCloud,
    u: number,
    v: number,
    offsetU: number,
    offsetV: number,
  ): number => {
    const cu = (u - cloud.u - offsetU) / cloud.width;
    const cv = (v - cloud.v - offsetV) / (cloud.width * cloud.aspect);
    if (cv < -0.42 || cv > 1.1 || Math.abs(cu) > 0.95) return -1;
    let field = -1;
    for (const lobe of cloud.lobes) {
      const d = lobe.r - Math.hypot(cu - lobe.dx, cv - lobe.dy);
      if (d > field) field = d;
    }
    // 平底托盘：横向半宽 0.4、纵向从底边到 0.06（把圆瓣底部托成一条平直剪纸边）
    const tray = Math.min(0.4 - Math.abs(cu), cv + 0.42, 0.06 - cv);
    const combined = Math.max(field, tray);
    return Math.min(combined, cv + 0.42);
  };
  /** 天际线卷云带：返回该 u 处的卷云顶高度（分层整数频率，左右无缝） */
  const bankTop = (u: number, base: number, amp: number, phase: number): number =>
    base +
    amp * Math.sin(Math.PI * 2 * (2 * u + phase)) +
    amp * 0.52 * Math.sin(Math.PI * 2 * (5 * u + phase * 1.7)) +
    amp * 0.26 * Math.sin(Math.PI * 2 * (13 * u + phase * 0.6)) +
    amp * 0.16 * Math.abs(Math.sin(Math.PI * 2 * (31 * u + phase * 2.1)));
  for (let y = 0; y < H; y += 1) {
    const v = y / (H - 1); // 0 = 底部（地平线）→ 1 = 顶部
    let lower: RGB = stops[0]?.[1] ?? [255, 236, 206];
    let upper: RGB = stops[stops.length - 1]?.[1] ?? [42, 108, 194];
    let t = 0;
    for (let s = 0; s < stops.length - 1; s += 1) {
      const a = stops[s];
      const b = stops[s + 1];
      if (a === undefined || b === undefined) continue;
      if (v >= a[0] && v <= b[0]) {
        lower = a[1];
        upper = b[1];
        t = smooth01((v - a[0]) / (b[0] - a[0]));
        break;
      }
    }
    const [br, bg, bb] = lerpRgb(lower, upper, t);
    for (let x = 0; x < W; x += 1) {
      const u = x / (W - 1);
      let r = br;
      let g = bg;
      let b = bb;

      // 暖阳：同心剪纸光晕 + 长短交替放射光芒 + 日轮（只加亮）
      const du = (u - sunU) * 1.6;
      const dv = v - sunV;
      const dist = Math.hypot(du, dv);
      if (dist < 0.56) {
        const angle = Math.atan2(dv, du) + Math.PI / 2;
        const sector = Math.floor((angle / Math.PI) * 16);
        const longRay = sector % 2 === 0;
        const rayLen = longRay ? 0.54 : 0.36;
        const wedge = Math.abs(((angle / Math.PI) * 16) % 1 - 0.5) * 2;
        const rayMask =
          (1 - smoothStep(0.08, 0.22, wedge)) * (1 - smoothStep(rayLen * 0.5, rayLen, dist));
        const halo1 = 1 - smoothStep(0.26, 0.4, dist);
        const halo2 = 1 - smoothStep(0.13, 0.21, dist);
        const disc = 1 - smoothStep(0.048, 0.066, dist);
        r += 16 * halo1 + 28 * halo2 + 36 * rayMask + 100 * disc;
        g += 14 * halo1 + 25 * halo2 + 28 * rayMask + 92 * disc;
        b += 8 * halo1 + 14 * halo2 + 10 * rayMask + 60 * disc;
      }

      // 天际线卷云带（两层：远处偏冷、近处暖白）
      const farTop = bankTop(u, 0.615, 0.026, 0.17);
      if (v < farTop && v > 0.52) {
        const m = smoothStep(farTop + 0.006, farTop - 0.008, v) * 0.72;
        r += (232 - r) * m;
        g += (240 - g) * m;
        b += (247 - b) * m;
      }
      const nearTop = bankTop(u, 0.675, 0.03, 0.53);
      if (v < nearTop && v > 0.56) {
        const m = smoothStep(nearTop + 0.005, nearTop - 0.008, v);
        const tone: RGB = [255, 247, 233];
        r += (tone[0] - r) * m;
        g += (tone[1] - g) * m;
        b += (tone[2] - b) * m;
      }

      // 立体层叠剪纸云：先冷蓝紫投影，再云体（上暖白下冷白），再顶部高光与暖色底缘
      for (const cloud of clouds) {
        const field = cloudField(cloud, u, v, 0, 0);
        if (field < -0.1) continue;
        const shadeField = cloudField(cloud, u, v, -0.014, -cloud.shadow * cloud.width * cloud.aspect);
        const shadeMask = smoothStep(-0.02, 0.03, shadeField) * cloud.alpha * 0.5;
        if (shadeMask > 0) {
          r += (124 - r) * shadeMask;
          g += (158 - g) * shadeMask;
          b += (198 - b) * shadeMask;
        }
        const mask = smoothStep(-0.022, 0.016, field) * cloud.alpha;
        if (mask > 0) {
          // 云体明暗：越靠近云顶越亮白；底部带一点冷蓝灰
          const height = cloud.width * cloud.aspect;
          const topness = Math.max(0, Math.min(1, (v - (cloud.v - height * 0.4)) / (height * 0.95)));
          const body = lerpRgb([224, 233, 245], [255, 252, 243], smooth01(topness));
          // 朝向太阳一侧的暖色受光
          const sunSide = Math.max(
            0,
            1 - Math.hypot((u - sunU) * 1.6, v - sunV) / 0.55,
          );
          const lit = lerpRgb(body, [255, 240, 214], sunSide * 0.55);
          r += (lit[0] - r) * mask;
          g += (lit[1] - g) * mask;
          b += (lit[2] - b) * mask;
          // 顶部亮边（向上偏移取云体内部）
          const highField = cloudField(cloud, u, v, 0.01, height * 0.14);
          const highlight = smoothStep(-0.03, 0.06, highField) * 0.62 * mask;
          r += (255 - r) * highlight;
          g += (253 - g) * highlight;
          b += (246 - b) * highlight;
          // 底缘暖色反光
          const lowField = cloudField(cloud, u, v, 0, -height * 0.16);
          const under = smoothStep(0.0, 0.07, field) * (1 - smoothStep(0.0, 0.07, lowField)) * 0.5;
          r += (255 - r) * under;
          g += (234 - g) * under;
          b += (198 - b) * under;
        }
      }

      // 远处纸鸟：两笔斜线组成的小 "v"
      for (const bird of birds) {
        const bx = u - bird.u;
        const by = v - bird.v;
        if (Math.abs(bx) > bird.size * 1.3 || Math.abs(by) > bird.size * 1.3) continue;
        const wing = Math.abs(by - Math.abs(bx) * 0.62 + bird.size * 0.14);
        if (wing < bird.size * 0.26) {
          r += (64 - r) * 0.7;
          g += (92 - g) * 0.7;
          b += (134 - b) * 0.7;
        }
      }

      // 纸纤维颗粒（±2.6）
      const grain =
        (Math.sin(x * 1.7 + y * 2.3) * 43758.5453 % 1) * 2.6 +
        (Math.sin(x * 0.31 - y * 0.47) * 0.5 + 0.5) * -1.4;
      const index = (y * W + x) * 4;
      data[index] = Math.max(0, Math.min(255, r + grain));
      data[index + 1] = Math.max(0, Math.min(255, g + grain));
      data[index + 2] = Math.max(0, Math.min(255, b + grain));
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

let meadowCache: THREE.DataTexture | null = null;
let roadCache: THREE.DataTexture | null = null;
let outerFieldCache: THREE.DataTexture | null = null;

/**
 * 赛道两侧草地贴图（2026-12-19 画风升级）：
 * u = 从赛道内沿到外侧 0..1（对应 10.5m 宽），v = 沿路方向（30m 周期无缝）。
 * 全彩纸雕草坪：内沿压深草边 → 向阳嫩草 → 斑驳主草坪 + 修剪条带 → 外侧深草边；
 * 再叠纸纤维颗粒、纸雕草丛笔触与各色小野花（白 / 鹅黄 / 粉 / 珊瑚 / 天蓝）。
 */
export function createMeadowTexture(): THREE.DataTexture {
  if (meadowCache !== null) return meadowCache;
  const S = 512;
  const data = new Uint8Array(S * S * 4);
  const rng = createRng(0x51a7f00d);
  // 横向色带（u = 0 内沿 → 1 外沿）：纸雕式分层草坪
  const bands: ReadonlyArray<readonly [number, RGB]> = [
    [0.0, [98, 152, 100]],
    [0.05, [112, 168, 106]],
    [0.12, [152, 202, 126]],
    [0.2, [138, 192, 119]],
    [0.48, [130, 186, 114]],
    [0.72, [150, 200, 122]],
    [0.82, [114, 168, 106]],
    [0.92, [100, 154, 102]],
    [1.0, [86, 140, 94]],
  ];
  for (let y = 0; y < S; y += 1) {
    const v = y / (S - 1);
    for (let x = 0; x < S; x += 1) {
      const u = x / (S - 1);
      let lower: RGB = bands[0]?.[1] ?? [130, 186, 114];
      let upper: RGB = bands[bands.length - 1]?.[1] ?? [86, 140, 94];
      let t = 0;
      for (let k = 0; k < bands.length - 1; k += 1) {
        const a = bands[k];
        const b = bands[k + 1];
        if (a === undefined || b === undefined) continue;
        if (u >= a[0] && u <= b[0]) {
          lower = a[1];
          upper = b[1];
          t = (u - a[0]) / (b[0] - a[0]);
          break;
        }
      }
      const base = lerpRgb(lower, upper, t);
      // 修剪条带（沿 u 周期）+ 大块草色斑驳（u / v 整数频率保证 v 方向无缝）
      const stripe = Math.sin(u * Math.PI * 2 * 8 + Math.PI * 0.25) * 2.2;
      const patches =
        Math.sin(Math.PI * 2 * (v * 3 + u * 2 + 0.3)) * 8 +
        Math.sin(Math.PI * 2 * (v * 5 - u * 3 + 0.7)) * 6 +
        Math.sin(Math.PI * 2 * (v * 2 + u * 6 + 1.1)) * 4;
      const fiber = (rng() - 0.5) * 9;
      const shift = stripe + patches + fiber;
      const idx = (y * S + x) * 4;
      data[idx] = Math.max(0, Math.min(255, base[0] + shift));
      data[idx + 1] = Math.max(0, Math.min(255, base[1] + shift * 1.05));
      data[idx + 2] = Math.max(0, Math.min(255, base[2] + shift * 0.7));
      data[idx + 3] = 255;
    }
  }
  const stamp = (cx: number, cy: number, color: RGB, alpha: number): void => {
    const ix = Math.round(cx);
    if (ix < 0 || ix >= S) return;
    const iy = ((Math.round(cy) % S) + S) % S;
    const idx = (iy * S + ix) * 4;
    data[idx] = Math.round(data[idx]! + (color[0] - data[idx]!) * alpha);
    data[idx + 1] = Math.round(data[idx + 1]! + (color[1] - data[idx + 1]!) * alpha);
    data[idx + 2] = Math.round(data[idx + 2]! + (color[2] - data[idx + 2]!) * alpha);
  };
  const blob = (cx: number, cy: number, rx: number, ry: number, color: RGB, alpha: number): void => {
    const ix = Math.ceil(rx);
    const iy = Math.ceil(ry);
    for (let dy = -iy; dy <= iy; dy += 1) {
      for (let dx = -ix; dx <= ix; dx += 1) {
        const d = (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry);
        if (d <= 1) stamp(cx + dx, cy + dy, color, alpha * (1 - d * 0.35));
      }
    }
  };
  // 纸雕草丛笔触：深 / 浅绿小折线（横向略宽于纵向，贴合地面比例）
  for (let i = 0; i < 420; i += 1) {
    const cx = 326 + rng() * 512;
    const cy = rng() * S;
    const dark = rng() < 0.5;
    const tone: RGB = dark ? [74, 128, 86] : [176, 220, 144];
    const alpha = 0.2 + rng() * 0.2;
    blob(cx, cy, 1.6 + rng() * 1.8, 0.8, tone, alpha);
    blob(cx - 1.4, cy - 1.2, 1.1, 0.7, tone, alpha * 0.85);
  }
  // 各色小野花（成簇散布，避开最靠路缘的 0–8px）
  const flowerTones: readonly RGB[] = [
    [255, 249, 235],
    [252, 212, 92],
    [247, 166, 190],
    [238, 116, 98],
    [180, 224, 246],
    [255, 240, 172],
  ];
  for (let c = 0; c < 26; c += 1) {
    const cx = 12 + rng() * (S - 24);
    const cy = rng() * S;
    const tone = flowerTones[Math.floor(rng() * flowerTones.length)] ?? flowerTones[0]!;
    const count = 2 + Math.floor(rng() * 4);
    for (let k = 0; k < count; k += 1) {
      const ox = cx + (rng() - 0.5) * 16;
      const oy = cy + (rng() - 0.5) * 12;
      // 叶片
      blob(ox - 1.6, oy + 0.6, 1.7, 0.8, [88, 142, 90], 0.85);
      // 花瓣圆点 + 暖黄花心
      blob(ox, oy, 2.1, 1.25, tone, 0.95);
      blob(ox, oy, 0.85, 0.55, [250, 176, 74], 0.95);
    }
  }
  const texture = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  meadowCache = texture;
  return texture;
}

/**
 * 路面纸砖贴图（2026-12-19 画风升级）：256² 可无缝平铺（世界约 4m × 4m）。
 * 暖奶油色纸雕石板：错缝铺装 + 柔和砖缝 + 逐块明暗微差 + 纸纤维噪点；
 * 低对比（±6%）保证车道虚线 / 速度带 / 危险提示仍然清晰。
 */
export function createRoadTexture(): THREE.DataTexture {
  if (roadCache !== null) return roadCache;
  const S = 256;
  const data = new Uint8Array(S * S * 4);
  const COLS = 4;
  const ROWS = 5;
  const base: RGB = [247, 237, 218];
  const grout: RGB = [214, 198, 170];
  const slabTone = (col: number, row: number): number => {
    const h = Math.sin(col * 12.9898 + row * 78.233) * 43758.5453;
    return (h - Math.floor(h) - 0.5) * 10;
  };
  for (let y = 0; y < S; y += 1) {
    const v = y / S;
    const row = Math.floor(v * ROWS);
    const fv = v * ROWS - row;
    for (let x = 0; x < S; x += 1) {
      const u = x / S;
      const shifted = u * COLS + (row % 2 === 0 ? 0 : 0.5);
      const col = ((Math.floor(shifted) % COLS) + COLS) % COLS;
      const fu = shifted - Math.floor(shifted);
      const edgeU = Math.min(fu, 1 - fu);
      const edgeV = Math.min(fv, 1 - fv);
      const g = 1 - smoothStep(0.0, 0.026, Math.min(edgeU, edgeV));
      const tone = slabTone(col, row);
      const mottle =
        Math.sin(Math.PI * 2 * (u * 2 + v * 1 + 0.2)) * 3 +
        Math.sin(Math.PI * 2 * (u * 3 - v * 2 + 0.6)) * 2.2;
      const fiber = (Math.sin(x * 12.7 + y * 3.1) * 43758.5453 % 1 - 0.5) * 6;
      const c = lerpRgb(base, grout, g * 0.36);
      const shift = tone + mottle + fiber;
      const idx = (y * S + x) * 4;
      data[idx] = Math.max(0, Math.min(255, c[0] + shift));
      data[idx + 1] = Math.max(0, Math.min(255, c[1] + shift));
      data[idx + 2] = Math.max(0, Math.min(255, c[2] + shift * 0.9));
      data[idx + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  roadCache = texture;
  return texture;
}

/**
 * 远景田野贴图（2026-12-19 画风升级）：512² 可无缝平铺的纸雕拼布农田。
 * 4×4 田块（每块约 10m）+ 田垄条纹 + 树篱 / 奶油田埂 + 一条蜿蜒纸河 + 零星野花；
 * 铺在赛道两侧一直延伸到远景山脚下，消除「地板外直接露天空 / 纯色块」的空洞感。
 */
export function createOuterFieldTexture(): THREE.DataTexture {
  if (outerFieldCache !== null) return outerFieldCache;
  const S = 512;
  const data = new Uint8Array(S * S * 4);
  const rng = createRng(0x0f1e1d5a);
  const fieldTones: readonly RGB[] = [
    [128, 180, 112],
    [148, 196, 114],
    [112, 166, 104],
    [166, 200, 118],
    [196, 196, 120],
    [100, 154, 106],
    [142, 190, 132],
    [176, 204, 126],
  ];
  for (let y = 0; y < S; y += 1) {
    const v = y / S;
    for (let x = 0; x < S; x += 1) {
      const u = x / S;
      // 有机弯曲的 4×4 田块边界（u / v 各整数频率，跨瓦片无缝）
      const wu = u * 4 + 0.14 * Math.sin(Math.PI * 2 * (v * 2 + 0.2)) + 0.07 * Math.sin(Math.PI * 2 * (v * 3 + 0.6));
      const wv = v * 4 + 0.14 * Math.sin(Math.PI * 2 * (u * 2 + 0.5)) + 0.07 * Math.sin(Math.PI * 2 * (u * 3 + 0.1));
      const cu = Math.floor(wu);
      const cv = Math.floor(wv);
      const fu = wu - cu;
      const fv = wv - cv;
      const ci = ((cu % 4) + 4) % 4;
      const cj = ((cv % 4) + 4) % 4;
      const toneIndex = (ci * 3 + cj * 5 + ((ci * cj) % 4)) % fieldTones.length;
      const tone = fieldTones[(toneIndex + fieldTones.length) % fieldTones.length] ?? fieldTones[0]!;
      // 田垄条纹（沿每块田的局部 u 方向，交替明暗）
      const furrow = Math.sin((fu * 5 + toneIndex * 0.37) * Math.PI * 2) * 5.5;
      const patches =
        Math.sin(Math.PI * 2 * (v * 3 + u * 2)) * 5 + Math.sin(Math.PI * 2 * (u * 5 - v * 2)) * 4;
      let r = tone[0] + furrow + patches;
      let g = tone[1] + furrow + patches;
      let b = tone[2] + furrow * 0.7 + patches * 0.7;
      // 田埂 / 树篱：沿田块边缘的奶油细路 + 深绿树丛
      const edge = Math.min(Math.min(fu, 1 - fu), Math.min(fv, 1 - fv));
      if (edge < 0.06) {
        const hedge = smoothStep(0.06, 0.032, edge);
        const bush = 0.75 + 0.25 * Math.sin(Math.PI * 2 * (fu * 14 + fv * 14 + ci * 0.3));
        r = r + (74 - r) * hedge * bush;
        g = g + (124 - g) * hedge * bush;
        b = b + (82 - b) * hedge * bush;
      }
      if (edge >= 0.06 && edge < 0.088) {
        const path = smoothStep(0.088, 0.078, edge) * smoothStep(0.06, 0.068, edge);
        r = r + (240 - r) * path * 0.9;
        g = g + (226 - g) * path * 0.9;
        b = b + (192 - b) * path * 0.9;
      }
      // 蜿蜒纸河（沿 v 周期，左右停在 u 0.42–0.70 内，不切边）
      const riverU =
        0.56 + 0.075 * Math.sin(Math.PI * 2 * (v + 0.15)) + 0.028 * Math.sin(Math.PI * 2 * (v * 2 + 0.4));
      const du = Math.abs(u - riverU);
      if (du < 0.062) {
        // 河岸奶油沙地
        const bank = smoothStep(0.062, 0.045, du);
        r = r + (242 - r) * bank * 0.92;
        g = g + (228 - g) * bank * 0.92;
        b = b + (194 - b) * bank * 0.92;
      }
      if (du < 0.048) {
        const wave = Math.sin(Math.PI * 2 * (v * 9 + du * 26)) * 0.5 + 0.5;
        const water: RGB = [126, 202, 230];
        const depth = smoothStep(0.048, 0.018, du);
        const wr = water[0] - 14 * depth + wave * 22;
        const wg = water[1] - 8 * depth + wave * 18;
        const wb = water[2] + wave * 10;
        const wm = smoothStep(0.048, 0.042, du);
        r = r + (wr - r) * wm;
        g = g + (wg - g) * wm;
        b = b + (wb - b) * wm;
        // 河面高光细纹
        if (wave > 0.82 && depth > 0.2) {
          r += 26;
          g += 20;
          b += 14;
        }
      }
      const fiber = (rng() - 0.5) * 7;
      const idx = (y * S + x) * 4;
      data[idx] = Math.max(0, Math.min(255, r + fiber));
      data[idx + 1] = Math.max(0, Math.min(255, g + fiber));
      data[idx + 2] = Math.max(0, Math.min(255, b + fiber * 0.8));
      data[idx + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.repeat.set(8, 8);
  texture.needsUpdate = true;
  outerFieldCache = texture;
  return texture;
}

let arrowTapeCache: THREE.DataTexture | null = null;
let groundLaneCache: THREE.DataTexture | null = null;
let reticleCache: THREE.DataTexture | null = null;

/**
 * 3D 地面警示车道贴图（透明底）：u 沿 z 重复、v 横跨车道宽度 0..1——
 * 两侧各一条细朱红 / 奶油边界线（标出「哪条车道被锁定」），内部是稀疏的滚动人字纹警示箭头。
 * 中间留透明 → 压在路面上不会盖住断崖 / 崩塌洞口等地面危险（比整条不透明红毯轻盈）。
 */
export function createGroundLaneTexture(): THREE.DataTexture {
  if (groundLaneCache !== null) return groundLaneCache;
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    const v = (y + 0.5) / size;
    const border = Math.min(v, 1 - v);
    const dy = Math.abs(y - (size - 1) / 2);
    for (let x = 0; x < size; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      if (border < 0.072) {
        // 两侧边界线：朱红带 + 奶油细芯
        if (border >= 0.024 && border <= 0.045) {
          r = 255;
          g = 244;
          b = 220;
        } else {
          r = 230;
          g = 52;
          b = 34;
        }
        a = 242;
      } else if (border > 0.19) {
        // 内部稀疏人字纹箭头（指向 −u）
        let phase = (x - dy * 1.05) % 32;
        if (phase < 0) phase += 32;
        if (phase < 2.2) {
          r = 255;
          g = 246;
          b = 224;
          a = 246;
        } else if (phase < 9) {
          r = 230;
          g = 52;
          b = 34;
          a = 238;
        } else if (phase < 11.5) {
          r = 140;
          g = 26;
          b = 18;
          a = 195;
        }
      }
      const index = (y * size + x) * 4;
      data[index] = r;
      data[index + 1] = g;
      data[index + 2] = b;
      data[index + 3] = a;
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  groundLaneCache = texture;
  return texture;
}

/**
 * 导弹预警「流动箭头」贴图：透明底 + 纤细奶油 / 琥珀人字纹（指向 −u），
 * 叠在 2D 细激光线上，沿长度重复平铺并滚动 = 一串朝角色冲来的小箭头（2026-12-19 二次迭代：笔画收细）。
 */
export function createArrowTapeTexture(): THREE.DataTexture {
  if (arrowTapeCache !== null) return arrowTapeCache;
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    const dy = Math.abs(y - (size - 1) / 2);
    for (let x = 0; x < size; x += 1) {
      let phase = (x - dy * 1.05) % 32;
      if (phase < 0) phase += 32;
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      if (phase < 1.5) {
        r = 255;
        g = 252;
        b = 236;
        a = 255;
      } else if (phase < 5.2) {
        r = 255;
        g = 234;
        b = 184;
        a = 255;
      } else if (phase < 7) {
        r = 120;
        g = 24;
        b = 16;
        a = 190;
      }
      const index = (y * size + x) * 4;
      data[index] = r;
      data[index + 1] = g;
      data[index + 2] = b;
      data[index + 3] = a;
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  arrowTapeCache = texture;
  return texture;
}

/**
 * 2D 预瞄「目标准星」贴图：128² 透明底——朱红外环（四向开口）+ 奶油十字刻度 + 内菱形 + 中心点。
 * 贴在切片内侧面的角色身上，随预警收紧、脉动、缓慢旋转。
 */
export function createReticleTexture(): THREE.DataTexture {
  if (reticleCache !== null) return reticleCache;
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    const dy = ((y + 0.5) / size) * 2 - 1;
    for (let x = 0; x < size; x += 1) {
      const dx = ((x + 0.5) / size) * 2 - 1;
      const r = Math.hypot(dx, dy);
      const axis = Math.abs(dx) < 0.05 || Math.abs(dy) < 0.05;
      const d = Math.abs(dx) + Math.abs(dy);
      let rr = 0;
      let gg = 0;
      let bb = 0;
      let aa = 0;
      // 纤细外环（四向开口）+ 轴向刻度
      if (r >= 0.86 && r <= 0.93) {
        if (axis) {
          rr = 255;
          gg = 245;
          bb = 222;
        } else {
          rr = 238;
          gg = 60;
          bb = 44;
        }
        aa = 240;
      } else if (r > 0.93 && r <= 1.0 && axis) {
        rr = 255;
        gg = 245;
        bb = 222;
        aa = 255;
      }
      // 细内菱形
      if (d >= 0.41 && d <= 0.455) {
        rr = 255;
        gg = 245;
        bb = 222;
        aa = 255;
      } else if (d > 0.455 && d <= 0.49) {
        rr = 170;
        gg = 36;
        bb = 24;
        aa = 210;
      }
      // 中心点
      if (r < 0.075) {
        rr = 255;
        gg = 246;
        bb = 226;
        aa = 255;
      }
      const index = (y * size + x) * 4;
      data[index] = rr;
      data[index + 1] = gg;
      data[index + 2] = bb;
      data[index + 3] = aa;
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.center.set(0.5, 0.5);
  texture.needsUpdate = true;
  reticleCache = texture;
  return texture;
}

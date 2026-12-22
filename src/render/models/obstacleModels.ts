import * as THREE from 'three';
import { CONFIG } from '../../app/config';
import type { PhaseWallVariant } from '../../gameplay/chunks/obstacles/PhaseWall';
import type { MovingBlockVariant } from '../../gameplay/chunks/obstacles/MovingBlock';
import type { ObstaclePalette } from '../themes/obstaclePalette';
import {
  ballPart,
  boxPart,
  chevronPart,
  cylinderPart,
  diamondPart,
  extrudePart,
  merge,
  PAPER_TONES as T,
  pyramidPart,
  shade,
  taperPart,
  trianglePart,
  type GeometryPart,
} from './paperKit';

/**
 * 12 类障碍的纸雕几何（2026-12-19 障碍建模升级）。
 * 约定：
 * - 几何以**车道中心 x = 0** 为基准（ObstacleView 再把网格放到 laneX），全宽障碍 / center 障碍 laneX = 0；
 * - `primary` 用角色调色板材质（palette[role]）绘制，不带顶点色；
 * - `accent` 用中性纸雕材质（顶点色 + 纸纤维贴图）绘制，承担警示条纹 / 装饰 / 第二配色；
 * - 视觉体量始终落在判定盒内（或仅装饰性凸出几厘米），不与碰撞语义冲突。
 */
export interface ObstacleGeometries {
  readonly primary?: THREE.BufferGeometry;
  readonly accent?: THREE.BufferGeometry;
}

const INK = T.ink;

/** 全宽横梁（低梁）：折边横梁 + 奶油斜纹警示带 + 菱形徽记 + 牛皮纸端帽 */
export function lowBarGeometries(
  depth: number,
  p: ObstaclePalette,
): ObstacleGeometries {
  const { lowBarBottom: bottom, lowBarHeight: h } = CONFIG.obstacle;
  const W = CONFIG.world.trackWidth;
  const yMid = bottom + h / 2;
  const beamH = h * 0.62;
  const lipH = h * 0.19;
  const beamDepth = depth - 0.06;
  const primary = merge([
    boxPart(W, beamH, beamDepth, 0, yMid, 0),
    boxPart(W, lipH, depth, 0, bottom + lipH / 2, 0),
    boxPart(W, lipH, depth, 0, bottom + h - lipH / 2, 0),
  ]);
  const accentParts: GeometryPart[] = [];
  // 正反两面的奶油色斜纹警示带
  const faceZ = beamDepth / 2 + 0.012;
  const stripeW = 0.13;
  const stripeH = beamH - 0.045;
  for (let i = 0; i < 9; i += 1) {
    const x = -3.4 + i * 0.85;
    if (Math.abs(x) < 0.48) continue;
    const points: ReadonlyArray<readonly [number, number]> = [
      [-stripeW, -stripeH / 2],
      [stripeW, -stripeH / 2],
      [stripeW + stripeH * 0.55, stripeH / 2],
      [stripeH * 0.55 - stripeW, stripeH / 2],
    ];
    accentParts.push(
      extrudePart(points, 0.028, x, yMid, faceZ, 0xffffff),
      extrudePart(points, 0.028, x, yMid, -faceZ, 0xffffff, [0, Math.PI, 0]),
    );
  }
  // 上下折边上的奶油亮线
  for (const z of [faceZ + 0.008, -faceZ - 0.008]) {
    accentParts.push(
      boxPart(W - 0.9, 0.022, 0.018, 0, bottom + h - lipH * 0.5, z, T.cream),
      boxPart(W - 0.9, 0.022, 0.018, 0, bottom + lipH * 0.5, z, T.cream),
    );
  }
  // 中央徽记（正反两面）
  for (const side of [1, -1]) {
    const z = side * (depth / 2 + 0.008);
    accentParts.push(
      diamondPart(0.52, 0.44, 0.05, 0, yMid, z, T.cream),
      diamondPart(0.32, 0.27, 0.06, 0, yMid, z + side * 0.016, p.gapEdge),
      diamondPart(0.12, 0.1, 0.07, 0, yMid, z + side * 0.03, T.amber),
    );
  }
  // 两侧小菱形
  for (const x of [-2.35, 2.35]) {
    for (const side of [1, -1]) {
      accentParts.push(
        diamondPart(0.2, 0.18, 0.04, x, yMid, side * (depth / 2 + 0.005), T.amber),
      );
    }
  }
  // 牛皮纸端帽 + 奶油包角
  for (const x of [-(W / 2 - 0.24), W / 2 - 0.24]) {
    accentParts.push(
      boxPart(0.46, h + 0.01, depth + 0.03, x, yMid, 0, shade(p.frame, 0.92)),
      boxPart(0.12, h + 0.02, depth + 0.05, x + Math.sign(x) * -0.17, yMid, 0, T.cream),
    );
  }
  return { primary, accent: merge(accentParts) };
}

/** 立柱（纸雕图腾柱）：折面收分柱身 + 石座 + 奶油腰线 + 菱形徽记 + 朱红尖顶 */
export function pillarGeometries(
  height: number,
  depth: number,
  p: ObstaclePalette,
): ObstacleGeometries {
  const W = CONFIG.obstacle.pillarWidth;
  const tall = height > 2.5;
  const roofH = Math.min(0.26, height * 0.14);
  const capH = 0.1;
  const baseH = 0.24;
  const shaftBottom = baseH;
  const shaftTop = height - roofH - capH;
  const shaftH = shaftTop - shaftBottom;
  const bottomW = W - 0.14;
  const bottomD = depth * 0.8;
  const topW = W - 0.36;
  const topD = Math.min(depth * 0.62, topW);
  const shaft = (t: number): { w: number; d: number } => ({
    w: bottomW + (topW - bottomW) * t,
    d: bottomD + (topD - bottomD) * t,
  });
  const primary = merge([
    taperPart(bottomW, bottomD, topW, topD, shaftH, 0, shaftBottom + shaftH / 2, 0),
  ]);
  const parts: GeometryPart[] = [
    // 石座两级台阶 + 奶油压顶
    boxPart(W, 0.12, depth, 0, 0.06, 0, shade(p.frame, 0.84)),
    boxPart(W - 0.08, 0.12, depth - 0.06, 0, 0.18, 0, p.frame),
    boxPart(W + 0.005, 0.05, depth + 0.005, 0, baseH - 0.01, 0, T.cream),
    // 柱顶压板 + 朱红四棱尖顶 + 顶饰
    boxPart(topW + 0.26, capH, topD + 0.22, 0, shaftTop + capH / 2, 0, p.frame),
    taperPart(
      topW + 0.36,
      topD + 0.3,
      0.06,
      0.06,
      roofH,
      0,
      shaftTop + capH + roofH / 2,
      0,
      shade(p.gapEdge, 0.92),
    ),
    ballPart(Math.min(0.07, roofH * 0.34), 0, 0, height - 0.05, 0, T.amber),
  ];
  // 奶油腰线（随柱身收分）
  const bandTs = tall ? [0.16, 0.4, 0.66, 0.9] : [0.48];
  bandTs.forEach((t, index) => {
    const s = shaft(t);
    const color = index % 2 === 0 ? T.cream : T.amber;
    parts.push(
      boxPart(s.w + 0.055, 0.075, s.d + 0.055, 0, shaftBottom + shaftH * t, 0, color),
      boxPart(s.w + 0.075, 0.022, s.d + 0.075, 0, shaftBottom + shaftH * t, 0, shade(p.gapEdge, 0.85)),
    );
  });
  // 正反两面的菱形徽记
  const emblemTs = tall ? [0.28, 0.78] : [0.72];
  emblemTs.forEach((t, index) => {
    const s = shaft(t);
    const y = shaftBottom + shaftH * t;
    for (const side of [1, -1]) {
      const z = side * (s.d / 2 + 0.012);
      parts.push(
        diamondPart(0.34, 0.42, 0.045, 0, y, z, T.cream),
        diamondPart(0.19, 0.24, 0.05, 0, y, z + side * 0.014, index === 0 ? p.gapEdge : T.amber),
      );
    }
  });
  // 高柱两侧的纸雕小翼（不超出判定宽度）
  if (tall) {
    const y = shaftBottom + shaftH * 0.56;
    for (const side of [1, -1]) {
      parts.push(
        boxPart(0.07, 0.4, 0.34, side * (W / 2 - 0.045), y, 0, T.cream),
        boxPart(0.085, 0.1, 0.38, side * (W / 2 - 0.045), y - 0.08, 0, p.gapEdge),
      );
    }
  }
  return { primary, accent: merge(parts) };
}

/** 细铁架（纸雕桁架柱）：四角立杆 + 横箍 + 斜撑 + 底座 / 警示顶灯 */
export function ironFrameGeometries(
  height: number,
  depth: number,
  p: ObstaclePalette,
): ObstacleGeometries {
  const W = CONFIG.obstacle.ironFrameWidth;
  const halfX = W / 2 - 0.024;
  const halfZ = depth / 2 - 0.024;
  const rail = 0.036;
  const primaryParts: GeometryPart[] = [];
  // 四角立杆
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      primaryParts.push(
        boxPart(rail, height - 0.08, rail, sx * halfX, 0.04 + (height - 0.08) / 2, sz * halfZ),
      );
    }
  }
  const levels = 6;
  const firstY = 0.22;
  const lastY = height - 0.2;
  const stepY = (lastY - firstY) / (levels - 1);
  for (let i = 0; i < levels; i += 1) {
    const y = firstY + stepY * i;
    primaryParts.push(
      boxPart(W - 0.012, 0.034, 0.03, 0, y, halfZ),
      boxPart(W - 0.012, 0.034, 0.03, 0, y, -halfZ),
      boxPart(0.03, 0.034, depth - 0.012, halfX, y, 0),
      boxPart(0.03, 0.034, depth - 0.012, -halfX, y, 0),
    );
    // 立面斜撑（交替方向）
    if (i < levels - 1) {
      const angle = Math.atan2(stepY, W - 0.06);
      const braceLen = Math.hypot(W - 0.06, stepY);
      const dir = i % 2 === 0 ? 1 : -1;
      for (const z of [halfZ, -halfZ]) {
        primaryParts.push(
          boxPart(braceLen, 0.026, 0.026, 0, y + stepY / 2, z, undefined, [0, 0, angle * dir]),
        );
      }
      for (const x of [halfX, -halfX]) {
        const sideAngle = Math.atan2(stepY, depth - 0.06);
        const sideLen = Math.hypot(depth - 0.06, stepY);
        primaryParts.push(
          boxPart(0.026, 0.026, sideLen, x, y + stepY / 2, 0, undefined, [-sideAngle * dir, 0, 0]),
        );
      }
    }
  }
  const primary = merge(primaryParts);
  const accent = merge([
    boxPart(W + 0.06, 0.05, depth + 0.06, 0, 0.025, 0, shade(p.frame, 0.82)),
    boxPart(W + 0.03, 0.06, depth + 0.03, 0, 0.09, 0, T.cream),
    boxPart(W + 0.04, 0.1, depth + 0.04, 0, height - 0.05, 0, p.gapEdge),
    boxPart(W + 0.025, 0.05, depth + 0.025, 0, height - 0.14, 0, T.cream),
    boxPart(W + 0.02, 0.09, depth + 0.02, 0, height * 0.52, 0, T.amber),
    // 顶部小警示灯
    ballPart(0.05, 0, 0, height - 0.05, 0, T.amber),
    // 正反面小菱形
    diamondPart(0.11, 0.15, 0.03, 0, height * 0.72, halfZ + 0.03, T.cream),
    diamondPart(0.11, 0.15, 0.03, 0, height * 0.72, -halfZ - 0.03, T.cream),
  ]);
  return { primary, accent };
}

/** 车道护栏杆：三层折楞护栏 + 木桩底座 + 红白反光条 */
export function guardrailGeometries(
  depth: number,
  p: ObstaclePalette,
): ObstacleGeometries {
  const { guardrailWidth: W, guardrailHeight: h, guardrailBottom: bottom } = CONFIG.obstacle;
  const ridgeH = h * 0.34;
  const primary = merge([
    boxPart(W, ridgeH, depth, 0, bottom + ridgeH / 2, 0),
    boxPart(W, h * 0.32, depth * 0.74, 0, bottom + h / 2, 0),
    boxPart(W, ridgeH, depth, 0, bottom + h - ridgeH / 2, 0),
  ]);
  const parts: GeometryPart[] = [];
  // 两端木桩 + 底座
  for (const side of [-1, 1]) {
    const x = side * (W / 2 - 0.1);
    parts.push(
      boxPart(0.1, bottom + h + 0.01, 0.1, x, (bottom + h) / 2, 0, p.frame),
      boxPart(0.24, 0.05, 0.24, x, 0.025, 0, shade(p.frame, 0.82)),
      pyramidPart(0.15, 0.15, 0.09, x, bottom + h, 0, T.cream),
      boxPart(0.03, bottom - 0.05, 0.03, x, bottom / 2, 0.05, T.cream),
    );
  }
  // 红白反光块（正反两面）
  const colors = [T.cream, p.gapEdge, T.cream];
  [-0.58, 0, 0.58].forEach((x, index) => {
    for (const side of [1, -1]) {
      parts.push(
        boxPart(0.3, 0.07, 0.022, x, bottom + h - ridgeH / 2, side * (depth / 2 + 0.006), colors[index] ?? T.cream),
      );
    }
  });
  // 顶部奶油细线
  parts.push(
    boxPart(W - 0.3, 0.02, 0.02, 0, bottom + h - 0.008, depth / 2 + 0.004, T.amber),
    boxPart(W - 0.3, 0.02, 0.02, 0, bottom + h - 0.008, -depth / 2 - 0.004, T.amber),
  );
  return { primary, accent: merge(parts) };
}

/** 断崖：撕裂纸边 + 红白警示齿 + 坑内深色层次与断板（贴地黑色洞面由 ObstacleView 另建） */
export function gapGeometries(
  depth: number,
  p: ObstaclePalette,
): ObstacleGeometries {
  const W = CONFIG.world.trackWidth;
  const half = depth / 2;
  const primaryParts: GeometryPart[] = [
    // 两侧红色警示边梁（贴着洞口边缘）
    boxPart(W, 0.03, 0.11, 0, 0.048, half - 0.055),
    boxPart(W, 0.03, 0.11, 0, 0.048, -half + 0.055),
  ];
  // 警示齿（指向坑内）
  const toothCount = Math.max(6, Math.round(W / 0.62));
  const toothW = (W - 0.5) / toothCount;
  for (let i = 0; i < toothCount; i += 1) {
    const x = -W / 2 + 0.25 + (i + 0.5) * toothW;
    primaryParts.push(
      trianglePart(toothW * 0.72, 0.2, 0.025, x, 0.052, half - 0.12, p.gapEdge, [-Math.PI / 2, 0, 0]),
      trianglePart(toothW * 0.72, 0.2, 0.025, x, 0.052, -half + 0.12, p.gapEdge, [Math.PI / 2, 0, 0]),
    );
  }
  const accentParts: GeometryPart[] = [];
  // 坑内深浅层次（越往里越深）
  accentParts.push(
    boxPart(W - 0.1, 0.006, depth - 0.34, 0, 0.036, 0, 0x3d2e21),
    boxPart(W - 0.1, 0.006, (depth - 0.34) * 0.6, 0, 0.04, 0, 0x2c2119),
    boxPart(W - 0.1, 0.006, (depth - 0.34) * 0.26, 0, 0.044, 0, 0x1d1611),
  );
  // 撕裂的奶油纸边（交错三角）
  const edgeCount = Math.max(8, Math.round(W / 0.48));
  for (let i = 0; i < edgeCount; i += 1) {
    const x = -W / 2 + 0.2 + (i + 0.5) * ((W - 0.4) / edgeCount);
    const tone = i % 3 === 0 ? T.cream : i % 3 === 1 ? 0xe9dcc3 : p.crumble;
    const size = 0.26 + (i % 4) * 0.035;
    accentParts.push(
      trianglePart(size, size * 0.8, 0.03, x, 0.06, half - 0.08, tone, [-Math.PI / 2, 0, 0]),
      trianglePart(size, size * 0.8, 0.03, x, 0.06, -half + 0.08, tone, [Math.PI / 2, 0, 0]),
    );
  }
  // 坑内断板碎片
  const shards: ReadonlyArray<readonly [number, number, number, number, number]> = [
    [-2.6, half - 0.55, 0.9, 0.34, 0.18],
    [1.9, -half + 0.5, 1.1, -0.24, 0.22],
    [0.2, half - 0.62, 0.7, 0.08, 0.14],
    [-1.1, -half + 0.62, 0.8, 0.32, 0.16],
  ];
  shards.forEach(([x, z, w, rot, len], index) => {
    accentParts.push(
      boxPart(
        w,
        0.05,
        len + 0.5,
        x,
        0.06 + (index % 2) * 0.015,
        z,
        index % 2 === 0 ? p.crumble : 0xd0b48f,
        [0.12 * (index % 2 === 0 ? 1 : -1), rot, 0],
      ),
    );
  });
  return { primary: merge(primaryParts), accent: merge(accentParts) };
}

/** 地刺：交错两排折纸尖刺 + 深色底板 + 红白警示条 */
export function spikeGeometries(
  width: number,
  depth: number,
  p: ObstaclePalette,
): ObstacleGeometries {
  const height = CONFIG.obstacle.spikeHeight;
  const primaryParts: GeometryPart[] = [];
  const rows: ReadonlyArray<{ z: number; count: number; scale: number }> = [
    { z: depth * 0.24, count: 5, scale: 1 },
    { z: -depth * 0.24, count: 4, scale: 0.86 },
  ];
  for (const row of rows) {
    for (let i = 0; i < row.count; i += 1) {
      const t = row.count === 1 ? 0.5 : i / (row.count - 1);
      const x = (t - 0.5) * width * 0.84;
      const h = height * row.scale * (i % 2 === 0 ? 0.97 : 0.84);
      primaryParts.push(pyramidPart(0.3, 0.3, h, x, 0.035, row.z, undefined, [0, Math.PI / 4, 0]));
    }
  }
  const primary = merge(primaryParts);
  const accentParts: GeometryPart[] = [
    boxPart(width - 0.16, 0.04, depth - 0.06, 0, 0.02, 0, shade(p.frame, 0.78)),
    boxPart(width - 0.2, 0.02, 0.07, 0, 0.045, depth / 2 - 0.07, p.gapEdge),
    boxPart(width - 0.2, 0.02, 0.07, 0, 0.045, -depth / 2 + 0.07, p.gapEdge),
  ];
  // 正反面红白相间的小警示块
  const segCount = 7;
  for (let i = 0; i < segCount; i += 1) {
    const x = -width / 2 + 0.3 + (i + 0.5) * ((width - 0.6) / segCount);
    const color = i % 2 === 0 ? T.cream : p.gapEdge;
    for (const side of [1, -1]) {
      accentParts.push(boxPart(0.18, 0.026, 0.04, x, 0.05, side * (depth / 2 - 0.085), color));
    }
  }
  // 四角小碎晶
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      accentParts.push(
        diamondPart(0.12, 0.12, 0.06, sx * (width / 2 - 0.16), 0.06, sz * (depth / 2 - 0.14), T.amber, [
          -Math.PI / 2,
          0,
          0,
        ]),
      );
    }
  }
  return { primary, accent: merge(accentParts) };
}

/** 激光门双发射塔（左右两侧合并为一个几何） */
export function laserPylonsGeometry(
  width: number,
  beamY: number,
  beamHeight: number,
  postHeight: number,
  depth: number,
  p: ObstaclePalette,
): THREE.BufferGeometry {
  const d = Math.max(depth, 0.2);
  const colH = postHeight - 0.14;
  const parts: GeometryPart[] = [];
  for (const side of [1, -1] as const) {
    const cx = side * (width / 2 - 0.15);
    parts.push(
      // 石座两级
      boxPart(0.3, 0.1, 0.3, cx, 0.05, 0, shade(p.frame, 0.82)),
      boxPart(0.24, 0.05, 0.24, cx, 0.125, 0, T.cream),
      // 折面立柱
      taperPart(0.2, 0.2, 0.14, 0.14, colH - 0.02, cx, 0.14 + (colH - 0.02) / 2, 0, p.frame),
      // 腰线与警示环
      boxPart(0.22, 0.06, 0.22, cx, 0.36, 0, T.cream),
      boxPart(0.2, 0.06, 0.2, cx, 0.62, 0, p.gapEdge),
      // 发射器机匣
      boxPart(0.26, beamHeight + 0.16, d + 0.14, cx, beamY, 0, shade(p.frame, 0.72)),
      // 朝向车道的发光镜片
      boxPart(0.05, beamHeight + 0.02, d + 0.06, cx - side * 0.14, beamY, 0, T.amber),
      boxPart(0.056, beamHeight * 0.4, d * 0.5, cx - side * 0.145, beamY, 0, 0xfff4c9),
      // 尖顶
      pyramidPart(0.3, 0.3, 0.16, cx, postHeight - 0.16, 0, p.gapEdge),
      ballPart(0.045, 0, cx, postHeight - 0.05, 0, T.amber),
    );
  }
  return merge(parts);
}

/** 激光门顶部横梁（把两座发射塔连成纸雕门框） */
export function laserGateLintelGeometry(
  width: number,
  postHeight: number,
  depth: number,
  p: ObstaclePalette,
): THREE.BufferGeometry {
  const d = Math.max(depth, 0.2);
  const parts: GeometryPart[] = [
    boxPart(width - 0.12, 0.12, d + 0.06, 0, postHeight - 0.02, 0, p.frame),
    boxPart(width - 0.3, 0.05, d + 0.08, 0, postHeight + 0.045, 0, T.cream),
    // 小三角挂旗
    ...[(-0.75 * width) / 2, 0, (0.75 * width) / 2].map(
      (x, index): GeometryPart =>
        trianglePart(0.24, 0.28, 0.04, x, postHeight - 0.3, d / 2 + 0.02, index === 1 ? T.amber : T.red, [
          Math.PI,
          0,
          0,
        ]),
    ),
  ];
  return merge(parts);
}

/** 激光门光束（单色自发光：外束 + 端部聚光节点） */
export function laserBeamGeometry(
  width: number,
  height: number,
  depth: number,
): THREE.BufferGeometry {
  const parts: GeometryPart[] = [
    boxPart(width - 0.24, height * 0.86, depth * 0.72, 0, 0, 0),
    boxPart(width - 0.24, height * 0.28, depth, 0, 0, 0),
    ballPart(height * 0.62, 0, -(width / 2 - 0.3), 0, 0),
    ballPart(height * 0.62, 0, width / 2 - 0.3, 0, 0),
  ];
  return merge(parts);
}

/** 摆锤锯支架（原点在摆动支点） */
export function sawMountGeometry(p: ObstaclePalette): THREE.BufferGeometry {
  return merge([
    // 顶板与两侧吊耳
    boxPart(0.86, 0.16, 0.48, 0, 0.3, 0, shade(p.frame, 0.8)),
    boxPart(0.92, 0.06, 0.54, 0, 0.41, 0, T.cream),
    boxPart(0.12, 0.56, 0.32, -0.38, 0.08, 0, p.frame),
    boxPart(0.12, 0.56, 0.32, 0.38, 0.08, 0, p.frame),
    // 转轴（沿 x）
    cylinderPart(0.11, 0.11, 0.62, 8, 0, -0.31, 0, 0x6f5840, [0, 0, Math.PI / 2]),
    // 转轴端盖与铆钉
    ballPart(0.07, 0, -0.34, 0, 0, T.amber),
    ballPart(0.07, 0, 0.34, 0, 0, T.amber),
    // 顶部警示徽记
    diamondPart(0.26, 0.26, 0.05, 0, 0.36, 0.25, T.red),
    diamondPart(0.26, 0.26, 0.05, 0, 0.36, -0.25, T.red),
  ]);
}

/** 摆锤锯地面警示带（沿 z 铺开，宽度 = 锯片厚 + 玩家直径） */
export function sawGroundStripGeometry(
  span: number,
  stripWidth: number,
  p: ObstaclePalette,
): THREE.BufferGeometry {
  const parts: GeometryPart[] = [
    boxPart(stripWidth, 0.022, span, 0, 0.022, 0, shade(p.gapEdge, 0.86)),
    boxPart(0.06, 0.03, span, -stripWidth / 2 + 0.03, 0.026, 0, T.cream),
    boxPart(0.06, 0.03, span, stripWidth / 2 - 0.03, 0.026, 0, T.cream),
  ];
  const count = Math.max(2, Math.floor(span / 0.85));
  for (let i = 0; i < count; i += 1) {
    const z = -span / 2 + ((i + 0.5) * span) / count;
    parts.push(
      chevronPart(stripWidth * 0.5, 0.34, 0.085, 0.024, 0, 0.034, z, i % 2 === 0 ? T.amber : T.cream, [
        Math.PI / 2,
        0,
        0,
      ]),
    );
  }
  return merge(parts);
}

/** 摆锤摆臂（沿本地 −y 延伸，原点在支点） */
export function sawArmGeometry(armLength: number): THREE.BufferGeometry {
  return merge([
    boxPart(0.15, armLength, 0.15, 0, -armLength / 2, 0),
    boxPart(0.24, 0.16, 0.24, 0, -0.05, 0),
    boxPart(0.26, 0.14, 0.26, 0, -armLength + 0.05, 0),
  ]);
}

/** 摆锤摆臂的警示条纹与铆钉（顶点色） */
export function sawArmAccentGeometry(
  armLength: number,
  p: ObstaclePalette,
): THREE.BufferGeometry {
  const parts: GeometryPart[] = [];
  const count = Math.max(3, Math.floor(armLength / 0.55));
  for (let i = 0; i < count; i += 1) {
    const y = -0.34 - ((armLength - 0.72) * i) / Math.max(1, count - 1);
    parts.push(
      boxPart(0.175, 0.16, 0.175, 0, y, 0, i % 2 === 0 ? T.cream : p.gapEdge, [0, 0, 0.5]),
    );
  }
  parts.push(
    ballPart(0.05, 0, 0.1, -0.09, 0.1, T.amber),
    ballPart(0.05, 0, -0.1, -0.09, 0.1, T.amber),
    ballPart(0.05, 0, 0.1, -armLength + 0.05, 0.08, T.amber),
  );
  return merge(parts);
}

/** 摆锤锯芯（琥珀色鼓形，轴沿 x，中心在原点） */
export function sawBladeCoreGeometry(radius: number, thickness: number): THREE.BufferGeometry {
  const r = radius - 0.07;
  const t = thickness - 0.04;
  const parts: GeometryPart[] = [
    cylinderPart(r, r, t, 16, 0, -t / 2, 0, undefined, [0, 0, Math.PI / 2]),
    // 中央凹槽线
    cylinderPart(r * 0.72, r * 0.72, t + 0.02, 12, 0, -(t + 0.02) / 2, 0, undefined, [0, 0, Math.PI / 2]),
  ];
  return merge(parts);
}

/** 摆锤锯外圈齿环（朱红：外环 + 12 枚锯齿，中心在原点，齿尖恰好在 bladeRadius） */
export function sawBladeRimGeometry(
  radius: number,
  thickness: number,
  palette: ObstaclePalette,
): THREE.BufferGeometry {
  const t = thickness - 0.1;
  const ringR = radius - 0.075;
  const parts: GeometryPart[] = [
    cylinderPart(ringR, ringR, t + 0.02, 16, 0, -(t + 0.02) / 2, 0, palette.gapEdge, [0, 0, Math.PI / 2]),
  ];
  const toothCount = 12;
  const toothBase = new THREE.BoxGeometry(t, 0.15, 0.115).translate(0, radius - 0.075, 0);
  for (let i = 0; i < toothCount; i += 1) {
    const angle = (i / toothCount) * Math.PI * 2;
    parts.push({ geometry: toothBase, position: [0, 0, 0], rotation: [angle, 0, 0], color: palette.gapEdge });
  }
  return merge(parts);
}

/** 摆锤锯轴心 */
export function sawHubGeometry(thickness: number, p: ObstaclePalette): THREE.BufferGeometry {
  const d = thickness + 0.08;
  return merge([
    cylinderPart(0.1, 0.1, d, 8, 0, -d / 2, 0, p.gapEdge, [0, 0, Math.PI / 2]),
    cylinderPart(0.055, 0.055, d + 0.03, 8, 0, -(d + 0.03) / 2, 0, T.amber, [0, 0, Math.PI / 2]),
  ]);
}

/** 崩塌平台顶面（碎石纸板 + 裂缝 + 红白警示边，贴地黑洞与承重板由 ObstacleView 另建） */
export function crumbleDecorGeometry(
  depth: number,
  p: ObstaclePalette,
): THREE.BufferGeometry {
  const W = CONFIG.world.trackWidth;
  const innerDepth = depth - 0.24;
  const half = depth / 2;
  const parts: GeometryPart[] = [];
  const cols = 4;
  const rows = 3;
  const gap = 0.05;
  const tileW = (W - gap * (cols + 1)) / cols;
  const tileD = (innerDepth - gap * (rows + 1)) / rows;
  const tones = [
    p.crumble,
    shade(p.crumble, 1.1),
    shade(p.crumble, 0.9),
    shade(p.crumble, 1.04),
  ];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const x = -W / 2 + gap + tileW / 2 + c * (tileW + gap);
      const z = -innerDepth / 2 + gap + tileD / 2 + r * (tileD + gap);
      const tone = tones[(r * cols + c) % tones.length] ?? p.crumble;
      parts.push(boxPart(tileW, 0.035, tileD, x, 0.05, z, tone));
      // 随机几条裂缝
      if ((r * 3 + c * 5) % 4 === 0) {
        parts.push(
          boxPart(tileW * 0.7, 0.02, 0.045, x + tileW * 0.08, 0.07, z - tileD * 0.1, shade(p.crumble, 0.45), [
            0,
            0.25,
            0,
          ]),
        );
      }
    }
  }
  // 前后红白警示边
  for (const side of [1, -1]) {
    const z = side * (half - 0.07);
    parts.push(boxPart(W, 0.035, 0.14, 0, 0.06, z, p.gapEdge));
    const teeth = 9;
    for (let i = 0; i < teeth; i += 1) {
      const x = -W / 2 + 0.45 + (i + 0.5) * ((W - 0.9) / teeth);
      parts.push(
        trianglePart(0.38, 0.17, 0.028, x, 0.082, z - side * 0.01, i % 2 === 0 ? T.cream : T.amber, [
          side > 0 ? -Math.PI / 2 : Math.PI / 2,
          0,
          0,
        ]),
      );
    }
  }
  // 两侧边缘细条
  for (const side of [-1, 1]) {
    parts.push(
      boxPart(0.09, 0.035, innerDepth, side * (W / 2 - 0.045), 0.056, 0, shade(p.gapEdge, 0.9)),
    );
  }
  return merge(parts);
}

/** 相位墙边框 / 提示箭头（顶点色；本地坐标以墙中心为原点） */
export function phaseWallAccentGeometry(
  width: number,
  height: number,
  depth: number,
  variant: PhaseWallVariant,
  p: ObstaclePalette,
): THREE.BufferGeometry {
  const halfH = height / 2;
  const d = depth + 0.04;
  const parts: GeometryPart[] = [
    // 上下奶油边框 + 内侧深色收边
    boxPart(width, 0.14, d, 0, halfH - 0.07, 0, T.cream),
    boxPart(width, 0.14, d, 0, -halfH + 0.07, 0, T.cream),
    boxPart(width - 0.16, 0.05, d + 0.02, 0, halfH - 0.165, 0, shade(p.wall, 0.5)),
    boxPart(width - 0.16, 0.05, d + 0.02, 0, -halfH + 0.165, 0, shade(p.wall, 0.5)),
    // 左右奶油边框
    boxPart(0.12, height, d, width / 2 - 0.06, 0, 0, T.cream),
    boxPart(0.12, height, d, -width / 2 + 0.06, 0, 0, T.cream),
  ];
  // 四角深色护角
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      parts.push(
        boxPart(0.32, 0.32, d + 0.04, sx * (width / 2 - 0.16), sy * (halfH - 0.16), 0, shade(p.wall, 0.42)),
        diamondPart(0.16, 0.16, 0.05, sx * (width / 2 - 0.16), sy * (halfH - 0.16), d / 2 + 0.03, T.amber),
        diamondPart(0.16, 0.16, 0.05, sx * (width / 2 - 0.16), sy * (halfH - 0.16), -d / 2 - 0.03, T.amber),
      );
    }
  }
  // 提示箭头：下带向上（要跳过），上带向下（要滑铲）
  const columns =
    width > 5
      ? [-width * 0.33, -width * 0.11, width * 0.11, width * 0.33]
      : width > 3
        ? [-width * 0.28, 0, width * 0.28]
        : [0];
  const chevWidth = width > 5 ? 0.92 : width > 3 ? 0.98 : 1.0;
  const chevHeight = width > 3 ? 0.42 : 0.56;
  const rowsCount = height < 1.6 ? 1 : 2;
  const zone = halfH - 0.34;
  for (const x of columns) {
    for (let r = 0; r < rowsCount; r += 1) {
      const y = rowsCount === 1 ? 0 : -zone / 2 + (r * zone) / (rowsCount - 1);
      for (const side of [1, -1]) {
        parts.push(
          chevronPart(
            chevWidth,
            chevHeight,
            0.14,
            0.05,
            x,
            y - (variant === 'lower' ? chevHeight / 2 : -chevHeight / 2),
            side * (depth / 2 + 0.028),
            T.cream,
            [0, 0, variant === 'lower' ? 0 : Math.PI],
          ),
        );
      }
    }
  }
  return merge(parts);
}

/** 弹跳板：双层踏板 + 底座 + 顶面奶油 / 琥珀双箭头 */
export function jumpPadGeometries(
  width: number,
  depth: number,
  p: ObstaclePalette,
): ObstacleGeometries {
  const primary = merge([
    boxPart(width - 0.28, 0.07, depth - 0.14, 0, 0.035, 0),
    taperPart(width - 0.5, depth - 0.3, width - 0.78, depth - 0.62, 0.07, 0, 0.105, 0),
  ]);
  const parts: GeometryPart[] = [
    boxPart(width - 0.06, 0.035, depth - 0.06, 0, 0.018, 0, shade(p.frame, 0.78)),
    // 侧面弹簧 / 弹簧片
    ...[-1, 1].map(
      (side): GeometryPart =>
        boxPart(0.08, 0.07, depth - 0.42, side * (width / 2 - 0.24), 0.1, 0, p.frame),
    ),
    // 顶部双箭头（指向 +z）
    chevronPart(width * 0.58, 0.36, 0.12, 0.03, 0, 0.15, -depth * 0.3, T.cream, [Math.PI / 2, 0, 0]),
    chevronPart(width * 0.46, 0.3, 0.1, 0.03, 0, 0.15, depth * 0.02, T.amber, [Math.PI / 2, 0, 0]),
    // 四角琥珀灯钉
    ...([-1, 1] as const).flatMap((sx) =>
      ([-1, 1] as const).map(
        (sz): GeometryPart =>
          diamondPart(0.13, 0.13, 0.05, sx * (width / 2 - 0.3), 0.15, sz * (depth / 2 - 0.26), T.amber, [
            -Math.PI / 2,
            0,
            0,
          ]),
      ),
    ),
  ];
  return { primary, accent: merge(parts) };
}

/**
 * 高台（两段跳高度平台，2026-12-20 第二十三批）：蓝色板体 + 奶油纸甲板 + 琥珀前进箭头 +
 * 侧边奶油条 / 菱形灯钉 + 板底纵肋。topY 为顶面高度（与碰撞支撑面一致），几何以车道中心 x = 0 为基准。
 */
export function highPlatformGeometries(
  width: number,
  depth: number,
  topY: number,
  thickness: number,
  p: ObstaclePalette,
): ObstacleGeometries {
  const bottom = topY - thickness;
  const midY = bottom + thickness / 2;
  const primary = merge([
    boxPart(width - 0.16, thickness - 0.1, depth - 0.16, 0, midY + 0.01, 0),
    ...([-1, 1] as const).flatMap((side) => [
      boxPart(0.1, thickness, depth, side * (width / 2 - 0.05), midY, 0),
      boxPart(width, thickness, 0.1, 0, midY, side * (depth / 2 - 0.05)),
    ]),
  ]);
  const parts: GeometryPart[] = [
    // 浅蓝纸甲板（第二十八批：与奶油色车道形成明显对比，高台一眼可辨）
    boxPart(width - 0.26, 0.06, depth - 0.28, 0, topY - 0.03, 0, shade(p.platform, 1.28)),
    // 两侧奶油细条 + 菱形灯钉
    ...([-1, 1] as const).flatMap((side) => [
      boxPart(0.02, 0.07, depth - 0.48, side * (width / 2 + 0.004), midY, 0, T.cream),
      ...[-0.32, 0, 0.32].map(
        (t): GeometryPart =>
          diamondPart(0.14, 0.14, 0.03, side * (width / 2 + 0.012), midY, t * depth, T.amber, [
            0,
            Math.PI / 2,
            0,
          ]),
      ),
    ]),
    // 板底纵肋
    ...([-1, 1] as const).map((side): GeometryPart =>
      boxPart(0.16, 0.06, depth - 0.5, side * (width * 0.28), bottom + 0.03, 0, shade(p.platform, 0.62)),
    ),
  ];
  // 顶面前进箭头（指向 +z）：首尾与中间交替琥珀 / 奶油
  const arrowCount = Math.max(2, Math.round(depth / 2.6));
  for (let i = 0; i < arrowCount; i += 1) {
    const z = -depth / 2 + 1.1 + ((depth - 2.2) * i) / (arrowCount - 1);
    parts.push(
      chevronPart(width * 0.48, 0.42, 0.1, 0.03, 0, topY + 0.004, z, i % 2 === 0 ? T.amber : T.cream, [
        Math.PI / 2,
        0,
        0,
      ]),
    );
  }
  return { primary, accent: merge(parts) };
}

/** 移动块：纸雕方块 + 红白警示 + 双向箭头（高块带顶部吊杆） */
export function movingBlockGeometries(
  bottom: number,
  width: number,
  height: number,
  depth: number,
  variant: MovingBlockVariant,
  p: ObstaclePalette,
): ObstacleGeometries {
  const centerY = bottom + height / 2;
  const top = bottom + height;
  const primary = merge([
    boxPart(width - 0.12, height - 0.12, depth - 0.06, 0, centerY, 0),
    boxPart(width, 0.07, depth, 0, top - 0.035, 0),
    boxPart(width, 0.07, depth, 0, bottom + 0.035, 0),
    ...([-1, 1] as const).flatMap((sx) =>
      ([-1, 1] as const).map(
        (sz): GeometryPart =>
          boxPart(0.12, height - 0.14, 0.12, sx * (width / 2 - 0.09), centerY, sz * (depth / 2 - 0.08)),
      ),
    ),
  ]);
  const parts: GeometryPart[] = [];
  for (const side of [1, -1]) {
    const zFace = side * (depth / 2 + 0.004);
    // 上下奶油压条
    parts.push(
      boxPart(width - 0.2, 0.07, 0.025, 0, top - 0.2, zFace, T.cream),
      boxPart(width - 0.2, 0.07, 0.025, 0, bottom + 0.2, zFace, T.cream),
    );
    // 中央双向箭头（左右横移）
    parts.push(
      boxPart(0.76, 0.09, 0.03, 0, centerY, zFace, T.cream),
      trianglePart(0.3, 0.26, 0.032, width / 2 - 0.5, centerY, zFace + side * 0.006, T.amber, [
        0,
        0,
        -Math.PI / 2,
      ]),
      trianglePart(0.3, 0.26, 0.032, -(width / 2 - 0.5), centerY, zFace + side * 0.006, T.amber, [
        0,
        0,
        Math.PI / 2,
      ]),
    );
    // 四角钉
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        parts.push(
          diamondPart(0.12, 0.12, 0.04, sx * (width / 2 - 0.26), centerY + sy * (height / 2 - 0.26), zFace, T.amber),
        );
      }
    }
  }
  // 顶面奶油边框
  parts.push(
    boxPart(width - 0.22, 0.02, 0.08, 0, top + 0.012, depth / 2 - 0.12, T.cream),
    boxPart(width - 0.22, 0.02, 0.08, 0, top + 0.012, -(depth / 2 - 0.12), T.cream),
    boxPart(0.08, 0.02, depth - 0.22, width / 2 - 0.12, top + 0.012, 0, T.cream),
    boxPart(0.08, 0.02, depth - 0.22, -(width / 2 - 0.12), top + 0.012, 0, T.cream),
  );
  if (variant === 'high') {
    // 悬空块：顶部两根吊杆 + 琥珀吊环
    for (const x of [-(width / 2 - 0.35), width / 2 - 0.35]) {
      parts.push(
        boxPart(0.12, 0.42, 0.16, x, top + 0.21, 0, shade(p.frame, 0.7)),
        diamondPart(0.16, 0.16, 0.12, x, top + 0.42, 0, T.amber, [0, 0, 0]),
      );
    }
  } else {
    // 落地块：底部两侧防滑脚垫
    for (const x of [-(width / 2 - 0.35), width / 2 - 0.35]) {
      parts.push(boxPart(0.34, 0.04, depth - 0.2, x, 0.055, 0, INK));
    }
  }
  return { primary, accent: merge(parts) };
}

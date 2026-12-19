import * as THREE from 'three';
import { mergeParts, type GeometryPart } from '../themes/geometry';

export type { GeometryPart };
export type Vec3 = readonly [number, number, number];

/**
 * 纸雕建模工具箱（纯表现层）：用基础几何 + 折面放样合并出多色纸雕零件。
 * 坐标系与主题一致：y 向上、+z 为前进方向（追尾相机从 −z 侧看角色 / 障碍，2D 相机从 −x 侧看）。
 * 所有几何按尺寸字符串缓存，模型只在首次创建时合并一次。
 */

const geometryCache = new Map<string, THREE.BufferGeometry>();

function cached(key: string, build: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let geometry = geometryCache.get(key);
  if (geometry === undefined) {
    geometry = build();
    geometryCache.set(key, geometry);
  }
  return geometry;
}

/** sRGB 十六进制颜色按比例调暗 / 调亮 */
export function shade(hex: number, factor: number): number {
  const r = Math.min(255, Math.max(0, Math.round(((hex >> 16) & 0xff) * factor)));
  const g = Math.min(255, Math.max(0, Math.round(((hex >> 8) & 0xff) * factor)));
  const b = Math.min(255, Math.max(0, Math.round((hex & 0xff) * factor)));
  return (r << 16) | (g << 8) | b;
}

/** 两个 sRGB 颜色线性混合（t = 0 → a，t = 1 → b） */
export function mixHex(a: number, b: number, t: number): number {
  const k = Math.min(1, Math.max(0, t));
  const ar = (a >> 16) & 0xff;
  const ag = (a >> 8) & 0xff;
  const ab = a & 0xff;
  const br = (b >> 16) & 0xff;
  const bg = (b >> 8) & 0xff;
  const bb = b & 0xff;
  const r = Math.round(ar + (br - ar) * k);
  const g = Math.round(ag + (bg - ag) * k);
  const bl = Math.round(ab + (bb - ab) * k);
  return (r << 16) | (g << 8) | bl;
}

/** 通用纸雕色（与纸雕白昼主题一致） */
export const PAPER_TONES = {
  cream: 0xfff3df,
  ivory: 0xf7ead2,
  ink: 0x2b2118,
  navy: 0x2f5d8a,
  red: 0xc2452d,
  amber: 0xf2b544,
  teal: 0x2a9d8f,
  kraft: 0x9c7c58,
  kraftDark: 0x6f5840,
  sage: 0x7fb082,
  leaf: 0x5f9e6e,
  leafLight: 0xa3d19b,
  pink: 0xe98aa8,
  pinkLight: 0xfbe0e6,
} as const;

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);

/** 通用零件：几何 + 可选颜色 / 摆放 */
export function part(
  geometry: THREE.BufferGeometry,
  color?: number,
  position?: Vec3,
  rotation?: Vec3,
  scale?: Vec3,
): GeometryPart {
  return {
    geometry,
    ...(color === undefined ? {} : { color }),
    ...(position === undefined ? {} : { position }),
    ...(rotation === undefined ? {} : { rotation }),
    ...(scale === undefined ? {} : { scale }),
  };
}

/** 轴对齐盒（中心在 x,y,z） */
export function boxPart(
  width: number,
  height: number,
  depth: number,
  x: number,
  y: number,
  z: number,
  color?: number,
  rotation?: Vec3,
): GeometryPart {
  return part(UNIT_BOX, color, [x, y, z], rotation, [width, height, depth]);
}

/** 四棱台放样几何：高度 1（y ∈ [-0.5, 0.5]），底面 1×1，顶面 topX × topZ（各自比例 0..1） */
function taperGeometry(topX: number, topZ: number): THREE.BufferGeometry {
  const key = `taper:${topX.toFixed(3)}:${topZ.toFixed(3)}`;
  return cached(key, () => {
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const hx = topX / 2;
    const hz = topZ / 2;
    const b0: Vec3 = [-0.5, -0.5, 0.5];
    const b1: Vec3 = [0.5, -0.5, 0.5];
    const b2: Vec3 = [0.5, -0.5, -0.5];
    const b3: Vec3 = [-0.5, -0.5, -0.5];
    const t0: Vec3 = [-hx, 0.5, hz];
    const t1: Vec3 = [hx, 0.5, hz];
    const t2: Vec3 = [hx, 0.5, -hz];
    const t3: Vec3 = [-hx, 0.5, -hz];
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const ab = new THREE.Vector3();
    const ac = new THREE.Vector3();
    const normal = new THREE.Vector3();
    const quad = (p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3): void => {
      a.set(...p0);
      b.set(...p1);
      c.set(...p2);
      ab.subVectors(b, a);
      ac.subVectors(c, a);
      normal.crossVectors(ab, ac).normalize();
      const corners: Vec3[] = [p0, p1, p2, p0, p2, p3];
      const cornerUvs: ReadonlyArray<readonly [number, number]> = [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 0],
        [1, 1],
        [0, 1],
      ];
      for (let i = 0; i < 6; i += 1) {
        const vertex = corners[i];
        const uv = cornerUvs[i];
        if (vertex === undefined || uv === undefined) continue;
        positions.push(vertex[0], vertex[1], vertex[2]);
        normals.push(normal.x, normal.y, normal.z);
        uvs.push(uv[0], uv[1]);
      }
    };
    quad(b0, b1, t1, t0); // +z
    quad(b2, b3, t3, t2); // −z
    quad(b1, b2, t2, t1); // +x
    quad(b3, b0, t0, t3); // −x
    quad(t0, t1, t2, t3); // +y
    quad(b3, b2, b1, b0); // −y
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    return geometry;
  });
}

/**
 * 折面棱台（四棱台）：底面 wBottom × dBottom、顶面 wTop × dTop、高 height，中心在 (x,y,z)。
 * 顶面缩到 0 即四棱锥（金字塔）。
 */
export function taperPart(
  wBottom: number,
  dBottom: number,
  wTop: number,
  dTop: number,
  height: number,
  x: number,
  y: number,
  z: number,
  color?: number,
  rotation?: Vec3,
): GeometryPart {
  const safeTopX = Math.max(0.001, wTop / wBottom);
  const safeTopZ = Math.max(0.001, dTop / dBottom);
  return part(
    taperGeometry(safeTopX, safeTopZ),
    color,
    [x, y, z],
    rotation,
    [wBottom, height, dBottom],
  );
}

/** 四棱锥：底 w × d、高 height、底面中心在 (x, y, z) */
export function pyramidPart(
  w: number,
  d: number,
  height: number,
  x: number,
  y: number,
  z: number,
  color?: number,
  rotation?: Vec3,
): GeometryPart {
  return taperPart(w, d, w * 0.02, d * 0.02, height, x, y + height / 2, z, color, rotation);
}

/** 折面圆柱 / 圆台 / 圆锥（侧面硬折面，底面中心在 x,y,z；y 向上） */
export function cylinderPart(
  bottomRadius: number,
  topRadius: number,
  height: number,
  sides: number,
  x: number,
  y: number,
  z: number,
  color?: number,
  rotation?: Vec3,
): GeometryPart {
  const isCone = topRadius <= 0.0001;
  const key = isCone
    ? `cone:${sides}`
    : `cyl:${(topRadius / bottomRadius).toFixed(3)}:${sides}`;
  const geometry = cached(key, () => {
    const source = isCone
      ? new THREE.CylinderGeometry(0, 0.5, 1, sides, 1, false)
      : new THREE.CylinderGeometry(0.5 * (topRadius / bottomRadius), 0.5, 1, sides, 1, false);
    const faceted = source.toNonIndexed();
    faceted.computeVertexNormals();
    return faceted;
  });
  return part(geometry, color, [x, y + height / 2, z], rotation, [
    bottomRadius * 2,
    height,
    bottomRadius * 2,
  ]);
}

/** 低面数多面球（icosahedron；detail 0 = 20 面，1 = 80 面），中心在 x,y,z；scale 按半径倍数逐轴缩放 */
export function ballPart(
  radius: number,
  detail: number,
  x: number,
  y: number,
  z: number,
  color?: number,
  scale?: Vec3,
  rotation?: Vec3,
): GeometryPart {
  const geometry = cached(`ico:${detail}`, () => new THREE.IcosahedronGeometry(0.5, detail));
  const sx = radius * 2 * (scale?.[0] ?? 1);
  const sy = radius * 2 * (scale?.[1] ?? 1);
  const sz = radius * 2 * (scale?.[2] ?? 1);
  return part(geometry, color, [x, y, z], rotation, [sx, sy, sz]);
}

/** 环面：半径 radius、管径比 tubeRatio（管半径 = radius × tubeRatio），默认在 XY 平面（轴沿 z） */
export function torusPart(
  radius: number,
  tubeRatio: number,
  radialSegments: number,
  tubularSegments: number,
  x: number,
  y: number,
  z: number,
  color?: number,
  rotation?: Vec3,
): GeometryPart {
  const key = `torus:${tubeRatio.toFixed(3)}:${radialSegments}:${tubularSegments}`;
  const geometry = cached(
    key,
    () => new THREE.TorusGeometry(0.5, 0.5 * tubeRatio, radialSegments, tubularSegments),
  );
  const diameter = radius * 2;
  return part(geometry, color, [x, y, z], rotation, [diameter, diameter, diameter]);
}

/** 平面圆环（XY 平面，轴沿 z） */
export function ringPart(
  innerRadius: number,
  outerRadius: number,
  segments: number,
  x: number,
  y: number,
  z: number,
  color?: number,
  rotation?: Vec3,
): GeometryPart {
  const key = `ring:${(innerRadius / outerRadius).toFixed(3)}:${segments}`;
  const geometry = cached(key, () => new THREE.RingGeometry(innerRadius / outerRadius, 1, segments));
  return part(geometry, color, [x, y, z], rotation, [outerRadius, outerRadius, 1]);
}

/** 由二维多边形（XY 平面）沿 z 挤出 depth（居中） */
export function extrudeGeometry(
  points: ReadonlyArray<readonly [number, number]>,
  depth: number,
  bevel = 0,
): THREE.BufferGeometry {
  const key = `extrude:${depth.toFixed(3)}:${bevel.toFixed(3)}:${points
    .map((p) => `${p[0].toFixed(3)},${p[1].toFixed(3)}`)
    .join(';')}`;
  return cached(key, () => {
    const shape = new THREE.Shape();
    points.forEach(([px, py], index) => {
      if (index === 0) shape.moveTo(px, py);
      else shape.lineTo(px, py);
    });
    shape.closePath();
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: bevel > 0,
      ...(bevel > 0
        ? {
            bevelThickness: bevel,
            bevelSize: bevel,
            bevelSegments: 1,
            curveSegments: 1,
          }
        : {}),
      steps: 1,
      curveSegments: 1,
    });
    geometry.translate(0, 0, -depth / 2);
    return geometry;
  });
}

/** 挤出多边形零件（XY 平面形状，沿 z 厚 depth，中心在 x,y,z） */
export function extrudePart(
  points: ReadonlyArray<readonly [number, number]>,
  depth: number,
  x: number,
  y: number,
  z: number,
  color?: number,
  rotation?: Vec3,
  bevel = 0,
): GeometryPart {
  return part(extrudeGeometry(points, depth, bevel), color, [x, y, z], rotation);
}

/** 菱形（纸雕徽记）：宽 width、高 height、厚 thickness */
export function diamondPart(
  width: number,
  height: number,
  thickness: number,
  x: number,
  y: number,
  z: number,
  color?: number,
  rotation?: Vec3,
): GeometryPart {
  const points: ReadonlyArray<readonly [number, number]> = [
    [0, height / 2],
    [width / 2, 0],
    [0, -height / 2],
    [-width / 2, 0],
  ];
  return extrudePart(points, thickness, x, y, z, color, rotation);
}

/** 等腰三角片（底 w 在 y = 0、顶点朝 +y 高 h），厚 thickness，中心基准在 (x,y,z) */
export function trianglePart(
  width: number,
  height: number,
  thickness: number,
  x: number,
  y: number,
  z: number,
  color?: number,
  rotation?: Vec3,
): GeometryPart {
  const points: ReadonlyArray<readonly [number, number]> = [
    [-width / 2, 0],
    [width / 2, 0],
    [0, height],
  ];
  return extrudePart(points, thickness, x, y, z, color, rotation);
}

/**
 * V 形箭头（盔形，指向 +y）：外宽 width、高 height、笔画粗 thickness、挤出厚 depth。
 * 几何以底部中点 (0, 0) 为基准（向 +y 延伸 height）。
 */
export function chevronGeometry(
  width: number,
  height: number,
  thickness: number,
  depth: number,
): THREE.BufferGeometry {
  const key = `chevron:${width.toFixed(3)}:${height.toFixed(3)}:${thickness.toFixed(3)}:${depth.toFixed(3)}`;
  return cached(key, () => {
    const half = width / 2;
    const length = Math.hypot(half, height);
    const angle = Math.atan2(height, half);
    return mergeParts([
      {
        geometry: UNIT_BOX,
        position: [-half / 2, height / 2, 0],
        rotation: [0, 0, angle],
        scale: [length, thickness, depth],
      },
      {
        geometry: UNIT_BOX,
        position: [half / 2, height / 2, 0],
        rotation: [0, 0, -angle],
        scale: [length, thickness, depth],
      },
    ]);
  });
}

/** V 形箭头零件 */
export function chevronPart(
  width: number,
  height: number,
  thickness: number,
  depth: number,
  x: number,
  y: number,
  z: number,
  color?: number,
  rotation?: Vec3,
): GeometryPart {
  return part(chevronGeometry(width, height, thickness, depth), color, [x, y, z], rotation);
}

/** 合并多色零件为单个非索引几何（含 uv 与顶点色） */
export function merge(parts: readonly GeometryPart[]): THREE.BufferGeometry {
  return mergeParts(parts);
}

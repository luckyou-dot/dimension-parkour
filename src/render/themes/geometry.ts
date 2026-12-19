import * as THREE from 'three';

/** 待合并的子几何：单位几何 + 摆放（位置 / 欧拉角 / 缩放）+ 可选顶点色 */
export interface GeometryPart {
  readonly geometry: THREE.BufferGeometry;
  readonly position?: readonly [number, number, number];
  readonly rotation?: readonly [number, number, number];
  readonly scale?: readonly [number, number, number];
  /** 顶点色（sRGB 十六进制）；缺省不写入颜色属性 */
  readonly color?: number;
}

/**
 * 把若干子几何烘焙成一个非索引 BufferGeometry（position + normal [+ uv] [+ color]），
 * 用于路侧元素的单次实例化绘制 / 纸雕模型的单次绘制合并。
 * 任意子几何带 `uv` 时，结果为所有顶点写 uv（缺 uv 的子几何补 0）；
 * 任意子几何带 `color` 时，结果为所有顶点写颜色属性。
 */
export function mergeParts(parts: readonly GeometryPart[]): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const withColors = parts.some((part) => part.color !== undefined);
  const withUvs = parts.some((part) => part.geometry.getAttribute('uv') !== undefined);
  const vertex = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const partMatrix = new THREE.Matrix4();
  const normalMatrix = new THREE.Matrix3();
  const translation = new THREE.Vector3();
  const scaling = new THREE.Vector3();
  const euler = new THREE.Euler();
  const quaternion = new THREE.Quaternion();
  const color = new THREE.Color();
  const white = new THREE.Color(0xffffff);

  for (const part of parts) {
    const source = part.geometry.index === null ? part.geometry : part.geometry.toNonIndexed();
    const sourcePosition = source.getAttribute('position');
    const sourceNormal = source.getAttribute('normal');
    const sourceUv = source.getAttribute('uv');
    const [px, py, pz] = part.position ?? [0, 0, 0];
    const [rx, ry, rz] = part.rotation ?? [0, 0, 0];
    const [sx, sy, sz] = part.scale ?? [1, 1, 1];
    translation.set(px, py, pz);
    scaling.set(sx, sy, sz);
    quaternion.setFromEuler(euler.set(rx, ry, rz));
    partMatrix.compose(translation, quaternion, scaling);
    normalMatrix.getNormalMatrix(partMatrix);
    if (withColors) color.setHex(part.color ?? 0xffffff);
    for (let i = 0; i < sourcePosition.count; i += 1) {
      vertex.fromBufferAttribute(sourcePosition, i).applyMatrix4(partMatrix);
      normal.fromBufferAttribute(sourceNormal, i).applyMatrix3(normalMatrix).normalize();
      positions.push(vertex.x, vertex.y, vertex.z);
      normals.push(normal.x, normal.y, normal.z);
      if (withColors) {
        const c = part.color === undefined ? white : color;
        colors.push(c.r, c.g, c.b);
      }
      if (withUvs) {
        if (sourceUv !== undefined) uvs.push(sourceUv.getX(i), sourceUv.getY(i));
        else uvs.push(0, 0);
      }
    }
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  if (withUvs) merged.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  if (withColors) merged.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return merged;
}

/**
 * 纸雕箭头（速度带）：平躺在地面上、指向 +Z 的双层 V 形（大 V 在前、小 V 在后，
 * 单位尺寸 x∈[-0.5,0.5]、z∈[-0.5,0.5]），实例化时按（赛道宽 × 高度 × 长度）缩放。
 */
export function createChevronGeometry(): THREE.BufferGeometry {
  return mergeParts([
    {
      geometry: new THREE.BoxGeometry(0.18, 1, 0.72),
      position: [-0.25, 0, 0.2],
      rotation: [0, -0.56, 0],
    },
    {
      geometry: new THREE.BoxGeometry(0.18, 1, 0.72),
      position: [0.25, 0, 0.2],
      rotation: [0, 0.56, 0],
    },
    {
      geometry: new THREE.BoxGeometry(0.15, 1, 0.52),
      position: [-0.21, 0, -0.3],
      rotation: [0, -0.56, 0],
    },
    {
      geometry: new THREE.BoxGeometry(0.15, 1, 0.52),
      position: [0.21, 0, -0.3],
      rotation: [0, 0.56, 0],
    },
  ]);
}

/**
 * 赛道边柱（纸雕提灯柱，高 1.2m、底在 y = 0、居中于原点）：
 * 石座 + 藏青灯杆 + 朱红纸灯笼 + 杏黄顶饰，顶点色烘焙进单个几何体供实例化绘制。
 */
export function createLanternPostGeometry(): THREE.BufferGeometry {
  const red = 0xc2452d;
  const navy = 0x2f5d8a;
  const cream = 0xfff1dc;
  const stone = 0x8d7b5e;
  const amber = 0xf2b544;
  return mergeParts([
    { geometry: new THREE.BoxGeometry(0.34, 0.1, 0.34), position: [0, 0.05, 0], color: stone },
    { geometry: new THREE.BoxGeometry(0.24, 0.07, 0.24), position: [0, 0.13, 0], color: cream },
    { geometry: new THREE.BoxGeometry(0.09, 0.84, 0.09), position: [0, 0.58, 0], color: navy },
    // 灯笼
    {
      geometry: new THREE.CylinderGeometry(0.13, 0.16, 0.26, 8),
      position: [0, 1.03, 0],
      color: red,
    },
    { geometry: new THREE.BoxGeometry(0.3, 0.055, 0.3), position: [0, 1.17, 0], color: cream },
    { geometry: new THREE.BoxGeometry(0.26, 0.045, 0.26), position: [0, 0.89, 0], color: cream },
    // 灯面亮芯（四面小金片）
    { geometry: new THREE.BoxGeometry(0.12, 0.14, 0.34), position: [0, 1.03, 0], color: amber },
    { geometry: new THREE.BoxGeometry(0.34, 0.14, 0.12), position: [0, 1.03, 0], color: amber },
    { geometry: new THREE.OctahedronGeometry(0.08, 0), position: [0, 1.26, 0], color: amber },
  ]);
}

/**
 * 连续起伏剪影（山脊）：沿 z ∈ [0, length] 每 `segments` 段取一次高度，
 * `heightAt(t)` 必须以 1 为周期（t ∈ [0, 1]），两份副本首尾相接才无缝。
 */
export function createRidgeSilhouette(
  length: number,
  segments: number,
  baseY: number,
  heightAt: (t: number) => number,
): THREE.BufferGeometry {
  const step = length / segments;
  const positions: number[] = [];
  for (let i = 0; i < segments; i += 1) {
    const z0 = i * step;
    const z1 = z0 + step;
    const h0 = heightAt(i / segments);
    const h1 = heightAt((i + 1) / segments);
    positions.push(0, baseY, z0, 0, baseY, z1, 0, h0, z0, 0, baseY, z1, 0, h1, z1, 0, h0, z0);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return geometry;
}

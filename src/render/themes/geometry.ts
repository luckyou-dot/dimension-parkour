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
 * 把若干子几何烘焙成一个非索引 BufferGeometry（position + normal [+ color]），
 * 用于路侧元素的单次实例化绘制。任意子几何带 `color` 时，结果为所有顶点写颜色属性。
 */
export function mergeParts(parts: readonly GeometryPart[]): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const withColors = parts.some((part) => part.color !== undefined);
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
    }
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  if (withColors) merged.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return merged;
}

/**
 * 纸雕箭头（速度带）：平躺在地面上、指向 +Z 的 V 形双翼（单位尺寸 x∈[-0.5,0.5]、z∈[-0.5,0.5]），
 * 用两个旋转的细长盒合并；实例化时按（赛道宽 × 高度 × 长度）缩放。
 */
export function createChevronGeometry(): THREE.BufferGeometry {
  return mergeParts([
    {
      geometry: new THREE.BoxGeometry(0.17, 1, 1),
      position: [-0.25, 0, 0],
      rotation: [0, -0.56, 0],
    },
    {
      geometry: new THREE.BoxGeometry(0.17, 1, 1),
      position: [0.25, 0, 0],
      rotation: [0, 0.56, 0],
    },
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

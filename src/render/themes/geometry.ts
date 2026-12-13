import * as THREE from 'three';

/** 待合并的子几何：单位几何 + 摆放（位置 / 欧拉角 / 缩放），合并结果不保留子几何的索引 */
export interface GeometryPart {
  readonly geometry: THREE.BufferGeometry;
  readonly position?: readonly [number, number, number];
  readonly rotation?: readonly [number, number, number];
  readonly scale?: readonly [number, number, number];
}

/** 把若干子几何烘焙成一个非索引 BufferGeometry（position + normal），用于路侧元素的单次实例化绘制 */
export function mergeParts(parts: readonly GeometryPart[]): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const vertex = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const partMatrix = new THREE.Matrix4();
  const normalMatrix = new THREE.Matrix3();
  const translation = new THREE.Vector3();
  const scaling = new THREE.Vector3();
  const euler = new THREE.Euler();
  const quaternion = new THREE.Quaternion();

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
    for (let i = 0; i < sourcePosition.count; i += 1) {
      vertex.fromBufferAttribute(sourcePosition, i).applyMatrix4(partMatrix);
      normal.fromBufferAttribute(sourceNormal, i).applyMatrix3(normalMatrix).normalize();
      positions.push(vertex.x, vertex.y, vertex.z);
      normals.push(normal.x, normal.y, normal.z);
    }
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return merged;
}

/** 按高度写顶点色（底色 → 顶色），配合 vertexColors 材质做水墨式的「下浓上淡」 */
export function tintByHeight(
  geometry: THREE.BufferGeometry,
  bottom: number,
  top: number,
): THREE.BufferGeometry {
  const position = geometry.getAttribute('position');
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < position.count; i += 1) {
    const y = position.getY(i);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const span = Math.max(maxY - minY, 1e-6);
  const low = new THREE.Color(bottom);
  const high = new THREE.Color(top);
  const color = new THREE.Color();
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i += 1) {
    color.lerpColors(low, high, (position.getY(i) - minY) / span);
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

/**
 * 阶梯状剪影（楼群）：在 YZ 平面上沿 z ∈ [0, length] 铺 `blocks` 个矩形，块高由 `heightAt` 给出。
 * 只用于远景层，双面材质渲染。
 */
export function createSteppedSilhouette(
  length: number,
  blocks: number,
  baseY: number,
  heightAt: (index: number) => number,
): THREE.BufferGeometry {
  const step = length / blocks;
  const positions: number[] = [];
  for (let i = 0; i < blocks; i += 1) {
    const z0 = i * step;
    const z1 = z0 + step;
    const top = heightAt(i);
    positions.push(0, baseY, z0, 0, baseY, z1, 0, top, z0, 0, baseY, z1, 0, top, z1, 0, top, z0);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return geometry;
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

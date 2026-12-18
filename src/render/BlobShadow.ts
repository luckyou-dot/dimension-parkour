import * as THREE from 'three';

/** 柔和接触阴影贴图（径向渐变）：64×64 RGBA，中心不透明、边缘透明 */
function createSoftDiscTexture(): THREE.DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = ((x + 0.5) / size) * 2 - 1;
      const dy = ((y + 0.5) / size) * 2 - 1;
      const d = Math.min(1, Math.hypot(dx, dy));
      const a = (1 - d) * (1 - d) * (3 - 2 * (1 - d));
      const index = (y * size + x) * 4;
      data[index] = 255;
      data[index + 1] = 255;
      data[index + 2] = 255;
      data[index + 3] = Math.round(a * 255);
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/**
 * blob 接触阴影：代替实时阴影的一张贴地半透明柔边圆片（P7 改为径向渐变软边贴图）。
 * 与实时阴影叠加：实时阴影给出方向感，blob 强化脚底接触，跳起时变淡。
 */
export class BlobShadow {
  public readonly mesh: THREE.Mesh;
  private readonly material: THREE.MeshBasicMaterial;

  constructor(radius: number) {
    const geometry = new THREE.CircleGeometry(radius, 24);
    geometry.rotateX(-Math.PI / 2);

    this.material = new THREE.MeshBasicMaterial({
      color: 0x000000,
      map: createSoftDiscTexture(),
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    });

    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.position.y = 0.02;
    this.mesh.renderOrder = 1;
  }

  setPosition(x: number, z: number): void {
    this.mesh.position.x = x;
    this.mesh.position.z = z;
  }

  /** 离地越高阴影越淡 */
  setOpacity(opacity: number): void {
    this.material.opacity = opacity;
  }

  /** 阴影色调（P7：跟随外观的暗色） */
  setTone(color: THREE.ColorRepresentation): void {
    this.material.color.set(color);
  }
}

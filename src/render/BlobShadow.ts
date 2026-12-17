import * as THREE from 'three';

/** blob 阴影：代替实时阴影的一张贴地半透明圆片。 */
export class BlobShadow {
  public readonly mesh: THREE.Mesh;
  private readonly material: THREE.MeshBasicMaterial;

  constructor(radius: number) {
    const geometry = new THREE.CircleGeometry(radius, 24);
    geometry.rotateX(-Math.PI / 2);

    this.material = new THREE.MeshBasicMaterial({
      color: 0x000000,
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

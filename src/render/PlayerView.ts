import * as THREE from 'three';
import { CONFIG } from '../app/config';
import { BlobShadow } from './BlobShadow';

/** 占位角色配色（取自首个主题「霓虹折纸」）；P7 换 GLB 时由 AssetLoader 接管外观 */
const BODY_COLOR = 0x37f5d4;

/**
 * 角色视图：与碰撞体尺寸一致的胶囊 + blob 阴影。
 * P2 只负责位置同步；程序化动画（拉伸 / 压缩 / 跑动摆动）按计划在 P8 加入。
 */
export class PlayerView {
  public readonly mesh: THREE.Mesh;
  public readonly shadow: BlobShadow;
  private readonly standHeight: number;

  constructor(scene: THREE.Scene) {
    const { radius, standHeight } = CONFIG.player;
    this.standHeight = standHeight;

    const geometry = new THREE.CapsuleGeometry(radius, standHeight - radius * 2, 8, 16);
    const material = new THREE.MeshStandardMaterial({
      color: BODY_COLOR,
      roughness: 0.4,
      metalness: 0.1,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.position.set(0, standHeight / 2, 0);

    this.shadow = new BlobShadow(radius * 1.4);
    scene.add(this.mesh, this.shadow.mesh);
  }

  update(x: number, z: number): void {
    this.mesh.position.set(x, this.standHeight / 2, z);
    this.shadow.setPosition(x, z);
  }
}

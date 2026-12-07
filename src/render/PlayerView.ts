import * as THREE from 'three';
import { CONFIG } from '../app/config';
import { clamp } from '../core/math';
import { BlobShadow } from './BlobShadow';

/** 占位角色配色（取自首个主题「霓虹折纸」）；P7 换 GLB 时由 AssetLoader 接管外观 */
const BODY_COLOR = 0x37f5d4;

export interface PlayerViewState {
  readonly x: number;
  /** 脚底高度（m） */
  readonly y: number;
  readonly z: number;
  /** 当前碰撞高度（站立 1.8 / 滑铲 0.9） */
  readonly height: number;
  /** 脚下地面高度；null 表示断崖（隐藏 blob 阴影） */
  readonly groundY: number | null;
  /** 受击闪红剩余时间（s）；仅表现，不是无敌 */
  readonly hurtFlashRemaining: number;
}

/**
 * 角色视图：与碰撞体尺寸一致的胶囊 + blob 阴影。
 * P3 根据 PlayerController 的脚底 y / 当前高度同步位置与滑铲压缩，受击前 0.25s 闪红。
 * 程序化动画（拉伸 / 压缩 / 跑动摆动）按计划在 P8 加入。
 */
export class PlayerView {
  public readonly mesh: THREE.Mesh;
  public readonly shadow: BlobShadow;
  private readonly material: THREE.MeshStandardMaterial;
  private readonly standHeight: number;
  private elapsed = 0;

  constructor(scene: THREE.Scene) {
    const { radius, standHeight } = CONFIG.player;
    this.standHeight = standHeight;

    const geometry = new THREE.CapsuleGeometry(radius, standHeight - radius * 2, 8, 16);
    this.material = new THREE.MeshStandardMaterial({
      color: BODY_COLOR,
      emissive: 0xff3b30,
      emissiveIntensity: 0,
      roughness: 0.4,
      metalness: 0.1,
    });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.position.set(0, standHeight / 2, 0);

    this.shadow = new BlobShadow(radius * 1.4);
    scene.add(this.mesh, this.shadow.mesh);
  }

  update(state: PlayerViewState, frameDelta: number): void {
    this.elapsed += Math.max(frameDelta, 0);

    // 滑铲时纵向压缩胶囊；底部始终贴合脚底 y
    this.mesh.scale.y = clamp(state.height / this.standHeight, 0.1, 1.2);
    this.mesh.position.set(state.x, state.y + state.height / 2, state.z);

    if (state.groundY === null) {
      this.shadow.mesh.visible = false;
    } else {
      this.shadow.mesh.visible = true;
      this.shadow.mesh.position.y = state.groundY + 0.02;
      this.shadow.setPosition(state.x, state.z);
      const heightAboveGround = Math.max(0, state.y - state.groundY);
      this.shadow.setOpacity(clamp(0.35 - heightAboveGround * 0.1, 0.08, 0.35));
    }

    // 受击反馈：命中后 0.25s 闪红（完整闪白 / 轮廓 / 镜头震动在 P8）
    const flashing = state.hurtFlashRemaining > 0;
    this.material.emissiveIntensity = flashing
      ? (Math.sin(this.elapsed * 45) * 0.5 + 0.5) * 0.7
      : 0;
  }
}

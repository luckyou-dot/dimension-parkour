import * as THREE from 'three';
import { CONFIG } from '../app/config';
import { clamp } from '../core/math';
import type { AppearanceDefinition } from '../gameplay/appearanceCatalog';
import { BlobShadow } from './BlobShadow';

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

interface TrackedMaterial {
  readonly material: THREE.MeshStandardMaterial;
  readonly baseEmissive: THREE.Color;
  readonly baseIntensity: number;
}

/**
 * 角色视图（P7 改为按外观装配）：
 * - `setCharacter(root)` 接收 AssetLoader 加载的 GLB 或 ProceduralCharacter 程序化模型；
 *   未加载完成前 App 会先装配程序化占位模型，不依赖任何模型文件也能显示；
 * - 碰撞始终是代码里的胶囊（参见 FILE_STRUCTURE 硬规则 7），三个外观的尺寸 / 位置同步完全一致；
 * - 滑铲时按当前碰撞高度纵向压缩、受击 0.25s 闪红（保留原有表现）。
 */
export class PlayerView {
  public readonly group: THREE.Group;
  public readonly shadow: BlobShadow;
  private readonly standHeight: number;
  private readonly hurtColor = new THREE.Color(0xff3b30);
  private tracked: TrackedMaterial[] = [];
  private elapsed = 0;
  private character: THREE.Object3D | null = null;
  private appearanceId: string | null = null;
  private source: 'procedural' | 'glb' = 'procedural';

  constructor(scene: THREE.Scene) {
    this.standHeight = CONFIG.player.standHeight;
    this.group = new THREE.Group();
    this.group.name = 'player';
    scene.add(this.group);
    this.shadow = new BlobShadow(CONFIG.player.radius * 1.4);
    scene.add(this.shadow.mesh);
  }

  /** 切换 / 装配外观模型（可反复调用；旧模型会被移除） */
  setCharacter(root: THREE.Object3D, appearance: AppearanceDefinition, source: 'procedural' | 'glb' = 'procedural'): void {
    if (this.character !== null) {
      this.group.remove(this.character);
    }
    this.appearanceId = appearance.id;
    this.source = source;
    this.character = root;
    this.group.add(root);
    this.tracked = [];
    root.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const rawMaterial: unknown = object.material;
      const material = Array.isArray(rawMaterial) ? (rawMaterial[0] as unknown) : rawMaterial;
      if (material instanceof THREE.MeshStandardMaterial) {
        this.tracked.push({
          material,
          baseEmissive: material.emissive.clone(),
          baseIntensity: material.emissiveIntensity,
        });
      }
    });
    // 阴影色调跟随外观（贴合地面、只作氛围提示）
    this.shadow.setTone(appearance.palette.shadow);
  }

  /** 当前显示的外观 id（调试面板与冒烟用） */
  get currentAppearance(): string {
    return this.appearanceId ?? 'none';
  }

  /** 当前模型来源：glb / procedural（加载失败自动兜底） */
  get currentSource(): string {
    return this.source;
  }

  update(state: PlayerViewState, frameDelta: number): void {
    this.elapsed += Math.max(frameDelta, 0);

    // 滑铲时纵向压缩模型；底部始终贴合脚底 y
    this.group.scale.y = clamp(state.height / this.standHeight, 0.1, 1.2);
    this.group.position.set(state.x, state.y, state.z);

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
    const pulse = flashing ? (Math.sin(this.elapsed * 45) * 0.5 + 0.5) * 0.7 : 0;
    for (const entry of this.tracked) {
      if (flashing) {
        entry.material.emissive.copy(this.hurtColor);
        entry.material.emissiveIntensity = pulse;
      } else {
        entry.material.emissive.copy(entry.baseEmissive);
        entry.material.emissiveIntensity = entry.baseIntensity;
      }
    }
  }
}

import type * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import type { AppearanceDefinition } from '../gameplay/appearanceCatalog';
import { buildProceduralCharacter } from './ProceduralCharacter';

export interface LoadedCharacter {
  readonly root: THREE.Group;
  /** 来源：glb = 模型文件加载成功；procedural = 程序化兜底 */
  readonly source: 'glb' | 'procedural';
  readonly appearanceId: string;
}

/**
 * 资产加载器（P7）：GLB 走 `GLTFLoader`，需要多次实例化时用 `SkeletonUtils.clone` 克隆（骨骼安全）。
 * 加载失败（文件不存在 / 解析失败）时一律用程序化角色兜底，不抛错、不阻塞界面。
 * 模型路径由 `appearances.json` 指定（`./assets/models/*.glb` → `public/assets/models/`），运行时零外链。
 */
export class AssetLoader {
  private readonly loader = new GLTFLoader();
  private readonly cache = new Map<string, Promise<THREE.Group | null>>();

  async loadCharacter(
    appearance: AppearanceDefinition,
    standHeight: number,
  ): Promise<LoadedCharacter> {
    const model = await this.loadModel(appearance.model);
    if (model !== null) {
      const root = SkeletonUtils.clone(model) as THREE.Group;
      root.name = `glb-${appearance.id}`;
      return { root, source: 'glb', appearanceId: appearance.id };
    }
    return {
      root: buildProceduralCharacter(appearance, standHeight),
      source: 'procedural',
      appearanceId: appearance.id,
    };
  }

  /** 读取并缓存 GLB 原型（只读模板，每次实例化都 clone） */
  private loadModel(url: string): Promise<THREE.Group | null> {
    const cached = this.cache.get(url);
    if (cached !== undefined) return cached;
    const promise = new Promise<THREE.Group | null>((resolve) => {
      this.loader.load(
        url,
        (gltf: GLTF) => {
          resolve(gltf.scene);
        },
        undefined,
        () => {
          resolve(null);
        },
      );
    });
    this.cache.set(url, promise);
    return promise;
  }
}

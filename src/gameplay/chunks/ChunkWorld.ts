import { CONFIG } from '../../app/config';
import type { Aabb } from '../../core/collision/shapes';
import type { CollisionWorld } from '../PlayerController';
import type { ChunkRuntime } from './ChunkRuntime';

/**
 * 当前激活 chunk 的碰撞世界：地面（断崖）与障碍盒。
 * 坐标是路径相对坐标（x 为相对中心线的车道偏移），2D 时所有车道障碍统一投影到中央车道。
 * chunk 集合变化时由 ChunkSpawner 调用 sync 标记重建，查询时再合并，避免逐帧分配。
 */
export class ChunkWorld implements CollisionWorld {
  private chunks: readonly ChunkRuntime[] = [];
  private projected2d = false;
  private dirty = true;
  private readonly solids3d: Aabb[] = [];
  private readonly hazards3d: Aabb[] = [];
  private readonly lethal3d: Aabb[] = [];
  private readonly solids2d: Aabb[] = [];
  private readonly hazards2d: Aabb[] = [];
  private readonly lethal2d: Aabb[] = [];

  sync(chunks: readonly ChunkRuntime[]): void {
    this.chunks = chunks;
    this.dirty = true;
  }

  setProjected2d(value: boolean): void {
    this.projected2d = value;
  }

  get solids(): readonly Aabb[] {
    this.rebuild();
    return this.projected2d ? this.solids2d : this.solids3d;
  }

  get hazards(): readonly Aabb[] {
    this.rebuild();
    return this.projected2d ? this.hazards2d : this.hazards3d;
  }

  get lethalHazards(): readonly Aabb[] {
    this.rebuild();
    return this.projected2d ? this.lethal2d : this.lethal3d;
  }

  groundHeightAt(_x: number, z: number): number | null {
    for (const chunk of this.chunks) {
      if (z < chunk.startZ || z > chunk.endZ) continue;
      for (const gap of chunk.gaps) {
        if (z >= gap.start && z <= gap.end) return null;
      }
      break;
    }
    return CONFIG.world.groundY;
  }

  private rebuild(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.solids3d.length = 0;
    this.hazards3d.length = 0;
    this.lethal3d.length = 0;
    this.solids2d.length = 0;
    this.hazards2d.length = 0;
    this.lethal2d.length = 0;
    for (const chunk of this.chunks) {
      this.solids3d.push(...chunk.solids3d);
      this.hazards3d.push(...chunk.hazards3d);
      this.lethal3d.push(...chunk.lethal3d);
      this.solids2d.push(...chunk.solids2d);
      this.hazards2d.push(...chunk.hazards2d);
      this.lethal2d.push(...chunk.lethal2d);
    }
  }
}

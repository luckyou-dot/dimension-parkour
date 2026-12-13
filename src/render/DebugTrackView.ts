import type * as THREE from 'three';
import type { DebugObstacle } from '../app/debugTrack';
import { ObstacleVisualFactory, type ObstacleVisual } from './ObstacleVisual';

/**
 * 临时调试轨道视图（P3 / `?track=debug`）：把 DEBUG_OBSTACLES 渲染成低梁 / 立柱 / 断崖标记。
 * 外观与 chunk 场景共用 `ObstacleVisualFactory`（同一套占位外观与尺寸）。
 */
export class DebugTrackView {
  private readonly visuals: ObstacleVisual[] = [];

  constructor(scene: THREE.Scene, obstacles: readonly DebugObstacle[], clipPlanes: THREE.Plane[]) {
    const factory = new ObstacleVisualFactory(clipPlanes);
    for (const obstacle of obstacles) {
      const visual = factory.create({
        kind: obstacle.kind,
        lane: obstacle.lane,
        depth: obstacle.depth,
        dimension: '3d',
      });
      // 调试轨道中心线恒为 x = 0
      visual.root.position.z = obstacle.z;
      this.visuals.push(visual);
      scene.add(visual.root);
    }
    this.setView2d(false);
  }

  setView2d(value: boolean): void {
    for (const visual of this.visuals) visual.setView2d(value);
  }
}

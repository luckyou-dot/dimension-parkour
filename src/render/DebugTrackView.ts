import type * as THREE from 'three';
import type { ObstacleRuntime } from '../gameplay/chunks/obstacles/ObstacleTypes';
import { ObstacleViewFactory, type ObstacleView } from './ObstacleView';

/**
 * 临时调试轨道视图（P3 / `?track=debug`）：把调试轨道的障碍实例渲染出来。
 * 外观与 chunk 场景共用 `ObstacleViewFactory`。**P6 完成后随调试轨道一起删除。**
 */
export class DebugTrackView {
  private readonly visuals: ObstacleView[] = [];

  constructor(
    scene: THREE.Scene,
    obstacles: readonly ObstacleRuntime[],
    clipPlanes: THREE.Plane[],
  ) {
    const factory = new ObstacleViewFactory(clipPlanes);
    for (const obstacle of obstacles) {
      const visual = factory.create(obstacle, '3d');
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

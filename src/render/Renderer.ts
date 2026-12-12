import * as THREE from 'three';
import { CONFIG } from '../app/config';

export interface RenderStats {
  drawCalls: number;
  triangles: number;
}

/**
 * WebGLRenderer 封装：像素比上限 2、关闭实时阴影（用 blob 阴影代替）、resize 处理。
 */
export class Renderer {
  public readonly webgl: THREE.WebGLRenderer;
  /** 尺寸变化回调，供相机更新宽高比 */
  public onResize: ((width: number, height: number) => void) | null = null;

  private width = 1;
  private height = 1;

  constructor(private readonly container: HTMLElement) {
    this.webgl = new THREE.WebGLRenderer({
      antialias: CONFIG.renderer.antialias,
      powerPreference: 'high-performance',
    });
    this.webgl.shadowMap.enabled = false;
    // 2D 切片裁剪改用材质级 localClipping：只裁赛道装饰 / 障碍，背墙与走廊保持完整
    this.webgl.localClippingEnabled = true;

    this.container.appendChild(this.webgl.domElement);
    window.addEventListener('resize', this.handleResize);
    this.handleResize();
  }

  get aspect(): number {
    return this.width / this.height;
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    this.webgl.render(scene, camera);
  }

  getStats(): RenderStats {
    const { calls, triangles } = this.webgl.info.render;
    return { drawCalls: calls, triangles };
  }

  dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    this.webgl.dispose();
    this.webgl.domElement.remove();
  }

  private readonly handleResize = (): void => {
    this.width = Math.max(1, this.container.clientWidth || window.innerWidth);
    this.height = Math.max(1, this.container.clientHeight || window.innerHeight);
    // 每次 resize 重读像素比：跨屏拖动或系统缩放变化后画布仍保持清晰
    this.webgl.setPixelRatio(Math.min(window.devicePixelRatio || 1, CONFIG.renderer.maxPixelRatio));
    this.webgl.setSize(this.width, this.height);
    this.onResize?.(this.width, this.height);
  };
}

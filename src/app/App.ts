import { CONFIG } from './config';
import { DebugPanel, type DebugStats } from './DebugPanel';
import { EventBus, type GameEventBus } from './EventBus';
import { GameLoop } from './GameLoop';
import { Renderer } from '../render/Renderer';
import { GameScene } from '../render/SceneBuilder';
import { UIRoot } from '../ui/UIRoot';

/**
 * 应用装配：渲染器、场景、主循环、UI 覆盖层与调试面板。
 * P1 阶段只有空场景；玩法系统从 P2 起接入。
 */
export class App {
  private readonly events: GameEventBus = new EventBus();
  private readonly ui: UIRoot;
  private readonly renderer: Renderer;
  private readonly scene: GameScene;
  private readonly loop: GameLoop;
  private readonly debug: DebugPanel | null;
  private firstFrameRendered = false;

  constructor(appRoot: HTMLElement, uiRoot: HTMLElement) {
    this.ui = new UIRoot(uiRoot);
    this.renderer = new Renderer(appRoot);
    this.scene = new GameScene();

    this.renderer.onResize = (width, height) => {
      this.scene.setAspect(width / height);
    };
    this.scene.setAspect(this.renderer.aspect);

    this.debug = import.meta.env.DEV
      ? new DebugPanel(uiRoot, () => this.collectDebugStats())
      : null;

    this.loop = new GameLoop({
      fixedUpdate: (dt) => this.fixedUpdate(dt),
      render: (alpha, frameDelta, logicSteps) => this.render(alpha, frameDelta, logicSteps),
    });
  }

  start(): void {
    this.ui.showLoading();
    this.loop.start();
  }

  /** 固定步长逻辑更新。P2 起：RunManager / PlayerController 等在这里推进。 */
  private fixedUpdate(_dt: number): void {
    // P1：空场景，无玩法逻辑
  }

  private render(alpha: number, frameDelta: number, logicSteps: number): void {
    this.renderer.render(this.scene.scene, this.scene.camera);
    this.debug?.update(frameDelta, logicSteps, alpha);

    if (!this.firstFrameRendered) {
      this.firstFrameRendered = true;
      this.ui.hideLoading();
      this.events.emit('app:ready', { timestampMs: performance.now() });
    }
  }

  private collectDebugStats(): DebugStats {
    const stats = this.renderer.getStats();
    return {
      drawCalls: stats.drawCalls,
      triangles: stats.triangles,
      // 以下字段由后续阶段的玩法系统填充
    };
  }

  /** 供后续阶段读取配置与事件总线的入口 */
  get config(): typeof CONFIG {
    return CONFIG;
  }

  get eventBus(): GameEventBus {
    return this.events;
  }
}

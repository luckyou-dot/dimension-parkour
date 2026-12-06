import { lerp } from '../core/math';
import { LaneSystem } from '../gameplay/LaneSystem';
import { RunManager, speedRatioAt } from '../gameplay/RunManager';
import { CameraRig } from '../render/CameraRig';
import { PlayerView } from '../render/PlayerView';
import { Renderer } from '../render/Renderer';
import { GameScene } from '../render/SceneBuilder';
import { SpeedLines } from '../render/SpeedLines';
import { TrackView } from '../render/TrackView';
import { UIRoot } from '../ui/UIRoot';
import { CONFIG } from './config';
import { DebugPanel, type DebugStats } from './DebugPanel';
import { EventBus, type GameEventBus } from './EventBus';
import { GameLoop } from './GameLoop';
import { Input, type InputAction, type InputPhase } from './Input';

/**
 * 应用装配：渲染器、场景、相机、玩法系统（P2：自动前进 + 三车道）、HUD 与调试面板。
 */
export class App {
  private readonly events: GameEventBus = new EventBus();
  private readonly ui: UIRoot;
  private readonly renderer: Renderer;
  private readonly scene: GameScene;
  private readonly cameraRig: CameraRig;
  private readonly trackView: TrackView;
  private readonly playerView: PlayerView;
  private readonly speedLines: SpeedLines;
  private readonly input: Input;
  private readonly run = new RunManager();
  private readonly lanes = new LaneSystem();
  private readonly loop: GameLoop;
  private readonly debug: DebugPanel | null;
  private firstFrameRendered = false;
  private paused = false;

  /** 渲染插值用：上一个逻辑步与当前逻辑步的位置 */
  private previousX = 0;
  private previousZ = 0;
  private currentX = 0;
  private currentZ = 0;

  constructor(appRoot: HTMLElement, uiRoot: HTMLElement) {
    this.ui = new UIRoot(uiRoot);
    this.renderer = new Renderer(appRoot);
    this.scene = new GameScene();
    this.cameraRig = new CameraRig(this.renderer.aspect);
    this.trackView = new TrackView(this.scene.scene);
    this.playerView = new PlayerView(this.scene.scene);
    this.speedLines = new SpeedLines(this.scene.scene);
    this.input = new Input();
    this.input.onAction(this.handleAction);

    this.renderer.onResize = (width, height) => {
      this.cameraRig.setAspect(width / height);
    };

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

  /** 固定步长逻辑更新：先记录插值起点，再推进玩法。 */
  private fixedUpdate(dt: number): void {
    this.previousX = this.currentX;
    this.previousZ = this.currentZ;

    this.run.advance(dt);
    this.lanes.update(dt);

    this.currentX = this.lanes.x;
    this.currentZ = this.run.z;
  }

  private render(alpha: number, frameDelta: number, logicSteps: number): void {
    const x = lerp(this.previousX, this.currentX, alpha);
    const z = lerp(this.previousZ, this.currentZ, alpha);
    const speedRatio = speedRatioAt(this.run.speed);

    this.playerView.update(x, z);
    this.trackView.update(z);
    this.cameraRig.update(x, z, speedRatio, frameDelta);
    this.speedLines.update(z, this.run.speed, speedRatio, frameDelta);
    this.ui.hud.update({ distance: z, speed: this.run.speed, lane: this.lanes.index }, frameDelta);

    this.renderer.render(this.scene.scene, this.cameraRig.camera);
    this.debug?.update(frameDelta, logicSteps, alpha);

    if (!this.firstFrameRendered) {
      this.firstFrameRendered = true;
      this.ui.hideLoading();
      this.events.emit('app:ready', { timestampMs: performance.now() });
    }
  }

  /** P2 响应变道与 Esc 暂停；W / S（P3）与 R（P7）留到对应阶段接入。 */
  private readonly handleAction = (action: InputAction, phase: InputPhase): void => {
    if (phase !== 'press') return;
    if (action === 'pause') {
      this.togglePause();
      return;
    }
    // 暂停期间冻结玩法输入：变道等动作等恢复后再处理
    if (this.paused) return;
    if (action === 'laneLeft') this.lanes.moveLeft();
    if (action === 'laneRight') this.lanes.moveRight();
  };

  /** Esc 最小暂停：停掉主循环（逻辑与计时一起冻结），再按一次从头计时恢复。 */
  private togglePause(): void {
    // 首帧渲染前（加载页）不响应，避免停在永远看不到的场景上
    if (!this.firstFrameRendered) return;

    if (this.paused) {
      this.paused = false;
      this.ui.hidePause();
      this.loop.start();
      return;
    }

    this.paused = true;
    this.loop.stop();
    this.ui.showPause();
  }

  private collectDebugStats(): DebugStats {
    const stats = this.renderer.getStats();
    return {
      drawCalls: stats.drawCalls,
      triangles: stats.triangles,
      distance: this.run.distance,
      speed: this.run.speed,
      lane: this.lanes.index,
      fov: this.cameraRig.fov,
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

import { lerp } from '../core/math';
import { LaneSystem } from '../gameplay/LaneSystem';
import { PlayerController } from '../gameplay/PlayerController';
import { RunManager, speedRatioAt } from '../gameplay/RunManager';
import { CameraRig } from '../render/CameraRig';
import { DebugTrackView } from '../render/DebugTrackView';
import { PlayerView } from '../render/PlayerView';
import { Renderer } from '../render/Renderer';
import { GameScene } from '../render/SceneBuilder';
import { SpeedLines } from '../render/SpeedLines';
import { TrackView } from '../render/TrackView';
import { UIRoot } from '../ui/UIRoot';
import { CONFIG } from './config';
import { DebugPanel, type DebugStats } from './DebugPanel';
import { DebugTrack } from './debugTrack';
import { EventBus, type GameEventBus } from './EventBus';
import { GameLoop } from './GameLoop';
import { Input, type InputAction, type InputPhase } from './Input';

/**
 * 应用装配：渲染器、场景、相机、玩法系统（P2 前进 / 车道，P3 跳跃 / 滑铲 / 受击 / 失败）、
 * HUD、临时调试轨道与调试面板。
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
  private readonly player = new PlayerController(this.run, {
    onStumble: () => this.events.emit('player.stumble', { speed: this.run.speed }),
    onDeath: (reason) => this.events.emit('player.death', { distance: this.player.z, reason }),
  });
  private readonly debugTrack = new DebugTrack();
  private readonly loop: GameLoop;
  private readonly debug: DebugPanel | null;
  private firstFrameRendered = false;
  private paused = false;
  private resultsShown = false;

  /** 渲染插值用：上一个逻辑步与当前逻辑步的位置（含相机额外前移 lead） */
  private previousX = 0;
  private previousY = 0;
  private previousZ = 0;
  private previousLead = 0;
  private currentX = 0;
  private currentY = 0;
  private currentZ = 0;
  private currentLead = 0;

  constructor(appRoot: HTMLElement, uiRoot: HTMLElement) {
    this.ui = new UIRoot(uiRoot);
    this.renderer = new Renderer(appRoot);
    this.scene = new GameScene();
    this.cameraRig = new CameraRig(this.renderer.aspect);
    this.trackView = new TrackView(this.scene.scene);
    // 临时调试轨道只渲染一次；本阶段不需要逐帧更新
    new DebugTrackView(this.scene.scene, this.debugTrack.visuals);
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
    this.previousY = this.currentY;
    this.previousZ = this.currentZ;
    this.previousLead = this.currentLead;

    // 速度钟始终按速度曲线前进；玩家 z 由 PlayerController 推进。
    // 撞上横梁 / 立柱后由失败慢镜头增长 cameraLead，把角色与障碍甩出画面。
    if (!this.player.isDead) {
      this.run.advance(dt);
    }
    this.lanes.update(dt);
    this.player.update(dt, {
      laneX: this.lanes.x,
      laneChanging: this.lanes.isChanging,
      world: this.debugTrack,
    });

    this.currentX = this.lanes.x;
    this.currentY = this.player.y;
    this.currentZ = this.player.z;
    this.currentLead = this.player.lead;

    // 结算时机由 PlayerController 决定：镜头类失败要等镜头把角色甩出画面并停留后
    if (!this.resultsShown && this.player.resultsReady) {
      this.resultsShown = true;
      this.ui.showResults(this.player.z, this.player.deadReason ?? 'fall');
    }
  }

  private render(alpha: number, frameDelta: number, logicSteps: number): void {
    const x = lerp(this.previousX, this.currentX, alpha);
    const y = lerp(this.previousY, this.currentY, alpha);
    const z = lerp(this.previousZ, this.currentZ, alpha);
    const lead = lerp(this.previousLead, this.currentLead, alpha);
    // 相机在角色身后 6.5m，再加被甩开时的额外前移 lead
    const cameraZ = z + lead;
    const speedRatio = speedRatioAt(this.run.speed);

    this.playerView.update(
      {
        x,
        y,
        z,
        height: this.player.height,
        groundY: this.debugTrack.groundHeightAt(x, z),
        hurtFlashRemaining: this.player.hurtFlash,
      },
      frameDelta,
    );
    // 相机 / 赛道 / 风线跟随「角色 z + lead」；角色本体仍画在玩家 z
    this.trackView.update(cameraZ);
    this.cameraRig.update(x, cameraZ, speedRatio, frameDelta);
    this.speedLines.update(cameraZ, this.run.speed, speedRatio, frameDelta);
    this.ui.hud.update(
      {
        distance: z,
        speed: this.player.forwardSpeed,
        lane: this.lanes.index,
        stumbling: this.run.isStumbling,
        blocked: this.player.blockedBySolid,
      },
      frameDelta,
    );

    this.renderer.render(this.scene.scene, this.cameraRig.camera);
    this.debug?.update(frameDelta, logicSteps, alpha);

    if (!this.firstFrameRendered) {
      this.firstFrameRendered = true;
      this.ui.hideLoading();
      this.events.emit('app:ready', { timestampMs: performance.now() });
    }
  }

  /** P3：W 跳跃、S 滑铲（一次按键滑一段）、A/D 变道、Esc 暂停、R 结算重开；无前进 / 停止 / 倒退键。 */
  private readonly handleAction = (action: InputAction, phase: InputPhase): void => {
    // S 是一次性动作：按下触发一次滑铲，松开重新允许下一次；按住不会持续滑铲
    if (action === 'slide') {
      if (phase === 'press') {
        if (!this.paused && !this.player.isDead) this.player.requestSlide();
      } else {
        this.player.releaseSlide();
      }
      return;
    }

    if (phase !== 'press') return;

    if (action === 'pause') {
      if (!this.player.isDead) this.togglePause();
      return;
    }

    // 失败后只响应 R 重开（临时结算；P7 换成完整结算界面）
    if (this.player.isDead) {
      if (action === 'restart') this.restartRun();
      return;
    }

    // 暂停期间冻结玩法输入
    if (this.paused) return;
    if (action === 'jump') this.player.requestJump();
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

  /** 临时结算 → 重开：重置玩法、车道、相机与插值状态（P7 换成完整流程） */
  private restartRun(): void {
    this.run.reset();
    this.lanes.reset();
    this.player.reset();
    this.cameraRig.reset();
    this.resultsShown = false;
    this.ui.hideResults();

    this.previousX = 0;
    this.previousY = 0;
    this.previousZ = 0;
    this.previousLead = 0;
    this.currentX = 0;
    this.currentY = 0;
    this.currentZ = 0;
    this.currentLead = 0;
  }

  private collectDebugStats(): DebugStats {
    const stats = this.renderer.getStats();
    return {
      drawCalls: stats.drawCalls,
      triangles: stats.triangles,
      distance: this.player.z,
      speed: this.player.forwardSpeed,
      worldDistance: this.run.z,
      worldSpeed: this.run.speed,
      lag: this.player.lead,
      blocked: this.player.blockedBySolid,
      lane: this.lanes.index,
      fov: this.cameraRig.fov,
      playerState: this.player.stateLabel,
      playerY: this.player.y,
      playerHeight: this.player.height,
      verticalSpeed: this.player.verticalSpeed,
      grounded: this.player.isGrounded,
      stumblePhase: this.run.stumblePhase,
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

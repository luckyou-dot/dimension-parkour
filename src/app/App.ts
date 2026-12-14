import { smoothStep, speedDipRatio } from '../core/easing';
import { lerp } from '../core/math';
import type { DimensionMode } from '../core/collision/layers';
import { DimensionManager, type DimensionPhase } from '../gameplay/DimensionManager';
import { LaneSystem } from '../gameplay/LaneSystem';
import { PickupManager } from '../gameplay/pickups/PickupManager';
import { PlayerController, type CollisionWorld } from '../gameplay/PlayerController';
import { ProjectileSpawner } from '../gameplay/projectiles/ProjectileSpawner';
import { RunManager, speedRatioAt } from '../gameplay/RunManager';
import { ScoreManager } from '../gameplay/ScoreManager';
import { ChunkSpawner, type SwitchAdjustment } from '../gameplay/chunks/ChunkSpawner';
import { CHUNK_MANIFEST } from '../gameplay/chunks/data';
import { CameraRig } from '../render/CameraRig';
import { ChunkView } from '../render/ChunkView';
import { DebugTrackView } from '../render/DebugTrackView';
import { PickupView } from '../render/PickupView';
import { PlayerView } from '../render/PlayerView';
import { ProjectileView } from '../render/ProjectileView';
import { Renderer } from '../render/Renderer';
import { GameScene } from '../render/SceneBuilder';
import { SideSpeedLines } from '../render/SideSpeedLines';
import { SpeedLines } from '../render/SpeedLines';
import { ThemeManager } from '../render/ThemeManager';
import { UIRoot } from '../ui/UIRoot';
import { CONFIG } from './config';
import { DebugPanel, type DebugStats } from './DebugPanel';
import { DebugTrack } from './debugTrack';
import { EventBus, type GameEventBus } from './EventBus';
import { GameLoop } from './GameLoop';
import { Input, type InputAction, type InputPhase } from './Input';

/** 渲染帧插值用的维度快照（阶段 / 转镜 / 登场线性时间 / 目标 / 切点闪光） */
interface DimensionRenderState {
  phase: DimensionPhase;
  rotateProgress: number;
  entranceTime: number;
  target2d: boolean;
  flash: number;
}

/** 稳定 3D：重开与初始状态 */
function stable3dDimension(): DimensionRenderState {
  return { phase: 'stable', rotateProgress: 1, entranceTime: 1, target2d: false, flash: 0 };
}

/**
 * 换维切点安全由 `switchSafety` 提供：ChunkSpawner 以「保护行程 + 落地反应距离」为落地安全窗，
 * 定案时剔除暂存内容中落在窗内的障碍（构造保证，不再扫描 / 兜底）；
 * 切点前 `速度 × switchApproachLead` 内有障碍时补一段等长的无障碍进场段，切点落在它的末端。
 */

/** dev-only：?startDistance=240 直接从指定距离起跑，仅用于浏览器验证（发布构建恒为 0） */
function parseStartDistance(): number {
  if (!import.meta.env.DEV) return 0;
  const raw = new URLSearchParams(window.location.search).get('startDistance');
  if (raw === null) return 0;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** `?track=debug`：改用 P3 固定调试轨道（生成器只铺无障碍直线 chunk）；P6 删除 */
function parseDebugTrack(): boolean {
  return new URLSearchParams(window.location.search).get('track') === 'debug';
}

/** dev-only：?god=1 不判定障碍与断崖，仅用于浏览器验证 chunk 内容与换维（发布构建恒为 false） */
function parseGodMode(): boolean {
  if (!import.meta.env.DEV) return false;
  return new URLSearchParams(window.location.search).get('god') === '1';
}

/** dev-only 验证用空世界：脚下恒有地面、没有任何障碍 */
const EMPTY_WORLD: CollisionWorld = {
  groundHeightAt: () => 0,
  solids: [],
  hazards: [],
  lethalHazards: [],
  triggers: [],
};

/**
 * 应用装配：渲染器、场景、相机、玩法系统（P2 前进 / 车道，P3 跳跃 / 滑铲 / 受击 / 失败，
 * P4 自动维度切换 / 透视环绕 ↔ 正侧视）、HUD、临时调试轨道与调试面板。
 */
export class App {
  private readonly events: GameEventBus = new EventBus();
  private readonly ui: UIRoot;
  private readonly renderer: Renderer;
  private readonly scene: GameScene;
  private readonly cameraRig: CameraRig;
  private readonly chunkView: ChunkView;
  private readonly theme: ThemeManager;
  private readonly debugTrackView: DebugTrackView | null;
  private readonly playerView: PlayerView;
  private readonly speedLines: SpeedLines;
  private readonly sideSpeedLines: SideSpeedLines;
  private readonly input: Input;
  private readonly run = new RunManager();
  private readonly lanes = new LaneSystem();
  private readonly dimension = new DimensionManager();
  private readonly useDebugTrack = parseDebugTrack();
  private readonly godMode = parseGodMode();
  private readonly spawner = new ChunkSpawner({
    manifest: CHUNK_MANIFEST,
    empty: this.useDebugTrack,
  });
  private readonly startDistance = parseStartDistance();
  private readonly player = new PlayerController(this.run, {
    onStumble: () => this.events.emit('player.stumble', { speed: this.run.speed }),
    onDeath: (reason) => this.events.emit('player.death', { distance: this.player.z, reason }),
  });
  private readonly score = new ScoreManager();
  private readonly pickups = new PickupManager({
    onCollect: (pickup) => {
      if (pickup.kind === 'star') this.score.addStar();
      else this.score.addCoin();
      this.events.emit('pickup.collected', {
        kind: pickup.kind,
        score: this.score.score,
        multiplier: this.score.multiplier,
      });
    },
  });
  private readonly projectiles = new ProjectileSpawner({
    onSpawn: (projectile) =>
      this.events.emit('projectile.spawned', { kind: projectile.kind, lane: projectile.lane }),
  });
  private readonly projectileView: ProjectileView;
  private readonly pickupView: PickupView;
  private readonly debugTrack = new DebugTrack();
  private readonly loop: GameLoop;
  private readonly debug: DebugPanel | null;
  private firstFrameRendered = false;
  private paused = false;
  private resultsShown = false;
  /** 提前 1.5s 的维度切换预警：即将切换到的模式；null = 无预警 */
  private dimensionWarning: DimensionMode | null = null;
  /** 本次换维预警的调整态：normal / deferred（供 HUD 两态文案） */
  private dimensionWarningAdjustment: SwitchAdjustment = 'normal';

  /** 中心线在世界 x 上的位置：弯道上渲染坐标 = 中心线 + 车道偏移 */
  private readonly centerline = (z: number): number => this.spawner.centerlineX(z);

  /** 当前碰撞世界：正式内容用 chunk 生成器，`?track=debug` 用 P3 调试轨道，`?god=1` 不判定障碍 */
  private get world(): CollisionWorld {
    if (this.useDebugTrack) return this.debugTrack;
    return this.godMode ? EMPTY_WORLD : this.spawner.world;
  }

  /** 渲染插值用：上一个逻辑步与当前逻辑步的位置（含相机额外前移 lead）与维度快照 */
  private previousX = 0;
  private previousY = 0;
  private previousZ = 0;
  private previousLead = 0;
  private previousDimension: DimensionRenderState = stable3dDimension();
  private currentX = 0;
  private currentY = 0;
  private currentZ = 0;
  private currentLead = 0;
  private currentDimension: DimensionRenderState = stable3dDimension();
  /** 当前渲染视图是否为 2D 切片视图：在切点原子翻转（不做连续插值） */
  private view2d = false;
  /** 表现用累计时间（s）：飞行物预警闪烁 / 拾取物自转；不参与判定 */
  private viewTime = 0;

  constructor(appRoot: HTMLElement, uiRoot: HTMLElement) {
    this.ui = new UIRoot(uiRoot);
    this.renderer = new Renderer(appRoot);
    this.scene = new GameScene();
    this.cameraRig = new CameraRig(this.renderer.aspect);
    // 主题：背景 / 雾 / 灯光 / 共享赛道材质的调色板 + 远景视差层（P5 第二段）
    this.theme = new ThemeManager(this.scene, this.cameraRig.clippingPlanes);
    // chunk 场景（路面 / 装饰 / 障碍）随生成器变化逐帧同步
    this.chunkView = new ChunkView(this.scene.scene, this.cameraRig.clippingPlanes, this.theme.track);
    // 临时调试轨道只渲染一次；仅 `?track=debug` 下创建
    this.debugTrackView = this.useDebugTrack
      ? new DebugTrackView(this.scene.scene, this.debugTrack.obstacles, this.cameraRig.clippingPlanes)
      : null;
    this.playerView = new PlayerView(this.scene.scene);
    // P6 第二段：飞行物 / 拾取物外观；飞行物生成器作为碰撞源挂进 chunk 世界（2D 投影规则相同）
    this.projectileView = new ProjectileView(this.scene.scene, this.cameraRig.clippingPlanes);
    this.pickupView = new PickupView(this.scene.scene, this.cameraRig.clippingPlanes);
    this.spawner.world.attach(this.projectiles);
    this.speedLines = new SpeedLines(this.scene.scene);
    this.sideSpeedLines = new SideSpeedLines(this.scene.scene);
    this.input = new Input();
    this.input.onAction(this.handleAction);

    // dev-only 起跑距离（浏览器验证用）；发布构建恒为 0
    if (this.startDistance > 0) {
      this.run.warp(this.startDistance);
      this.player.warp(this.startDistance);
      this.score.warp(this.startDistance);
      this.previousZ = this.startDistance;
      this.currentZ = this.startDistance;
      // 从起跑距离重新生成：保持当前 3D，下一次切 2D 取起跑距离起的正常间隔
      this.spawner.reset(this.startDistance);
    }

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
    this.previousDimension = this.currentDimension;

    // chunk 生成器：维护前方内容并定案下一次换维切点；到达切点时开始维度过渡，切到 2D 立即锁中道
    this.spawner.update(this.player.z);
    const switchTo = this.spawner.consumeSwitch(this.player.z);
    if (switchTo !== null && !this.player.isDead) {
      this.dimension.beginSwitch(switchTo, this.lanes.x);
      if (switchTo === '2d') this.lanes.snapToCenter();
      this.events.emit('dimension.switch', { mode: switchTo });
    }
    this.dimension.update(dt);
    // 切点原子切换渲染视图：每次切换只在切点翻转一次（4.5 → 2 不连续插值）
    if (this.dimension.consumeCut()) this.view2d = this.dimension.mode === '2d';
    this.currentDimension = {
      phase: this.dimension.phase,
      rotateProgress: this.dimension.rotateProgress,
      entranceTime: this.dimension.entranceTime,
      target2d: this.dimension.mode === '2d',
      flash: this.dimension.flash,
    };
    // 2D：A/B/C 三车道的横向障碍全部投影到中央 2D 道，碰撞与视觉代理共用同一套投影
    this.debugTrack.setProjected2d(this.dimension.mode === '2d');
    this.spawner.world.setMode(this.dimension.mode);

    // 速度钟始终按速度曲线前进；玩家 z 由 PlayerController 推进。
    // 撞上横梁 / 立柱后由失败慢镜头增长 cameraLead，把角色与障碍甩出画面。
    if (!this.player.isDead) {
      this.run.advance(dt);
    }
    this.lanes.update(dt);

    // 2D 锁中道：x 按 0.15s 收束到 0；3D 原样使用 LaneSystem
    const laneX = this.dimension.constrainLaneX(this.lanes.x);
    // 动态障碍（周期激光 / 摆锤 / 移动块 / 崩塌平台）先于玩家更新；崩塌平台据此判断是否被踩
    this.world.update?.(dt, {
      x: laneX,
      z: this.player.z,
      grounded: this.player.isGrounded,
      bottomY: this.player.y,
    });
    // 飞行物（P6 第二段）：生成 / 推进后把 hazard 盒交给碰撞世界；
    // 维度过渡中、受击恢复中、换维切点附近都不生成（见 ProjectileSpawner）
    if (!this.useDebugTrack) {
      this.projectiles.update(dt, {
        playerZ: this.player.z,
        playerSpeed: this.player.forwardSpeed,
        mode: this.dimension.mode,
        chunks: this.spawner.chunks,
        stable:
          this.dimension.phase === 'stable' && !this.player.isDead && !this.player.blockedBySolid,
        stumbling: this.run.isStumbling,
        playerLane: this.lanes.index,
        upcomingSwitch: this.spawner.upcomingSwitch,
      });
    }
    // 缓拍登场：镜头 / 跑道按缓入缓出曲线（中段 30%、两端回到 100%）推进，角色按脚本速度跑；
    // 角色比镜头多走的距离正好补足「切点构图 → 稳定构图」的相对位移。
    let forwardSpeedOverride: number | undefined;
    if (this.dimension.phase === 'entrance' && !this.player.isDead) {
      const slowSpeed = this.entranceSlowFactorAt(this.dimension.entranceTime) * this.run.speed;
      forwardSpeedOverride = this.entranceRelativeZ() / this.entranceDuration() + slowSpeed;
    }
    this.player.update(dt, {
      laneX,
      laneChanging: this.lanes.isChanging,
      world: this.world,
      // 过渡保护 0.5s：期间不判定障碍（不是受击无敌，坠落仍会结算）
      obstacleChecksEnabled: this.dimension.obstacleChecksEnabled,
      forwardSpeedOverride,
    });

    this.currentX = laneX;
    this.currentY = this.player.y;
    this.currentZ = this.player.z;
    this.currentLead = this.player.lead;

    // 拾取与计分（P6 第二段）：失败后不再收集、也不再得分；调试轨道（?track=debug）不出拾取物
    if (!this.useDebugTrack && !this.player.isDead) {
      this.pickups.sync(this.spawner.chunks);
      this.pickups.update(
        {
          x: laneX,
          z: this.player.z,
          radius: CONFIG.player.radius,
          bottomY: this.player.y,
          topY: this.player.y + this.player.height,
        },
        this.dimension.mode,
      );
      this.score.advanceTo(this.player.z);
    }

    // HUD 预警：提前 1.5s，按当前速度把剩余距离换算成时间
    const plan = this.spawner.upcomingSwitch;
    const secondsToSwitch =
      plan === null ? Infinity : Math.max(0, plan.distance - this.player.z) / this.run.speed;
    const warning: DimensionMode | null =
      !this.player.isDead && plan !== null && secondsToSwitch <= CONFIG.dimension.warnLeadTime
        ? plan.mode
        : null;
    if (warning !== null && this.dimensionWarning === null) {
      this.events.emit('dimension.warn', { mode: warning });
    }
    if (plan !== null) this.dimensionWarningAdjustment = plan.adjustment;
    this.dimensionWarning = warning;

    // 结算时机由 PlayerController 决定：镜头类失败要等镜头把角色甩出画面并停留后
    if (!this.resultsShown && this.player.resultsReady) {
      this.resultsShown = true;
      this.ui.showResults(this.player.z, this.player.deadReason ?? 'fall');
    }
  }

  /** 登场相对位移：切点构图与稳定构图之间，角色需要比镜头多走的距离（m） */
  private entranceRelativeZ(): number {
    return this.dimension.mode === '2d'
      ? Math.max(0, this.cameraRig.entranceEdgeLookAhead - CONFIG.camera.side.lookAhead)
      : Math.max(0, CONFIG.camera.chase.distanceBehind - CONFIG.camera.entranceBehind3d);
  }

  /** 当前方向的登场时长（s），与 DimensionManager 的配置一致 */
  private entranceDuration(): number {
    return this.dimension.mode === '2d'
      ? CONFIG.dimension.entranceDurationTo2d
      : CONFIG.dimension.entranceDurationTo3d;
  }

  /** 缓拍速度比例：前 rampIn 秒由 100% 平滑降到 entranceSlowFactor，末 rampOut 秒平滑回到 100% */
  private entranceSlowFactorAt(entranceTime: number): number {
    const duration = this.entranceDuration();
    return speedDipRatio(
      entranceTime,
      CONFIG.camera.entranceSlowFactor,
      CONFIG.camera.entranceSlowRampIn / duration,
      CONFIG.camera.entranceSlowRampOut / duration,
    );
  }

  private render(alpha: number, frameDelta: number, logicSteps: number): void {
    const x = lerp(this.previousX, this.currentX, alpha);
    const y = lerp(this.previousY, this.currentY, alpha);
    const z = lerp(this.previousZ, this.currentZ, alpha);
    const lead = lerp(this.previousLead, this.currentLead, alpha);
    // 维度快照插值：阶段 / 目标相同才插值进度与闪光；阶段切换（切点）直接取当前值，
    // 避免出现半转镜半登场的中间态。
    const previousDimension = this.previousDimension;
    const currentDimension = this.currentDimension;
    const interpolatable =
      previousDimension.phase === currentDimension.phase &&
      previousDimension.target2d === currentDimension.target2d;
    const rotateProgress = interpolatable
      ? lerp(previousDimension.rotateProgress, currentDimension.rotateProgress, alpha)
      : currentDimension.rotateProgress;
    const entranceTime = interpolatable
      ? lerp(previousDimension.entranceTime, currentDimension.entranceTime, alpha)
      : currentDimension.entranceTime;
    const dimensionFlash = interpolatable
      ? lerp(previousDimension.flash, currentDimension.flash, alpha)
      : currentDimension.flash;
    const phase = currentDimension.phase;
    const target2d = currentDimension.target2d;
    // 连续混合只用于风线淡出：rotate 按进度，entrance / stable 直接取目标模式
    const blend2d =
      phase === 'rotate' ? (target2d ? rotateProgress : 1 - rotateProgress) : target2d ? 1 : 0;
    const windFactor = 1 - smoothStep(blend2d);
    // 切片裁剪在切点原子切换：4.5（3D，等价不裁剪）↔ 2（2D 中央切片）
    const clipHalfWidth = this.view2d
      ? CONFIG.world.sliceHalfWidth
      : CONFIG.camera.blendStages.clipOpenHalfWidth;
    // 缓拍登场：镜头按「角色 z 减去相对位移 × 线性时间」推进；速度用缓入缓出曲线，
    // 切点与结束帧的镜头速度都等于正常速度，避免急刹 / 猛加速。
    const cameraZ =
      phase === 'entrance'
        ? z - this.entranceRelativeZ() * entranceTime
        : z + lead * CONFIG.camera.deathLeadScale;
    const cameraSpeed =
      phase === 'entrance'
        ? this.entranceSlowFactorAt(entranceTime) * this.run.speed
        : this.run.speed;
    const speedRatio = speedRatioAt(cameraSpeed);

    // 渲染世界 x = 中心线 + 车道偏移；碰撞坐标仍用相对中心线的车道偏移
    const worldX = this.centerline(z) + x;
    this.playerView.update(
      {
        x: worldX,
        y,
        z,
        height: this.player.height,
        groundY: this.world.groundHeightAt(x, z),
        hurtFlashRemaining: this.player.hurtFlash,
      },
      frameDelta,
    );
    // 相机 / chunk 场景 / 风线跟随「角色 z + lead」；角色本体仍画在玩家 z
    this.chunkView.sync(this.spawner.chunks, this.spawner.revision);
    this.chunkView.setView2d(this.view2d);
    this.chunkView.update(this.spawner.world.time);
    // 飞行物 / 拾取物外观（P6 第二段）：2D 下飞行物收拢到中道，预警换成切片内侧面的代理
    this.viewTime += frameDelta;
    this.projectileView.update(this.projectiles.slots, {
      view2d: this.view2d,
      centerline: this.centerline,
      slopeAt: (z) => this.spawner.slopeAt(z),
      time: this.viewTime,
    });
    this.pickupView.update(this.pickups.pickups, this.centerline, this.viewTime);
    // 主题边界吸附到玩家所在 chunk 的起点；远景层跟随相机做视差平移；
    // 2D 程度按转镜进度连续过渡（背景提亮 + 远景压低），不在切点硬跳
    this.theme.update(
      this.spawner.chunkAt(z)?.startZ ?? z,
      cameraZ,
      frameDelta,
      this.centerline,
      blend2d,
    );
    this.cameraRig.update(
      cameraZ,
      {
        phase,
        rotateProgress,
        target2d,
        clipHalfWidth,
      },
      this.centerline,
    );
    // 2D 用扁平面代理呈现障碍侧视轮廓；3D 用真实几何（全宽横梁 / 侧车道障碍只在 3D 显示）
    this.debugTrackView?.setView2d(this.view2d);
    this.speedLines.setOpacityFactor(windFactor);
    this.speedLines.update(cameraZ, cameraSpeed, speedRatio, frameDelta, this.centerline);
    // 2D 侧视速度线：只画在画面上部（高于角色与障碍），2D 淡入、3D 淡出
    this.sideSpeedLines.update(z, speedRatio, blend2d, this.centerline);
    this.ui.hud.update(
      {
        distance: z,
        speed: this.player.forwardSpeed,
        lane: this.lanes.index,
        stumbling: this.run.isStumbling,
        blocked: this.player.blockedBySolid,
        dimensionBlend: this.view2d ? 1 : 0,
        dimensionFlash,
        dimensionTarget: this.dimension.mode,
        dimensionWarning: this.dimensionWarning,
        dimensionWarningAdjustment: this.dimensionWarningAdjustment,
        score: this.score.score,
        multiplier: this.score.multiplier,
        coins: this.score.coins,
        stars: this.score.stars,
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
    // 2D 锁中道：A/D 无效；切回 3D 后等过渡结束才重新开放
    if ((action === 'laneLeft' || action === 'laneRight') && !this.dimension.laneInputEnabled) {
      return;
    }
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

  /** 临时结算 → 重开：重置玩法、车道、维度、相机与插值状态（P7 换成完整流程） */
  private restartRun(): void {
    this.run.reset();
    this.lanes.reset();
    this.player.reset();
    this.score.reset();
    this.pickups.reset();
    this.projectiles.reset();
    this.cameraRig.reset();
    this.dimension.reset();
    this.spawner.reset(this.startDistance);
    this.theme.reset(this.startDistance);
    // dev-only 起跑距离在重开时仍然生效，方便反复验证维度切换
    if (this.startDistance > 0) {
      this.run.warp(this.startDistance);
      this.player.warp(this.startDistance);
      this.score.warp(this.startDistance);
    }
    this.resultsShown = false;
    this.dimensionWarning = null;
    this.dimensionWarningAdjustment = 'normal';
    this.ui.hideResults();

    this.previousX = 0;
    this.previousY = 0;
    this.previousZ = this.startDistance;
    this.previousLead = 0;
    this.previousDimension = stable3dDimension();
    this.currentX = 0;
    this.currentY = 0;
    this.currentZ = this.startDistance;
    this.currentLead = 0;
    this.currentDimension = stable3dDimension();
    this.view2d = false;
  }

  private collectDebugStats(): DebugStats {
    const stats = this.renderer.getStats();
    const plan = this.spawner.upcomingSwitch;
    const chunk = this.spawner.chunkAt(this.player.z);
    const colliders = this.useDebugTrack ? this.debugTrack : this.spawner.world;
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
      x: this.currentX,
      fov: this.cameraRig.fov,
      orthoSize: this.cameraRig.orthoSize,
      projectionBlend: this.cameraRig.projectionBlend,
      cameraYaw: this.cameraRig.yawDeg,
      cameraPitch: this.cameraRig.pitchDeg,
      dimension: this.dimension.mode === '2d' ? '2D' : '3D',
      dimensionBlend: this.view2d ? 1 : 0,
      transitionPhase:
        this.dimension.phase === 'rotate'
          ? '转镜'
          : this.dimension.phase === 'entrance'
            ? '登场'
            : '无',
      entranceProgress: this.dimension.entranceProgress,
      screenX: this.cameraRig.screenXOf(
        this.centerline(this.player.z) + this.currentX,
        this.player.y + this.player.height / 2,
        this.player.z,
      ),
      nextDimensionDistance: plan?.distance,
      nextDimensionMode: plan === null ? undefined : plan.mode === '2d' ? '2D' : '3D',
      dimensionWarning: this.dimensionWarning !== null,
      protection: this.dimension.isProtected,
      score: this.score.score,
      multiplier: this.score.multiplier,
      coins: this.score.coins,
      stars: this.score.stars,
      projectiles: this.projectiles.activeCount,
      projectileInfo: this.projectiles.slots
        .filter((projectile) => projectile.active)
        .map(
          (projectile) =>
            `${projectile.kind}@${projectile.lane} 距+${(projectile.z - this.player.z).toFixed(1)} 会合+${(projectile.meetZ - this.player.z).toFixed(1)}`,
        )
        .join('，'),
      pickups: this.pickups.pickups.reduce(
        (count, pickup) => count + (pickup.collected ? 0 : 1),
        0,
      ),
      chunk: chunk?.definition.id,
      theme: this.theme.label,
      themeBlend: this.theme.blend,
      colliders: colliders.solids.length + colliders.hazards.length,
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

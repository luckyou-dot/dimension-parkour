import { smoothStep, speedDipRatio } from '../core/easing';
import { damp, lerp } from '../core/math';
import { randomSeed } from '../core/rng';
import type { DimensionMode } from '../core/collision/layers';
import { DimensionManager, type DimensionPhase } from '../gameplay/DimensionManager';
import { LaneSystem } from '../gameplay/LaneSystem';
import { AudioManager } from '../audio/AudioManager';
import { PickupManager } from '../gameplay/pickups/PickupManager';
import { PlayerController, type CollisionWorld } from '../gameplay/PlayerController';
import { ProjectileSpawner } from '../gameplay/projectiles/ProjectileSpawner';
import { RunManager, speedRatioAt } from '../gameplay/RunManager';
import { ScoreManager } from '../gameplay/ScoreManager';
import { ChunkSpawner, type SwitchAdjustment } from '../gameplay/chunks/ChunkSpawner';
import { CHUNK_MANIFEST } from '../gameplay/chunks/data';
import {
  appearanceById,
  type AppearanceDefinition,
  type AppearanceId,
} from '../gameplay/appearanceCatalog';
import { AssetLoader } from '../assets/AssetLoader';
import { buildProceduralCharacter } from '../assets/ProceduralCharacter';
import { AmbientPaper } from '../render/AmbientPaper';
import { CameraRig } from '../render/CameraRig';
import { ChunkView } from '../render/ChunkView';
import { Effects } from '../render/Effects';
import { ParticleFx } from '../render/ParticleFx';
import { PickupView } from '../render/PickupView';
import { PlayerView } from '../render/PlayerView';
import { ProjectileView } from '../render/ProjectileView';
import type { QualityPreset } from '../render/QualityGovernor';
import { Renderer, type RenderStats } from '../render/Renderer';
import { GameScene } from '../render/SceneBuilder';
import { SideSpeedLines } from '../render/SideSpeedLines';
import { SpeedLines } from '../render/SpeedLines';
import { ThemeManager } from '../render/ThemeManager';
import { UIRoot } from '../ui/UIRoot';
import type { UIActions } from '../ui/uiKit';
import { CONFIG } from './config';
import { Autopilot } from './Autopilot';
import { DifficultyDirector } from '../gameplay/DifficultyDirector';
import { EventBus, type GameEventBus } from './EventBus';
import { GameLoop } from './GameLoop';
import { Input, type InputAction, type InputPhase } from './Input';
import { SAVE_KEY, SaveStore, type StorageLike } from './SaveStore';
import { withSetting, type Settings, type SettingsKey } from './Settings';
import { StateMachine, type AppState } from './StateMachine';
import { TEXTS } from '../ui/texts';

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

/** dev-only：?startDistance=240 直接从指定距离起跑，仅用于浏览器验证（发布构建恒为 0） */
function parseStartDistance(): number {
  if (!import.meta.env.DEV) return 0;
  const raw = new URLSearchParams(window.location.search).get('startDistance');
  if (raw === null) return 0;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** dev-only：?god=1 不判定障碍与断崖，仅用于浏览器验证 chunk 内容与换维（发布构建恒为 false） */
function parseGodMode(): boolean {
  if (!import.meta.env.DEV) return false;
  return new URLSearchParams(window.location.search).get('god') === '1';
}

/** dev-only：?skipMenu=1 加载后直接进游戏（旧冒烟场景用；发布构建恒为 false） */
function parseSkipMenu(): boolean {
  if (!import.meta.env.DEV) return false;
  return new URLSearchParams(window.location.search).get('skipMenu') === '1';
}

/** dev-only：?autopilot=1 自动驾驶（P8 完整自测 / 浏览器 3000m 验证；发布构建恒为 false） */
function parseAutopilot(): boolean {
  if (!import.meta.env.DEV) return false;
  return new URLSearchParams(window.location.search).get('autopilot') === '1';
}

/**
 * dev-only：?turbo=N 每帧多跑 N 次固定逻辑步（P8 浏览器 3000m 自测快进；仍逐固定步跑真实玩法，
 * 不改变 fixedDt / 速度 / 判定；发布构建恒为 1）。
 */
function parseTurbo(): number {
  if (!import.meta.env.DEV) return 1;
  const raw = new URLSearchParams(window.location.search).get('turbo');
  if (raw === null) return 1;
  const value = Math.floor(Number(raw));
  if (!Number.isFinite(value)) return 1;
  return Math.min(48, Math.max(1, value));
}

/** localStorage 安全访问：隐私模式或禁用存储时回退为纯内存（不崩溃） */
function browserStorage(): StorageLike | null {
  try {
    const storage = window.localStorage;
    const probe = '__dimension_parkour_probe__';
    storage.setItem(probe, '1');
    storage.removeItem(probe);
    return storage;
  } catch {
    return null;
  }
}

/** dev-only 验证用空世界：脚下恒有地面、没有任何障碍 */
const EMPTY_WORLD: CollisionWorld = {
  groundHeightAt: () => 0,
  solids: [],
  hazards: [],
  lethalHazards: [],
  triggers: [],
};

interface ResultsSummary {
  readonly distance: number;
  readonly coins: number;
  readonly stars: number;
  readonly gems: number;
  readonly maxMultiplier: number;
  readonly score: number;
}

/** dev-only 只读快照（冒烟 / 降速 / 性能验证用；格式在 P8 取代已删除的 F1 调试面板文本） */
export interface DevSnapshot {
  readonly frame: { readonly logicSteps: number; readonly fps: number };
  readonly app: {
    readonly state: AppState;
    readonly appearance: string;
    readonly modelSource: string;
    readonly theme: string;
    readonly settings: Settings;
  };
  readonly player: {
    readonly distance: number;
    readonly x: number;
    readonly y: number;
    readonly height: number;
    readonly speed: number;
    readonly verticalSpeed: number;
    readonly grounded: boolean;
    readonly blocked: boolean;
    readonly lead: number;
    readonly lane: number;
    readonly stumblePhase: string;
  };
  readonly world: {
    readonly distance: number;
    readonly speed: number;
    readonly score: number;
    readonly multiplier: number;
    readonly coins: number;
    readonly stars: number;
    readonly gems: number;
    readonly pickups: number;
    readonly colliders: number;
    readonly projectiles: {
      readonly count: number;
      readonly items: readonly string[];
    };
    readonly chunk: { readonly id: string | null; readonly index: number };
  };
  readonly dimension: {
    readonly mode: '3D' | '2D';
    readonly view2d: boolean;
    /** 兼容旧脚本命名：none / rotate / entrance */
    readonly phaseKey: 'none' | 'rotate' | 'entrance';
    readonly entranceProgress: number;
    readonly entranceTime: number;
    readonly target2d: boolean;
    readonly screenX: number | null;
    readonly fov: number;
    readonly orthoSize: number;
    readonly projectionBlend: number;
    readonly yawDeg: number;
    readonly pitchDeg: number;
    readonly protection: boolean;
    readonly warning: boolean;
    readonly warningMode: '2d' | '3d' | null;
    readonly warningAdjustment: 'normal' | 'deferred';
    readonly nextDistance: number | null;
    readonly nextMode: '3D' | '2D' | null;
    readonly secondsToSwitch: number | null;
  };
  readonly difficulty: {
    readonly stage: number;
    readonly densityCap: number;
    readonly nextBreatherAt: number;
  };
  readonly quality: {
    readonly tier: QualityPreset['tier'];
    readonly pixelRatio: number;
    readonly pixelRatioCap: number;
    readonly post: boolean;
    readonly shadows: QualityPreset['shadows'];
    readonly stats: RenderStats;
  };
  readonly effects: {
    readonly shake: number;
    readonly chromatic: number;
    readonly reduceMotion: boolean;
    readonly screenShake: boolean;
  };
  readonly audio: {
    readonly unlocked: boolean;
    readonly track: string;
    readonly paused: boolean;
    readonly wind: number;
  };
  readonly autopilot: {
    readonly enabled: boolean;
    readonly plans: number;
    readonly failures: number;
    readonly active: boolean;
  };
}

/**
 * 应用装配：渲染器、场景、相机、玩法系统、资产（外观 GLB / 程序化兜底）、状态机与界面。
 * P7 起完整流程：加载页 → 主菜单 → 操作说明 / 设置 → 开始跑 → 暂停 → 结算 → 重开 / 主菜单；
 * （2026-12-18 单外观后主菜单移除外观选择入口）
 * 存档与设置写入 localStorage（SaveStore）。
 */
export class App {
  private readonly events: GameEventBus = new EventBus();
  private readonly audio = new AudioManager();
  private readonly ui: UIRoot;
  private readonly renderer: Renderer;
  private readonly scene: GameScene;
  private readonly cameraRig: CameraRig;
  private readonly chunkView: ChunkView;
  private readonly theme: ThemeManager;
  private readonly playerView: PlayerView;
  private readonly speedLines: SpeedLines;
  private readonly sideSpeedLines: SideSpeedLines;
  private readonly input: Input;
  private readonly stateMachine = new StateMachine();
  private readonly save: SaveStore;
  private readonly assets = new AssetLoader();
  private readonly run = new RunManager();
  private readonly lanes = new LaneSystem();
  private readonly dimension = new DimensionManager();
  private readonly godMode = parseGodMode();
  private readonly autopilotEnabled = parseAutopilot();
  private readonly turboSteps = parseTurbo();
  private readonly autopilot = new Autopilot();
  private readonly spawner = new ChunkSpawner({ manifest: CHUNK_MANIFEST });
  /** 无状态难度导演：dev 快照读取阶段 / 上限 / 下次喘息段（生成器内部也有同一份） */
  private readonly difficulty = new DifficultyDirector();
  /** 受击表现：镜头震动 + 色差脉冲（受设置页「屏幕震动 / 减少动态效果」控制） */
  private readonly effects = new Effects();
  private readonly startDistance = parseStartDistance();
  private readonly player = new PlayerController(this.run, {
    onJump: (kind) =>
      this.audio.playSfx(kind === 'first' ? 'jump' : kind === 'double' ? 'doubleJump' : 'jumpPad'),
    onLand: () => this.audio.playSfx('land'),
    onStumble: () => {
      this.audio.playSfx('stumble');
      this.effects.addShake(0.45);
      this.effects.pulseChromatic(0.8);
      this.stumbleRecoverPending = true;
      this.events.emit('player.stumble', { speed: this.run.speed });
      // 受击纸屑（仅表现）
      this.particles.burst(
        'hit',
        this.centerline(this.player.z) + this.currentX,
        this.player.y + 1.0,
        this.player.z,
      );
    },
    onShieldBreak: () => {
      this.audio.playSfx('shieldBreak');
      this.effects.addShake(0.55);
      this.effects.pulseChromatic(0.7);
      this.events.emit('player.shieldBreak', { distance: this.player.z });
      // 护盾破碎纸屑（仅表现）
      this.particles.burst(
        'shield',
        this.centerline(this.player.z) + this.currentX,
        this.player.y + 1.0,
        this.player.z,
      );
    },
    onDeath: (reason) => {
      this.audio.playSfx('hit');
      this.stumbleRecoverPending = false;
      this.effects.addShake(0.75);
      this.effects.pulseChromatic(1);
      this.events.emit('player.death', { distance: this.player.z, reason });
    },
  });
  private readonly score = new ScoreManager();
  private readonly pickups = new PickupManager({
    onCollect: (pickup) => {
      if (pickup.kind === 'star') this.score.addStar();
      else if (pickup.kind === 'gem') this.score.addGem();
      else if (pickup.kind === 'shield') this.player.grantShield();
      else if (pickup.kind === 'magnet') this.pickups.activateMagnet();
      else this.score.addCoin();
      if (pickup.kind === 'coin') this.audio.playSfx('coin');
      else if (pickup.kind === 'star') this.audio.playSfx('star');
      else if (pickup.kind === 'gem') this.audio.playSfx('gem');
      else if (pickup.kind === 'shield') this.audio.playSfx('shield');
      else if (pickup.kind === 'magnet') this.audio.playSfx('magnet');
      this.events.emit('pickup.collected', {
        kind: pickup.kind,
        score: this.score.score,
        multiplier: this.score.multiplier,
      });
      // 拾取纸屑（仅表现）：金币金色、星星青白、宝石紫、护盾蓝、磁铁玫红
      this.particles.burst(
        pickup.kind,
        this.centerline(pickup.z) + pickup.x,
        pickup.y,
        pickup.z,
      );
    },
  });
  private readonly projectiles = new ProjectileSpawner({
    onSpawn: (projectile) => {
      this.audio.playSfx('missileWarn');
      this.events.emit('projectile.spawned', { kind: projectile.kind, lane: projectile.lane });
    },
  });
  private readonly projectileView: ProjectileView;
  private readonly pickupView: PickupView;
  private readonly particles: ParticleFx;
  private readonly ambient: AmbientPaper;
  /** 色调分级动态参数（平滑后）：速度感 0..1 / 受击 0..1 */
  private speedFx = 0;
  private damageFx = 0;
  /** 阴影更新节奏：每 N 帧刷新一次阴影贴图（0 = 不更新）；由画质档位决定 */
  private shadowCadence = 1;
  private shadowFrame = 0;
  /** 上一逻辑步是否在地面（落地瞬间触发灰尘纸屑） */
  private wasGrounded = true;
  /** P8：受击后等速度恢复再播放恢复音（区分受击声与恢复声） */
  private stumbleRecoverPending = false;
  /** P8：最近一帧执行的固定逻辑步数（供降速验证 / dev 快照读取） */
  private lastLogicSteps = 0;
  /** dev 快照用帧率平滑（每 0.25s 更新一次；不参与玩法） */
  private fpsElapsed = 0;
  private fpsFrames = 0;
  private fpsValue = 0;
  private readonly loop: GameLoop;
  private firstFrameRendered = false;
  /** 首帧后的启动：WebGL 首帧 → 隐藏加载页并进入主菜单 */
  private booted = false;
  /** 当前外观（选中项）；换装后下一次进入主菜单 / 开局生效 */
  private appearanceId: AppearanceId;
  /** 本轮最大倍率（结算用） */
  private maxMultiplierSeen = 1;
  /** 结算数据快照（Results 界面显示）；null 表示本轮尚未结束 */
  private results: ResultsSummary | null = null;
  private resultsShown = false;
  private newRecord = false;
  /** 暂停菜单里点「重新开始」：下一次进入 playing 要重置本轮 */
  private pendingRestart = false;
  /** 提前 1.5s 的维度切换预警：即将切换到的模式；null = 无预警 */
  private dimensionWarning: DimensionMode | null = null;
  /** 本次换维预警的调整态：normal / deferred（供 HUD 两态文案） */
  private dimensionWarningAdjustment: SwitchAdjustment = 'normal';
  /** 已经为本次预警排期的倒计时目标 z（HUD「下次切换 Xs」） */
  private switchCountdownZ: number | null = null;

  /** 中心线在世界 x 上的位置：弯道上渲染坐标 = 中心线 + 车道偏移 */
  private readonly centerline = (z: number): number => this.spawner.centerlineX(z);

  /** 当前碰撞世界：正式内容用 chunk 生成器，`?god=1` 不判定障碍 */
  private get world(): CollisionWorld {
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
    this.save = new SaveStore(browserStorage(), SAVE_KEY);
    this.appearanceId = this.save.data.appearance;
    this.audio.setMasterVolume(this.save.data.settings.masterVolume);
    this.ui = new UIRoot(uiRoot, this.createActions());
    // 菜单 / 设置按钮点击音（首次 pointerdown 已由 AudioManager 解锁）
    uiRoot.addEventListener('click', (event) => {
      const target = event.target;
      if (target instanceof Element && target.closest('button') !== null) {
        this.audio.playSfx('click');
      }
    });
    this.renderer = new Renderer(appRoot);
    this.scene = new GameScene();
    // 自适应画质：档位变化时由 App 调整太阳阴影贴图尺寸与更新节奏
    this.renderer.onQualityChange = (preset) => this.applyShadowQuality(preset);
    this.applyShadowQuality(this.renderer.qualityPreset);
    this.cameraRig = new CameraRig(this.renderer.aspect);
    // 主题：背景 / 雾 / 灯光 / 共享赛道材质的调色板 + 远景视差层（P5 第二段）
    this.theme = new ThemeManager(this.scene, this.cameraRig.clippingPlanes);
    // chunk 场景（路面 / 装饰 / 障碍）随生成器变化逐帧同步
    this.chunkView = new ChunkView(this.scene.scene, this.cameraRig.clippingPlanes, this.theme.track);
    this.playerView = new PlayerView(this.scene.scene);
    // P6 第二段：飞行物 / 拾取物外观；飞行物生成器作为碰撞源挂进 chunk 世界（2D 投影规则相同）
    this.projectileView = new ProjectileView(this.scene.scene, this.cameraRig.clippingPlanes);
    this.pickupView = new PickupView(this.scene.scene, this.cameraRig.clippingPlanes);
    this.spawner.world.attach(this.projectiles);
    this.speedLines = new SpeedLines(this.scene.scene);
    this.sideSpeedLines = new SideSpeedLines(this.scene.scene);
    this.particles = new ParticleFx(this.scene.scene);
    this.ambient = new AmbientPaper(this.scene.scene);
    // 设置页开关（主音量 / 屏幕震动 / 减少动态效果）在首帧即生效，并与运行中修改共用同一入口
    this.applyRuntimeSettings(this.save.data.settings);
    this.input = new Input();
    this.input.onAction(this.handleAction);

    // 外观：先用程序化模型兜底（首帧即可见），GLB 加载完成后替换
    void this.applyAppearance(appearanceById(this.appearanceId));
    // 调试 / 冒烟入口（dev-only）：只读快照
    if (import.meta.env.DEV) {
      (window as unknown as { __app?: App }).__app = this;
    }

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

    this.loop = new GameLoop({
      fixedUpdate: (dt) => {
        // dev-only ?turbo=N：同帧连跑 N 个固定步（每步仍固定 1/60s），用于浏览器 3000m 自测
        for (let i = 0; i < this.turboSteps; i += 1) this.fixedUpdate(dt);
      },
      render: (alpha, frameDelta, logicSteps) => this.render(alpha, frameDelta, logicSteps),
    });
    this.stateMachine.on(this.onStateChange);
  }

  start(): void {
    this.ui.showLoading();
    this.loop.start();
  }

  // ======================================================================
  // 状态机驱动
  // ======================================================================

  /** dev-only：跳过主菜单直接开局（?skipMenu=1，发布构建恒为 false） */
  private readonly skipMenu = parseSkipMenu();

  /** 首帧 → 加载页隐藏 → 进入主菜单 */
  private bootToMenu(): void {
    if (this.booted) return;
    this.booted = true;
    this.ui.hideLoading();
    this.stateMachine.go('menu');
    if (this.skipMenu) {
      // 旧冒烟场景（p4/p5/p6/p6b/p6c）直接进游戏，无需点主菜单
      this.stateMachine.go('playing');
    }
  }

  /** 进入主菜单：显示菜单、隐藏其他界面（主循环继续渲染场景，世界静止） */
  private enterMenu(): void {
    this.ui.hideOverlays();
    this.ui.showMenu(this.menuSnapshot());
    this.loop.start();
  }

  private enterPaused(): void {
    this.ui.showPause();
    this.loop.stop();
  }

  private enterResults(): void {
    const summary = this.results ?? {
      distance: 0,
      coins: 0,
      stars: 0,
      gems: 0,
      maxMultiplier: 1,
      score: 0,
    };
    this.ui.showResults({
      ...summary,
      bestScore: this.save.data.bestScore,
      bestDistance: this.save.data.bestDistance,
      reason: this.player.deadReason ?? 'fall',
      newRecord: this.newRecord,
    });
  }

  /** 状态机变化时同步音乐 / 暂停（第二十五批） */
  private syncAudioForState(to: AppState, from: AppState): void {
    if (to === 'paused') {
      this.audio.setPaused(true);
      return;
    }
    if (to === 'boot') {
      this.audio.setMusic('none');
      return;
    }
    if (to === 'playing' || to === 'results') {
      this.audio.setMusic('game');
      this.audio.setPaused(false);
      return;
    }
    if (to === 'menu') {
      this.audio.setPaused(false);
      this.audio.setMusic('menu');
      return;
    }
    // 主菜单上的说明 / 设置覆盖页保持标题曲；暂停菜单打开的覆盖页保持暂停
    if (to === 'howto' || to === 'settings') {
      if (from !== 'paused') {
        this.audio.setPaused(false);
        this.audio.setMusic('menu');
      }
    }
  }

  /** 状态机事件 → 界面显隐 + 循环启停 */
  private readonly onStateChange = (to: AppState, from: AppState): void => {
    this.syncAudioForState(to, from);
    switch (to) {
      case 'menu':
        this.enterMenu();
        return;
      case 'howto':
        this.ui.hideMenu();
        this.ui.hidePause();
        this.ui.showHowto();
        return;
      case 'settings':
        this.ui.hideMenu();
        this.ui.hidePause();
        this.ui.showSettings({
          settings: this.save.data.settings,
          backLabel:
            this.stateMachine.overlayOrigin === 'paused'
              ? TEXTS.settings.backToPause
              : TEXTS.settings.backToMenu,
        });
        return;
      case 'playing':
        if (from === 'paused' && !this.pendingRestart) {
          // 从暂停回来：恢复运行，不重开
          this.ui.hidePause();
          this.loop.start();
        } else {
          // 从主菜单 / 结算 / 暂停里点重开：重置本轮
          this.pendingRestart = false;
          this.beginRun();
        }
        return;
      case 'paused':
        this.enterPaused();
        return;
      case 'results':
        this.enterResults();
        return;
      case 'boot':
        return;
    }
  };

  /** UI 动作回调（按钮点击）→ 状态机 / 存档 */
  private createActions(): UIActions {
    return {
      onStart: () => this.startFromMenu(),
      onOpenHowto: () => {
        if (this.stateMachine.can('howto')) this.stateMachine.go('howto');
      },
      onOpenSettings: () => {
        if (this.stateMachine.can('settings')) this.stateMachine.go('settings');
      },
      onCloseHowto: () => this.closeOverlay('howto'),
      onCloseSettings: () => this.closeOverlay('settings'),
      onChangeSetting: (key, value) => this.changeSetting(key, value),
      onResume: () => this.resumeFromPause(),
      onRestart: () => this.restartFromPause(),
      onBackToMenu: () => this.returnToMenu(),
      onRetry: () => this.retryFromResults(),
    };
  }

  private startFromMenu(): void {
    if (this.stateMachine.current !== 'menu') return;
    this.stateMachine.go('playing');
  }

  private closeOverlay(kind: 'settings' | 'howto'): void {
    const current = this.stateMachine.current;
    if (current !== kind) return;
    const origin = this.stateMachine.overlayOrigin;
    this.ui.hideSettings();
    this.ui.hideHowto();
    if (origin === 'paused') {
      // 暂停中打开的覆盖页：回到暂停菜单（主循环一直停着）
      this.ui.showPause();
      this.stateMachine.go('paused');
    } else {
      this.stateMachine.go('menu');
    }
  }

  private changeSetting(key: SettingsKey, value: number | boolean): void {
    const current = this.save.data.settings;
    const next = withSetting(current, key, value as never);
    this.save.update({ settings: next });
    this.applyRuntimeSettings(next);
  }

  /** 实时应用设置页开关：音量 / 屏幕震动 / 减少动态效果（运行中修改立即生效） */
  private applyRuntimeSettings(settings: Settings): void {
    this.audio.setMasterVolume(settings.masterVolume);
    this.effects.setOptions({
      screenShake: settings.screenShake,
      reduceMotion: settings.reduceMotion,
    });
    this.speedLines.setReduceMotion(settings.reduceMotion);
    this.sideSpeedLines.setReduceMotion(settings.reduceMotion);
    if (settings.reduceMotion) this.speedFx = 0;
  }

  private resumeFromPause(): void {
    if (this.stateMachine.current !== 'paused') return;
    this.stateMachine.go('playing');
  }

  private restartFromPause(): void {
    if (this.stateMachine.current !== 'paused') return;
    // 从暂停直接重开：置一个标记，进入 playing 时走 beginRun
    this.pendingRestart = true;
    this.stateMachine.go('playing');
    this.pendingRestart = false;
  }

  private returnToMenu(): void {
    const s = this.stateMachine.current;
    if (s === 'paused' || s === 'results') {
      this.stateMachine.go('menu');
      this.ui.hud.element.hidden = true;
    }
  }

  private retryFromResults(): void {
    if (this.stateMachine.current !== 'results') return;
    this.stateMachine.go('playing');
  }

  /**
   * 界面状态（供浏览器冒烟 / 调试读取；只读快照，不改变任何状态）
   */
  get uiState(): {
    state: AppState;
    appearanceId: AppearanceId;
    modelSource: string;
    save: { bestScore: number; bestDistance: number; totalCoins: number; appearance: string };
    settings: { masterVolume: number; screenShake: boolean; reduceMotion: boolean };
    results: ResultsSummary | null;
  } {
    return {
      state: this.stateMachine.current,
      appearanceId: this.appearanceId,
      modelSource: this.playerView.currentSource,
      save: {
        bestScore: this.save.data.bestScore,
        bestDistance: this.save.data.bestDistance,
        totalCoins: this.save.data.totalCoins,
        appearance: this.save.data.appearance,
      },
      settings: this.save.data.settings,
      results: this.results,
    };
  }

  /** dev-only：只读运行快照（冒烟 / 降速 / 性能验证；发布构建返回 null） */
  devSnapshot(): DevSnapshot | null {
    if (!import.meta.env.DEV) return null;
    const plan = this.spawner.upcomingSwitch;
    const chunk = this.spawner.chunkAt(this.player.z);
    const worldBox = this.spawner.world;
    const stage = this.difficulty.stageAt(this.player.z);
    const preset = this.renderer.qualityPreset;
    const settings = this.save.data.settings;
    const phase = this.dimension.phase;
    const secondsToSwitch =
      plan === null ? null : Math.max(0, plan.distance - this.player.z) / this.run.speed;
    return {
      frame: { logicSteps: this.lastLogicSteps, fps: this.fpsValue },
      app: {
        state: this.stateMachine.current,
        appearance: this.playerView.currentAppearance,
        modelSource: this.playerView.currentSource,
        theme: '纸雕白昼',
        settings,
      },
      player: {
        distance: this.player.z,
        x: this.currentX,
        y: this.player.y,
        height: this.player.height,
        speed: this.player.forwardSpeed,
        verticalSpeed: this.player.verticalSpeed,
        grounded: this.player.isGrounded,
        blocked: this.player.blockedBySolid,
        lead: this.player.lead,
        lane: this.lanes.index,
        stumblePhase: this.run.stumblePhase,
      },
      world: {
        distance: this.run.z,
        speed: this.run.speed,
        score: this.score.score,
        multiplier: this.score.multiplier,
        coins: this.score.coins,
        stars: this.score.stars,
        gems: this.score.gems,
        pickups: this.pickups.pickups.reduce(
          (count, pickup) => count + (pickup.collected ? 0 : 1),
          0,
        ),
        colliders: worldBox.solids.length + worldBox.hazards.length,
        projectiles: {
          count: this.projectiles.activeCount,
          items: this.projectiles.slots
            .filter((projectile) => projectile.active)
            .map(
              (projectile) =>
                `${projectile.kind}@${projectile.lane} 距+${(projectile.z - this.player.z).toFixed(1)} 会合+${(projectile.meetZ - this.player.z).toFixed(1)}`,
            ),
        },
        chunk: { id: chunk?.definition.id ?? null, index: chunk?.index ?? -1 },
      },
      dimension: {
        mode: this.dimension.mode === '2d' ? '2D' : '3D',
        view2d: this.view2d,
        phaseKey: phase === 'rotate' ? 'rotate' : phase === 'entrance' ? 'entrance' : 'none',
        entranceProgress: this.dimension.entranceProgress,
        entranceTime: this.dimension.entranceTime,
        target2d: this.dimension.mode === '2d',
        screenX: this.cameraRig.screenXOf(
          this.centerline(this.player.z) + this.currentX,
          this.player.y + this.player.height / 2,
          this.player.z,
        ),
        fov: this.cameraRig.fov,
        orthoSize: this.cameraRig.orthoSize,
        projectionBlend: this.cameraRig.projectionBlend,
        yawDeg: this.cameraRig.yawDeg,
        pitchDeg: this.cameraRig.pitchDeg,
        protection: this.dimension.isProtected,
        warning: this.dimensionWarning !== null,
        warningMode: this.dimensionWarning,
        warningAdjustment: this.dimensionWarningAdjustment,
        nextDistance: plan?.distance ?? null,
        nextMode: plan === null ? null : plan.mode === '2d' ? '2D' : '3D',
        secondsToSwitch,
      },
      difficulty: {
        stage: stage.index,
        densityCap: stage.maxGroups,
        nextBreatherAt: this.difficulty.nextBreatherAt(this.player.z),
      },
      quality: {
        tier: preset.tier,
        pixelRatio: this.renderer.canvasPixelRatio,
        pixelRatioCap: preset.pixelRatioCap,
        post: preset.post,
        shadows: preset.shadows,
        stats: this.renderer.renderStats,
      },
      effects: {
        shake: this.effects.shakeLevel,
        chromatic: this.effects.chromaticLevel,
        reduceMotion: this.effects.motionReduced,
        screenShake: this.effects.screenShakeEnabled,
      },
      audio: {
        unlocked: this.audio.isUnlocked,
        track: this.audio.currentTrack,
        paused: this.audio.isMusicPaused,
        wind: this.audio.windGainLevel,
      },
      autopilot: {
        enabled: this.autopilotEnabled,
        plans: this.autopilot.planCount,
        failures: this.autopilot.failureCount,
        active: this.autopilot.hasActivePlan,
      },
    };
  }

  private menuSnapshot() {
    const appearance = appearanceById(this.appearanceId);
    return {
      bestScore: this.save.data.bestScore,
      bestDistance: this.save.data.bestDistance,
      totalCoins: this.save.data.totalCoins,
      appearanceName: appearance.name,
      appearanceCodename: appearance.codename,
    };
  }

  /** 装配外观：立即用程序化模型占位，GLB 就绪后再替换（失败则保持程序化） */
  private async applyAppearance(appearance: AppearanceDefinition): Promise<void> {
    this.playerView.setCharacter(
      buildProceduralCharacter(appearance, CONFIG.player.standHeight),
      appearance,
      'procedural',
    );
    const loaded = await this.assets.loadCharacter(appearance, CONFIG.player.standHeight);
    // 加载期间用户可能又切了外观：只应用当前选中的
    if (appearance.id !== this.appearanceId) return;
    if (loaded.source === 'glb') {
      this.playerView.setCharacter(loaded.root, appearance, 'glb');
    }
  }

  // ======================================================================
  // 玩法循环
  // ======================================================================

  /** 固定步长逻辑更新：先记录插值起点，再推进玩法。只有 playing 状态推进。 */
  private fixedUpdate(dt: number): void {
    if (this.stateMachine.current !== 'playing') return;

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
      this.audio.playSfx('dimensionSwitch');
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
    this.spawner.world.setMode(this.dimension.mode);

    // dev-only 自动驾驶（P8）：与固定逻辑步同一套顺序，动作在 lanes.update / player.update 之前派发
    if (this.autopilotEnabled && !this.player.isDead) {
      this.autopilot.step({
        player: this.player,
        lanes: this.lanes,
        laneX: this.dimension.constrainLaneX(this.lanes.x),
        worldTime: this.spawner.world.time,
        mode: this.dimension.mode,
        protection: this.dimension.isProtected,
        dimensionPhase: this.dimension.phase,
        projectiles: this.projectiles.slots,
        chunkAt: (z) => this.spawner.chunkAt(z),
        pressJump: () => this.player.requestJump(),
        pressSlide: () => {
          this.player.requestSlide();
          this.player.releaseSlide();
        },
        moveLane: (direction) => {
          if (!this.dimension.laneInputEnabled) return;
          if (direction < 0) this.lanes.moveLeft();
          else this.lanes.moveRight();
        },
      });
    }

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
    // 飞行物：生成 / 推进后把 hazard 盒交给碰撞世界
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
    // 缓拍登场：镜头 / 跑道按缓入缓出曲线推进，角色按脚本速度跑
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

    // 受击减速结束（恢复巡航速度）时播放恢复音，与木质受击声区分；失败 / 重开不播放
    if (this.stumbleRecoverPending && !this.player.isDead && !this.run.isStumbling) {
      this.stumbleRecoverPending = false;
      this.audio.playRecover();
    }

    // 落地灰尘纸屑（仅表现）：离地后重新落地时触发
    if (!this.player.isDead) {
      if (this.player.isGrounded && !this.wasGrounded) {
        this.particles.burst(
          'land',
          this.centerline(this.player.z) + laneX,
          this.player.y,
          this.player.z,
        );
      }
      this.wasGrounded = this.player.isGrounded;
    }

    // 拾取与计分：失败后不再收集、也不再得分
    if (!this.player.isDead) {
      this.pickups.sync(this.spawner.chunks, this.spawner.revision);
      this.pickups.update(
        {
          x: laneX,
          z: this.player.z,
          radius: CONFIG.player.radius,
          bottomY: this.player.y,
          topY: this.player.y + this.player.height,
        },
        this.dimension.mode,
        dt,
      );
      this.score.advanceTo(this.player.z);
      this.maxMultiplierSeen = Math.max(this.maxMultiplierSeen, this.score.multiplier);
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
      this.audio.playSfx('dimensionWarn');
      this.events.emit('dimension.warn', { mode: warning });
    }
    if (plan !== null) {
      this.dimensionWarningAdjustment = plan.adjustment;
      this.switchCountdownZ = plan.distance;
    }
    this.dimensionWarning = warning;

    // 本轮结束：镜头类失败要等镜头把角色甩出画面并停留后
    if (!this.resultsShown && this.player.resultsReady) {
      this.resultsShown = true;
      this.finishRun();
    }
  }

  /** 结算：更新存档 → 快照 → 状态机 → Results 界面 */
  private finishRun(): void {
    const distance = this.player.z;
    const beforeBest = this.save.data.bestScore;
    const beforeDistance = this.save.data.bestDistance;
    const scored = Math.floor(this.score.score);
    this.save.recordRun({ score: scored, distance, coins: this.score.coins });
    this.maxMultiplierSeen = Math.max(this.maxMultiplierSeen, this.score.multiplier);
    this.newRecord = scored > beforeBest || Math.floor(distance) > beforeDistance;
    if (this.newRecord) this.audio.playSfx('record');
    this.results = {
      distance,
      coins: this.score.coins,
      stars: this.score.stars,
      gems: this.score.gems,
      maxMultiplier: this.maxMultiplierSeen,
      score: this.score.score,
    };
    this.stateMachine.go('results');
    this.ui.hud.element.hidden = true;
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
    this.lastLogicSteps = logicSteps;
    this.fpsElapsed += Math.max(0, frameDelta);
    this.fpsFrames += 1;
    if (this.fpsElapsed >= 0.25) {
      this.fpsValue = this.fpsFrames / this.fpsElapsed;
      this.fpsElapsed = 0;
      this.fpsFrames = 0;
    }
    if (this.stateMachine.current === 'boot') {
      // 加载页：先渲染首帧证明 WebGL 可用，再进主菜单
      this.renderer.render(this.scene.scene, this.cameraRig.camera, frameDelta);
      if (!this.firstFrameRendered) {
        this.firstFrameRendered = true;
        this.events.emit('app:ready', { timestampMs: performance.now() });
        this.bootToMenu();
      }
      return;
    }

    const x = lerp(this.previousX, this.currentX, alpha);
    const y = lerp(this.previousY, this.currentY, alpha);
    const z = lerp(this.previousZ, this.currentZ, alpha);
    const lead = lerp(this.previousLead, this.currentLead, alpha);
    // 维度快照插值：阶段 / 目标相同才插值进度与闪光；阶段切换（切点）直接取当前值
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
    const blend2d =
      phase === 'rotate' ? (target2d ? rotateProgress : 1 - rotateProgress) : target2d ? 1 : 0;
    const windFactor = 1 - smoothStep(blend2d);
    // 切片裁剪在切点原子切换：4.5（3D，等价不裁剪）↔ 2（2D 中央切片）
    const clipHalfWidth = this.view2d
      ? CONFIG.world.sliceHalfWidth
      : CONFIG.camera.blendStages.clipOpenHalfWidth;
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
        groundY: this.world.groundHeightAt(x, z, y),
        hurtFlashRemaining: this.player.hurtFlash,
        shieldRemaining: this.player.shieldRemaining,
        invulnerableRemaining: this.player.invulnerableRemaining,
        magnetRemaining: this.pickups.magnetRemaining,
      },
      frameDelta,
    );
    // 相机 / chunk 场景 / 风线跟随「角色 z + lead」；角色本体仍画在玩家 z
    this.chunkView.sync(this.spawner.chunks, this.spawner.revision);
    this.chunkView.setView2d(this.view2d);
    this.chunkView.update(this.spawner.world.time, cameraZ);
    this.viewTime += frameDelta;
    this.projectileView.update(this.projectiles.slots, {
      view2d: this.view2d,
      centerline: this.centerline,
      slopeAt: (z2) => this.spawner.slopeAt(z2),
      time: this.viewTime,
      playerZ: z,
    });
    this.pickupView.update(this.pickups.pickups, this.centerline, this.viewTime, z);
    this.theme.update(cameraZ, this.centerline, blend2d);
    // 实时阴影：方向光跟随镜头锚点（阴影贴图只覆盖玩家周围一块区域）；按画质档位控制更新节奏
    if (this.shadowCadence > 0) {
      const shadowX = this.centerline(cameraZ);
      const sun = this.scene.sun;
      sun.position.set(shadowX + 16, 30, cameraZ - 4);
      sun.target.position.set(shadowX, 0, cameraZ + 14);
      sun.target.updateMatrixWorld();
      if (this.shadowFrame === 0) this.renderer.requestShadowUpdate();
      this.shadowFrame = (this.shadowFrame + 1) % this.shadowCadence;
    }
    this.cameraRig.update(
      cameraZ,
      { phase, rotateProgress, target2d, clipHalfWidth },
      this.centerline,
    );
    const active = this.stateMachine.current === 'playing';
    // 受击表现（镜头震动 / 色差脉冲）：CameraRig 写入理想机位后叠加本帧偏移
    this.effects.update(frameDelta);
    this.effects.applyTo(this.cameraRig.camera);
    this.speedLines.setOpacityFactor(windFactor);
    this.speedLines.update(cameraZ, cameraSpeed, speedRatio, frameDelta, this.centerline);
    this.sideSpeedLines.update(z, speedRatio, blend2d, this.centerline);
    // 速度风声：巡航满速、受击减速随风声减弱、非游戏状态静音（暂停由 AudioManager.setPaused 静音）
    this.audio.setSpeedLevel(active && !this.player.isDead ? speedRatio : 0);

    // 主菜单 / 暂停 / 结算时世界静止：HUD 只显示零值之外的真实状态，但在非 playing 状态隐藏
    this.ui.hud.element.hidden = !active;
    if (active) {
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
          gems: this.score.gems,
          shieldRemaining: this.player.shieldRemaining,
          magnetRemaining: this.pickups.magnetRemaining,
          secondsToSwitch:
            this.switchCountdownZ === null ? Infinity : (this.switchCountdownZ - z) / this.run.speed,
        },
        frameDelta,
      );
    }

    this.particles.update(frameDelta);
    // 环境纸瓣跟随镜头锚点（菜单 / 结算时同样缓慢飘落）
    this.ambient.update(frameDelta, cameraZ, this.centerline(cameraZ));
    // 色调分级动态参数：高速时边缘径向拉伸（受击掉速回落）+ 受击红晕 + 色差脉冲
    // 「减少动态效果」开启时关闭动态模糊（速度径向拉伸）与风线脉动 / 色差脉冲，受击红晕与提示保留
    const motionReduced = this.save.data.settings.reduceMotion;
    const targetSpeed = active && !motionReduced ? speedRatioAt(cameraSpeed) : 0;
    const targetDamage = active && this.player.hurtFlash > 0 ? 1 : 0;
    this.speedFx = motionReduced ? 0 : damp(this.speedFx, targetSpeed, 6, frameDelta);
    this.damageFx = damp(this.damageFx, targetDamage, 16, frameDelta);
    this.renderer.setGradeState({
      speed: this.speedFx,
      damage: this.damageFx,
      chromatic: this.effects.chromaticLevel,
    });
    this.renderer.render(this.scene.scene, this.cameraRig.camera, frameDelta);
  }

  /**
   * 应用画质档位的阴影设置（Renderer 档位变化时回调）：
   * - full：2048² 阴影贴图、每帧更新；
   * - half：1024²、隔帧更新；
   * - off：不更新阴影；若开局就是低档（还没有分配过阴影贴图）则直接关闭投影，避免空采样与材质重编译。
   */
  private applyShadowQuality(preset: QualityPreset): void {
    const sun = this.scene.sun;
    this.shadowCadence = preset.shadows === 'full' ? 1 : preset.shadows === 'half' ? 2 : 0;
    this.shadowFrame = 0;
    if (preset.shadows === 'off') {
      if (sun.shadow.map === null) {
        sun.castShadow = false;
        this.renderer.webgl.shadowMap.enabled = false;
      }
      sun.shadow.intensity = 0;
      return;
    }
    sun.castShadow = true;
    this.renderer.webgl.shadowMap.enabled = true;
    sun.shadow.intensity = 1;
    const size = preset.shadows === 'full' ? 2048 : 1024;
    if (sun.shadow.mapSize.x !== size) {
      sun.shadow.mapSize.set(size, size);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    this.renderer.requestShadowUpdate();
  }

  // ======================================================================
  // 输入
  // ======================================================================

  /** W 跳跃、S 滑铲、A/D 变道、Esc 暂停、R 重开；无前进 / 停止 / 倒退键。 */
  private readonly handleAction = (action: InputAction, phase: InputPhase): void => {
    const state = this.stateMachine.current;
    // S 是一次性动作：按下触发一次滑铲，松开重新允许下一次
    if (action === 'slide') {
      if (phase === 'press') {
        if (state === 'playing' && !this.player.isDead) {
          if (this.player.isGrounded && !this.player.isSliding) this.audio.playSfx('slide');
          this.player.requestSlide();
        }
      } else {
        this.player.releaseSlide();
      }
      return;
    }

    if (phase !== 'press') return;

    if (action === 'pause') {
      this.handleEscape();
      return;
    }

    if (state === 'menu' && action === 'confirm') {
      this.startFromMenu();
      return;
    }
    if (state === 'results' && (action === 'restart' || action === 'confirm')) {
      this.retryFromResults();
      return;
    }

    if (state !== 'playing') return;
    if (this.player.isDead) return;
    if (action === 'jump') this.player.requestJump();
    if ((action === 'laneLeft' || action === 'laneRight') && !this.dimension.laneInputEnabled) {
      return;
    }
    if (action === 'laneLeft' && this.lanes.moveLeft()) this.audio.playSfx('lane');
    if (action === 'laneRight' && this.lanes.moveRight()) this.audio.playSfx('lane');
  };

  private handleEscape(): void {
    const state = this.stateMachine.current;
    if (state === 'playing' && !this.player.isDead) {
      this.stateMachine.go('paused');
      return;
    }
    if (state === 'paused') {
      this.resumeFromPause();
      return;
    }
    if (state === 'settings' || state === 'howto') {
      this.closeOverlay(state);
      return;
    }
  }

  // ======================================================================
  // 开局 / 重开
  // ======================================================================

  /** 重置所有玩法系统并开始新一轮（从主菜单、重试、暂停重开都要走这里） */
  private beginRun(): void {
    this.audio.playSfx('start');
    // 每局换一个随机种子：轨道、高台、导弹时序与拾取物都不再每局一模一样
    const seed = randomSeed();
    this.run.reset();
    this.lanes.reset();
    this.player.reset();
    this.score.reset();
    this.pickups.reset(seed);
    this.projectiles.reset(seed);
    this.cameraRig.reset();
    this.dimension.reset();
    this.spawner.reset(this.startDistance, seed);
    this.theme.reset();
    // dev-only 起跑距离在重开时仍然生效，方便反复验证维度切换
    if (this.startDistance > 0) {
      this.run.warp(this.startDistance);
      this.player.warp(this.startDistance);
      this.score.warp(this.startDistance);
    }
    this.results = null;
    this.resultsShown = false;
    this.newRecord = false;
    this.maxMultiplierSeen = 1;
    this.dimensionWarning = null;
    this.dimensionWarningAdjustment = 'normal';
    this.switchCountdownZ = null;
    this.stumbleRecoverPending = false;
    this.effects.reset();
    this.autopilot.reset();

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
    this.wasGrounded = true;
    this.damageFx = 0;
    this.ui.hideOverlays();
    this.ui.hud.element.hidden = false;
    this.loop.start();
  }

  /** dev-only 冒烟辅助（发布构建里不存在）：直接触发一次坠落失败，让界面走完整结算流程 */
  forceFailForSmoke(): void {
    if (import.meta.env.DEV && this.stateMachine.current === 'playing') {
      this.player.debugFailForSmoke();
    }
  }
}

// 绑定状态机监听（放在构造之外会丢失 this；在构造末尾绑定更稳妥）
export type { AppearanceId };

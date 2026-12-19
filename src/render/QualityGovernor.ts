/**
 * 自适应画质档位（纯逻辑，不依赖 DOM / three）：
 * 按实测帧时间自动降档，避免集成显卡 / 高分屏下被后期链与阴影拖到 10–25 FPS 的「卡帧」。
 *
 * 设计取舍：
 * - **只降不升**：在 60Hz 垂直同步下 rAF 帧间隔恒为 ~16.7ms，无法判断还有多少余量；
 *   允许升档会让弱机在两档之间来回重建渲染目标（每次都是一次卡顿）。初始档位由
 *   `pickInitialTier` 按 GPU 渲染器字符串估计，之后只降不升。
 * - **只统计正常帧**：切后台 / 暂停恢复后的超大帧间隔（> maxFrameSeconds）整窗丢弃，
 *   启动后的 warmupSeconds 秒内（着色器编译 / 贴图上传 / GLB 加载）不参与判定。
 */

export type QualityTier = 'low' | 'medium' | 'high';

/** 阴影档位：off = 不更新阴影（强度 0）；half = 1024²、隔帧更新；full = 2048²、每帧更新 */
export type ShadowQuality = 'off' | 'half' | 'full';

export interface QualityPreset {
  readonly tier: QualityTier;
  /** 画布像素比上限（与设备 devicePixelRatio 取小） */
  readonly pixelRatioCap: number;
  /** 后期离屏目标的 MSAA 采样数（0 = 关闭） */
  readonly msaa: number;
  /** 是否走后期合成（泛光 + 纸雕调色 + 色调映射）；false = 直接渲染到屏幕 */
  readonly post: boolean;
  /** 泛光缓冲相对内部渲染分辨率的比例（0 = 关闭泛光） */
  readonly bloomScale: number;
  /** 高速径向拉伸强度（0 = 关闭；只在后期合成里生效） */
  readonly radialStretch: number;
  readonly shadows: ShadowQuality;
}

export const QUALITY_TIERS: readonly QualityTier[] = ['low', 'medium', 'high'];

export const QUALITY_PRESETS: Readonly<Record<QualityTier, QualityPreset>> = {
  high: {
    tier: 'high',
    pixelRatioCap: 2,
    msaa: 2,
    post: true,
    bloomScale: 0.5,
    radialStretch: 1,
    shadows: 'full',
  },
  medium: {
    tier: 'medium',
    pixelRatioCap: 1.25,
    msaa: 0,
    post: true,
    bloomScale: 0.25,
    radialStretch: 0,
    shadows: 'half',
  },
  low: {
    tier: 'low',
    pixelRatioCap: 1,
    msaa: 0,
    post: false,
    bloomScale: 0,
    radialStretch: 0,
    shadows: 'off',
  },
};

/** 按 GPU 渲染器字符串估计起始档位（只影响起点；弱机会由 QualityGovernor 继续降档） */
export function pickInitialTier(gpuRenderer: string): QualityTier {
  const name = gpuRenderer.toLowerCase();
  if (name.length === 0) return 'high';
  if (/swiftshader|llvmpipe|softpipe|software|microsoft basic/.test(name)) return 'low';
  // 集显 / 移动端 GPU：起点给 medium（关 MSAA、半分辨率泛光、1024² 隔帧阴影），实测不够再降 low
  if (/intel/.test(name) && !/arc/.test(name)) return 'medium';
  if (/mali|adreno|powervr|videocore/.test(name)) return 'medium';
  return 'high';
}

export function tierIndex(tier: QualityTier): number {
  return tier === 'low' ? 0 : tier === 'medium' ? 1 : 2;
}

export function nextLowerTier(tier: QualityTier): QualityTier | null {
  return tier === 'high' ? 'medium' : tier === 'medium' ? 'low' : null;
}

export interface QualityGovernorOptions {
  /** 统计窗口时长（s） */
  readonly windowSeconds?: number;
  /** 窗口平均帧间隔超过它就算慢帧（ms）；默认 22（约 45 FPS） */
  readonly slowFrameMs?: number;
  /** 单帧超过它算一次卡顿（ms）；默认 45 */
  readonly hitchMs?: number;
  /** 一个窗口内卡顿帧达到这个数就按慢窗口处理；默认 2 */
  readonly hitchCount?: number;
  /** 连续多少个慢窗口才降档；默认 2（2 × 0.5s = 1s） */
  readonly slowWindows?: number;
  /** 启动后的预热时长（s），期间不判定；默认 1.5 */
  readonly warmupSeconds?: number;
  /** 两次降档之间的最短间隔（s）；默认 0.8 */
  readonly downgradeCooldown?: number;
  /** 超过该值的帧间隔直接丢弃（切后台 / 暂停恢复）；默认 0.25s */
  readonly maxFrameSeconds?: number;
}

interface ResolvedOptions {
  readonly windowSeconds: number;
  readonly slowFrameMs: number;
  readonly hitchMs: number;
  readonly hitchCount: number;
  readonly slowWindows: number;
  readonly warmupSeconds: number;
  readonly downgradeCooldown: number;
  readonly maxFrameSeconds: number;
}

/**
 * 自适应降档器：
 * - `sample(frameDelta)` 每帧调用一次，喂入原始帧间隔（s）；
 * - 每 windowSeconds 统计一次平均帧间隔与卡顿次数；连续 slowWindows 个慢窗口就把档位降一级
 *   （high → medium → low），返回新档位；否则返回 null；
 * - `lock(tier)` 后不再自动变化（dev-only ?fx= 用）。
 */
export class QualityGovernor {
  private tierValue: QualityTier;
  private lockedValue = false;
  private readonly options: ResolvedOptions;
  private warmupLeft: number;
  private windowElapsed = 0;
  private windowFrames = 0;
  private windowMs = 0;
  private windowHitches = 0;
  private slowStreak = 0;
  private sinceChange = 0;

  constructor(initial: QualityTier = 'high', options: QualityGovernorOptions = {}) {
    this.tierValue = initial;
    this.options = {
      windowSeconds: options.windowSeconds ?? 0.5,
      slowFrameMs: options.slowFrameMs ?? 22,
      hitchMs: options.hitchMs ?? 45,
      hitchCount: options.hitchCount ?? 2,
      slowWindows: options.slowWindows ?? 2,
      warmupSeconds: options.warmupSeconds ?? 1.5,
      downgradeCooldown: options.downgradeCooldown ?? 0.8,
      maxFrameSeconds: options.maxFrameSeconds ?? 0.25,
    };
    this.warmupLeft = this.options.warmupSeconds;
  }

  get tier(): QualityTier {
    return this.tierValue;
  }

  get locked(): boolean {
    return this.lockedValue;
  }

  /** 固定档位（dev-only ?fx=；锁定后 sample 恒返回 null） */
  lock(tier: QualityTier): void {
    this.lockedValue = true;
    this.tierValue = tier;
    this.resetWindow();
    this.slowStreak = 0;
    this.sinceChange = 0;
  }

  /**
   * 喂入一帧原始帧间隔（s）。档位发生变化时返回新档位，否则 null。
   * 预热期 / 切后台的超大帧间隔只清空当前窗口，不计入判定。
   */
  sample(frameDeltaSeconds: number): QualityTier | null {
    if (this.lockedValue) return null;
    if (!Number.isFinite(frameDeltaSeconds) || frameDeltaSeconds <= 0) return null;
    if (frameDeltaSeconds > this.options.maxFrameSeconds) {
      this.resetWindow();
      return null;
    }
    if (this.warmupLeft > 0) {
      this.warmupLeft -= frameDeltaSeconds;
      return null;
    }

    this.sinceChange += frameDeltaSeconds;
    this.windowElapsed += frameDeltaSeconds;
    this.windowFrames += 1;
    this.windowMs += frameDeltaSeconds * 1000;
    if (frameDeltaSeconds * 1000 > this.options.hitchMs) this.windowHitches += 1;
    if (this.windowElapsed < this.options.windowSeconds) return null;

    const avgMs = this.windowMs / Math.max(1, this.windowFrames);
    const slow = avgMs > this.options.slowFrameMs || this.windowHitches >= this.options.hitchCount;
    this.resetWindow();
    if (!slow) {
      this.slowStreak = 0;
      return null;
    }
    this.slowStreak += 1;
    if (this.slowStreak < this.options.slowWindows) return null;
    if (this.sinceChange < this.options.windowSeconds * this.options.slowWindows) return null;
    if (this.sinceChange < this.options.downgradeCooldown) return null;

    const next = nextLowerTier(this.tierValue);
    if (next === null) {
      this.slowStreak = 0;
      return null;
    }
    this.tierValue = next;
    this.resetWindow();
    this.slowStreak = 0;
    this.sinceChange = 0;
    return next;
  }

  private resetWindow(): void {
    this.windowElapsed = 0;
    this.windowFrames = 0;
    this.windowMs = 0;
    this.windowHitches = 0;
  }
}

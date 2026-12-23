/**
 * 音频管理（第二十五批）：背景音乐 + 游戏音效。
 * 素材全部为 CC0（出处见 public/audio/CREDITS.txt）：
 * - BGM：Juhani Junkala《5 Chiptunes (Action)》（OpenGameArt，CC0）的 title screen / level1；
 * - SFX：Kenney Digital Audio / UI Audio（CC0）与少量 8-bit 风格音效。
 *
 * 浏览器自动播放策略：AudioContext / Audio 必须由用户手势解锁；首次 pointerdown / keydown 后
 * 才真正播放，之前的音乐 / 音效请求只记录状态（不会报错）。所有 play() 失败都静默忽略，
 * 不影响玩法与无头冒烟。
 */

export type MusicTrack = 'none' | 'menu' | 'game';

export type SfxName =
  | 'jump'
  | 'doubleJump'
  | 'jumpPad'
  | 'land'
  | 'slide'
  | 'lane'
  | 'coin'
  | 'star'
  | 'gem'
  | 'shield'
  | 'shieldBreak'
  | 'magnet'
  | 'stumble'
  | 'hit'
  | 'missileWarn'
  | 'dimensionWarn'
  | 'dimensionSwitch'
  | 'click'
  | 'start'
  | 'record';

interface SfxDef {
  /** 相对 audio/ 的路径 */
  readonly file: string;
  /** 相对主音量的音效增益 */
  readonly volume: number;
  /** 同时可叠加播放的次数（金币等高频音效允许重叠） */
  readonly pool: number;
}

interface MusicDef {
  readonly file: string;
  /** 相对主音量的音乐增益 */
  readonly volume: number;
}

export const SFX_DEFINITIONS: Readonly<Record<SfxName, SfxDef>> = {
  jump: { file: 'sfx/jump.ogg', volume: 0.55, pool: 2 },
  doubleJump: { file: 'sfx/double-jump.ogg', volume: 0.52, pool: 2 },
  jumpPad: { file: 'sfx/jump-pad.ogg', volume: 0.55, pool: 1 },
  land: { file: 'sfx/land.ogg', volume: 0.3, pool: 2 },
  slide: { file: 'sfx/slide.ogg', volume: 0.55, pool: 1 },
  lane: { file: 'sfx/lane.ogg', volume: 0.28, pool: 2 },
  coin: { file: 'sfx/coin.ogg', volume: 0.52, pool: 4 },
  star: { file: 'sfx/star.ogg', volume: 0.54, pool: 2 },
  gem: { file: 'sfx/gem.ogg', volume: 0.44, pool: 1 },
  shield: { file: 'sfx/shield.ogg', volume: 0.46, pool: 1 },
  shieldBreak: { file: 'sfx/shield-break.ogg', volume: 0.65, pool: 1 },
  magnet: { file: 'sfx/magnet.ogg', volume: 0.46, pool: 1 },
  stumble: { file: 'sfx/stumble.ogg', volume: 0.7, pool: 1 },
  hit: { file: 'sfx/hit.ogg', volume: 0.75, pool: 1 },
  missileWarn: { file: 'sfx/missile-warn.ogg', volume: 0.36, pool: 1 },
  dimensionWarn: { file: 'sfx/dimension-warn.ogg', volume: 0.42, pool: 1 },
  dimensionSwitch: { file: 'sfx/dimension-switch.ogg', volume: 0.5, pool: 1 },
  click: { file: 'sfx/click.wav', volume: 0.32, pool: 2 },
  start: { file: 'sfx/start.ogg', volume: 0.55, pool: 1 },
  record: { file: 'sfx/record.ogg', volume: 0.5, pool: 1 },
};

export const MUSIC_DEFINITIONS: Readonly<Record<Exclude<MusicTrack, 'none'>, MusicDef>> = {
  menu: { file: 'bgm/title-screen.mp3', volume: 0.5 },
  game: { file: 'bgm/level1.mp3', volume: 0.36 },
};

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/** 相对 audio/ 的资源 → 页面可加载 URL（兼容任意子路径部署） */
function audioUrl(file: string): string {
  return `${import.meta.env.BASE_URL}audio/${file}`;
}

export class AudioManager {
  private masterVolume = 0.8;
  private unlocked = false;
  private musicTrack: MusicTrack = 'none';
  private musicPaused = false;
  private hiddenPaused = false;
  private readonly music = new Map<Exclude<MusicTrack, 'none'>, HTMLAudioElement>();
  private readonly pools = new Map<SfxName, { elements: HTMLAudioElement[]; next: number }>();
  /** P8 速度风声：首次解锁后创建 WebAudio 循环噪声（带通滤波 + 增益随速度 / 主音量 / 暂停变化） */
  private audioContext: AudioContext | null = null;
  private windGain: GainNode | null = null;
  /** 当前速度感请求（0..1，由 App 每帧写入；暂停 / 切后台时静音） */
  private speedLevel = 0;

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', this.unlock, { passive: true });
      window.addEventListener('keydown', this.unlock, { passive: true });
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibilityChange);
    }
  }

  /** 是否已获得用户手势解锁（浏览器自动播放策略） */
  get isUnlocked(): boolean {
    return this.unlocked;
  }

  /** 当前音乐轨（调试 / 测试用） */
  get currentTrack(): MusicTrack {
    return this.musicTrack;
  }

  get isMusicPaused(): boolean {
    return this.musicPaused;
  }

  /** 主音量（0..1）：同时缩放 BGM 与全部 SFX */
  setMasterVolume(volume: number): void {
    this.masterVolume = clampVolume(volume);
    for (const [track, audio] of this.music) {
      audio.volume = clampVolume(this.masterVolume * MUSIC_DEFINITIONS[track].volume);
    }
    this.applyWind();
  }

  /**
   * 速度感 0..1（巡航 1，受击减速 / 非游戏状态 0）：驱动循环风声增益；
   * 纯表现，不改变速度、判定或存档；暂停 / 切后台时静音。
   */
  setSpeedLevel(level: number): void {
    this.speedLevel = clampVolume(level);
    this.applyWind();
  }

  /** 速度恢复音（受击结束）：用 WebAudio 合成一段干净的上升双音，与木质受击声明确区分 */
  playRecover(): void {
    if (!this.unlocked || this.masterVolume <= 0) return;
    const ctx = this.ensureAudioContext();
    if (ctx === null) return;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(392, now);
    osc.frequency.exponentialRampToValueAtTime(784, now + 0.18);
    const peak = Math.max(0.0001, this.masterVolume * 0.1);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peak, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  /** 当前速度风声增益（0..1，供调试 / 冒烟读取） */
  get windGainLevel(): number {
    return this.currentWindGain();
  }

  /** 切到指定音乐轨：menu = 标题曲，game = 第一关，none = 停止 */
  setMusic(track: MusicTrack): void {
    if (this.musicTrack === track) return;
    const previous = this.currentAudio();
    if (previous !== null) previous.pause();
    this.musicTrack = track;
    if (track === 'none') return;
    this.ensureTrack(track);
    const audio = this.music.get(track);
    if (audio !== undefined) audio.currentTime = 0;
    this.applyMusic();
  }

  /** 暂停 / 恢复当前音乐（游戏暂停、切后台） */
  setPaused(paused: boolean): void {
    this.musicPaused = paused;
    const audio = this.currentAudio();
    if (audio !== null) {
      if (paused || this.hiddenPaused) audio.pause();
      else if (this.unlocked) this.applyMusic();
    }
    this.applyWind();
  }

  /** 播放一次性音效：静默忽略自动播放限制 / 解码失败 */
  playSfx(name: SfxName): void {
    if (!this.unlocked || this.masterVolume <= 0) return;
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return;
    const def = SFX_DEFINITIONS[name];
    let pool = this.pools.get(name);
    if (pool === undefined) {
      pool = { elements: [], next: 0 };
      this.pools.set(name, pool);
    }
    let audio: HTMLAudioElement | undefined = pool.elements.find(
      (element) => element.paused || element.ended,
    );
    if (audio === undefined) {
      if (pool.elements.length < def.pool) {
        audio = new Audio(audioUrl(def.file));
        audio.preload = 'auto';
        pool.elements.push(audio);
      } else if (pool.elements.length > 0) {
        pool.next = (pool.next + 1) % pool.elements.length;
        audio = pool.elements[pool.next];
      }
    }
    if (audio === undefined) return;
    audio.currentTime = 0;
    audio.volume = clampVolume(this.masterVolume * def.volume);
    const result = audio.play();
    if (result !== undefined) void result.catch(() => {});
  }

  /** 首次用户手势：解锁音频并开始播放已请求的音乐 */
  private readonly unlock = (): void => {
    if (this.unlocked) return;
    this.unlocked = true;
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', this.unlock);
      window.removeEventListener('keydown', this.unlock);
    }
    this.ensureAudioContext();
    this.applyMusic();
    this.applyWind();
  };

  /** 切后台静音（visibility 隐藏时暂停音乐与风声，回到前台恢复；手动暂停仍保持暂停） */
  private readonly onVisibilityChange = (): void => {
    this.hiddenPaused = typeof document !== 'undefined' && document.hidden;
    const audio = this.currentAudio();
    if (this.hiddenPaused) {
      audio?.pause();
    } else if (this.unlocked && !this.musicPaused) {
      this.applyMusic();
    }
    this.applyWind();
  };

  private ensureAudioContext(): AudioContext | null {
    if (this.audioContext !== null) return this.audioContext;
    if (typeof window === 'undefined') return null;
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Ctor === undefined) return null;
    try {
      const ctx = new Ctor();
      // 2 秒循环白噪声 + 带通滤波，得到柔和的「风掠过」底噪（不占素材、不会盖过 BGM / SFX）
      const length = Math.floor(ctx.sampleRate * 2);
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let seed = 0x1f2e3d4c;
      for (let i = 0; i < length; i += 1) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        data[i] = (seed / 0xffffffff) * 2 - 1;
      }
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 760;
      filter.Q.value = 0.65;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      source.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      source.start();
      this.audioContext = ctx;
      this.windGain = gain;
      this.applyWind();
      return ctx;
    } catch {
      return null;
    }
  }

  private currentWindGain(): number {
    if (!this.unlocked || this.musicPaused || this.hiddenPaused) return 0;
    return clampVolume(this.speedLevel * this.masterVolume * 0.055);
  }

  private applyWind(): void {
    const gain = this.windGain;
    if (gain === null || this.audioContext === null) return;
    const target = this.currentWindGain();
    try {
      gain.gain.setTargetAtTime(target, this.audioContext.currentTime, 0.12);
    } catch {
      gain.gain.value = target;
    }
  }

  private currentAudio(): HTMLAudioElement | null {
    if (this.musicTrack === 'none') return null;
    return this.music.get(this.musicTrack) ?? null;
  }

  private ensureTrack(track: Exclude<MusicTrack, 'none'>): HTMLAudioElement | null {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
    let audio = this.music.get(track);
    if (audio === undefined) {
      audio = new Audio(audioUrl(MUSIC_DEFINITIONS[track].file));
      audio.loop = true;
      audio.preload = 'auto';
      this.music.set(track, audio);
    }
    return audio;
  }

  private applyMusic(): void {
    if (this.musicTrack === 'none') return;
    const audio = this.ensureTrack(this.musicTrack);
    if (audio === null) return;
    audio.volume = clampVolume(this.masterVolume * MUSIC_DEFINITIONS[this.musicTrack].volume);
    if (this.musicPaused || this.hiddenPaused || !this.unlocked) return;
    if (!audio.paused) return;
    const result = audio.play();
    if (result !== undefined) void result.catch(() => {});
  }
}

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
  private readonly music = new Map<Exclude<MusicTrack, 'none'>, HTMLAudioElement>();
  private readonly pools = new Map<SfxName, { elements: HTMLAudioElement[]; next: number }>();

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', this.unlock, { passive: true });
      window.addEventListener('keydown', this.unlock, { passive: true });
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
    if (audio === null) return;
    if (paused) {
      audio.pause();
      return;
    }
    if (this.unlocked) this.applyMusic();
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
    this.applyMusic();
  };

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
    if (this.musicPaused || !this.unlocked) return;
    if (!audio.paused) return;
    const result = audio.play();
    if (result !== undefined) void result.catch(() => {});
  }
}

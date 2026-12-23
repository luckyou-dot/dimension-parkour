import { describe, expect, it } from 'vitest';
import {
  AudioManager,
  MUSIC_DEFINITIONS,
  SFX_DEFINITIONS,
  type SfxName,
} from '../../../src/audio/AudioManager';

describe('音频管理（第二十五批）', () => {
  it('BGM / SFX 映射完整且文件路径唯一', () => {
    expect(Object.keys(MUSIC_DEFINITIONS).sort()).toEqual(['game', 'menu']);
    const expectedSfx: readonly SfxName[] = [
      'jump',
      'doubleJump',
      'jumpPad',
      'land',
      'slide',
      'lane',
      'coin',
      'star',
      'gem',
      'shield',
      'shieldBreak',
      'magnet',
      'stumble',
      'hit',
      'missileWarn',
      'dimensionWarn',
      'dimensionSwitch',
      'click',
      'start',
      'record',
    ];
    for (const name of expectedSfx) {
      const def = SFX_DEFINITIONS[name];
      expect(def.file, name).toMatch(/^sfx\/.+\.(ogg|wav)$/);
      expect(def.volume, name).toBeGreaterThan(0);
      expect(def.pool, name).toBeGreaterThanOrEqual(1);
    }
    const files = Object.values(SFX_DEFINITIONS).map((def) => def.file);
    expect(new Set(files).size).toBe(files.length);
    for (const def of Object.values(MUSIC_DEFINITIONS)) {
      expect(def.file).toMatch(/^bgm\/.+\.mp3$/);
      expect(def.volume).toBeGreaterThan(0);
    }
  });

  it('无 window 环境（单测 / 预渲染）下调用不抛错，音乐轨 / 暂停状态可查询', () => {
    const manager = new AudioManager();
    expect(manager.isUnlocked).toBe(false);
    expect(manager.currentTrack).toBe('none');
    manager.setMasterVolume(0.42);
    manager.setMasterVolume(Number.NaN);
    manager.setMusic('menu');
    expect(manager.currentTrack).toBe('menu');
    manager.playSfx('jump');
    manager.setPaused(true);
    expect(manager.isMusicPaused).toBe(true);
    manager.setPaused(false);
    manager.setMusic('game');
    expect(manager.currentTrack).toBe('game');
    manager.setMusic('game');
    expect(manager.currentTrack).toBe('game');
    manager.setMusic('none');
    expect(manager.currentTrack).toBe('none');
    // P8：速度风声 / 速度恢复音在无 window（无 AudioContext）环境下也必须静默安全
    manager.setSpeedLevel(1);
    expect(manager.windGainLevel).toBe(0);
    manager.setSpeedLevel(0.5);
    manager.setMasterVolume(0.8);
    manager.playRecover();
    expect(manager.windGainLevel).toBe(0);
  });
});

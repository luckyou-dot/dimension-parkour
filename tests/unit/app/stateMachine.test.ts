import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../../src/app/config';
import { DEFAULT_SETTINGS, sanitizeSettings, withSetting } from '../../../src/app/Settings';
import { StateMachine, StateTransitionError, type AppState } from '../../../src/app/StateMachine';

describe('StateMachine', () => {
  it('从 boot 起步，只能先进入 menu', () => {
    const sm = new StateMachine();
    expect(sm.current).toBe('boot');
    expect(sm.can('menu')).toBe(true);
    expect(sm.can('playing')).toBe(false);
    expect(() => sm.go('playing')).toThrow(StateTransitionError);
    expect(sm.current).toBe('boot');
    sm.go('menu');
    expect(sm.current).toBe('menu');
  });

  it('完整流程：menu → settings → menu → playing → paused → playing → results → playing → paused → menu', () => {
    const sm = new StateMachine();
    const visited: AppState[] = [];
    sm.on((to) => visited.push(to));
    sm.go('menu');
    sm.go('settings');
    sm.go('menu');
    sm.go('playing');
    sm.go('paused');
    sm.go('playing');
    sm.go('results');
    sm.go('playing');
    sm.go('paused');
    sm.go('menu');
    expect(visited).toEqual([
      'menu',
      'settings',
      'menu',
      'playing',
      'paused',
      'playing',
      'results',
      'playing',
      'paused',
      'menu',
    ]);
    expect(sm.current).toBe('menu');
    expect(sm.isPlaying).toBe(false);
  });

  it('暂停中可进设置 / 操作说明，overlayOrigin 记住来源便于返回', () => {
    const sm = new StateMachine();
    sm.go('menu');
    sm.go('settings');
    expect(sm.overlayOrigin).toBe('menu');
    sm.go('menu');

    sm.go('playing');
    sm.go('paused');
    sm.go('settings');
    expect(sm.overlayOrigin).toBe('paused');
    sm.go('paused');
    sm.go('howto');
    expect(sm.overlayOrigin).toBe('paused');
    sm.go('paused');
    expect(sm.current).toBe('paused');
  });

  it('结算只能回到 playing（重试）或 menu（主菜单），不能直接进暂停', () => {
    const sm = new StateMachine();
    sm.go('menu');
    sm.go('playing');
    sm.go('results');
    expect(sm.can('paused')).toBe(false);
    expect(() => sm.go('paused')).toThrow(StateTransitionError);
    expect(sm.current).toBe('results');
    expect(sm.can('playing')).toBe(true);
    expect(sm.can('menu')).toBe(true);
    sm.go('menu');
    expect(sm.current).toBe('menu');
  });

  it('非法流转抛 StateTransitionError 且不改状态', () => {
    const sm = new StateMachine();
    sm.go('menu');
    expect(() => sm.go('paused')).toThrow(StateTransitionError);
    expect(() => sm.go('results')).toThrow(StateTransitionError);
    expect(sm.current).toBe('menu');
    sm.go('playing');
    expect(() => sm.go('boot')).toThrow(StateTransitionError);
    // 2026-12-18 单外观后已删除 appearance 状态：不再是合法目标
    expect(() => sm.go('appearance' as unknown as AppState)).toThrow(StateTransitionError);
    expect(sm.current).toBe('playing');
  });

  it('on 订阅可取消；reset 回到 boot', () => {
    const sm = new StateMachine();
    let count = 0;
    const off = sm.on(() => {
      count += 1;
    });
    sm.go('menu');
    off();
    sm.go('playing');
    expect(count).toBe(1);
    sm.reset();
    expect(sm.current).toBe('boot');
  });
});

describe('Settings', () => {
  it('默认值与范围钳制', () => {
    expect(DEFAULT_SETTINGS).toEqual({ masterVolume: 0.8, screenShake: true, reduceMotion: false });
    expect(sanitizeSettings({ masterVolume: 2 }).masterVolume).toBe(1);
    expect(sanitizeSettings({ masterVolume: -1 }).masterVolume).toBe(0);
    expect(sanitizeSettings({ masterVolume: Number.NaN }).masterVolume).toBe(DEFAULT_SETTINGS.masterVolume);
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
  });

  it('withSetting 返回新对象（不修改入参）', () => {
    const base = { ...DEFAULT_SETTINGS };
    const next = withSetting(base, 'screenShake', false);
    expect(next.screenShake).toBe(false);
    expect(base.screenShake).toBe(true);
    expect(withSetting(base, 'masterVolume', 0.42).masterVolume).toBe(0.42);
  });

  it('外观不参与玩法配置：只保留棱镜，CONFIG 里没有按外观区分的字段', () => {
    // 配置里不存在按外观区分的字段（外观只存在于 gameplay/appearances.json）
    expect(Object.keys(CONFIG.player).sort()).toEqual(['radius', 'slideHeight', 'standHeight']);
    expect('appearance' in CONFIG).toBe(false);
  });
});

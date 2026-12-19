import { describe, expect, it } from 'vitest';
import {
  QUALITY_PRESETS,
  QUALITY_TIERS,
  QualityGovernor,
  nextLowerTier,
  pickInitialTier,
  tierIndex,
  type QualityTier,
} from '../../../src/render/QualityGovernor';

/** 连续喂帧，返回第一次发生的档位变化（没有变化返回 null） */
function feed(governor: QualityGovernor, dtSeconds: number, count: number): QualityTier | null {
  let changed: QualityTier | null = null;
  for (let i = 0; i < count; i += 1) {
    const result = governor.sample(dtSeconds);
    if (result !== null && changed === null) changed = result;
  }
  return changed;
}

describe('画质档位预设（QualityGovernor）', () => {
  it('三档由低到高：low 无后期 / 无阴影 / 像素比 1；medium 关 MSAA / 半分辨率阴影；high 全开', () => {
    expect(QUALITY_TIERS).toEqual(['low', 'medium', 'high']);
    expect(tierIndex('low')).toBeLessThan(tierIndex('medium'));
    expect(tierIndex('medium')).toBeLessThan(tierIndex('high'));
    expect(nextLowerTier('high')).toBe('medium');
    expect(nextLowerTier('medium')).toBe('low');
    expect(nextLowerTier('low')).toBeNull();

    const low = QUALITY_PRESETS.low;
    const medium = QUALITY_PRESETS.medium;
    const high = QUALITY_PRESETS.high;
    expect(low.post).toBe(false);
    expect(low.shadows).toBe('off');
    expect(low.msaa).toBe(0);
    expect(low.pixelRatioCap).toBe(1);

    expect(medium.post).toBe(true);
    expect(medium.msaa).toBe(0);
    expect(medium.shadows).toBe('half');
    expect(medium.pixelRatioCap).toBeLessThan(high.pixelRatioCap);

    expect(high.post).toBe(true);
    expect(high.msaa).toBeGreaterThan(0);
    expect(high.shadows).toBe('full');
    expect(high.bloomScale).toBeGreaterThan(medium.bloomScale);
    expect(high.radialStretch).toBeGreaterThan(0);
  });

  it('pickInitialTier：按 GPU 渲染器字符串给起始档位（集显 medium、软件渲染 low、独显 high）', () => {
    expect(pickInitialTier('ANGLE (Intel, Intel(R) UHD Graphics (0x000046A3) Direct3D11)')).toBe(
      'medium',
    );
    expect(pickInitialTier('ANGLE (Intel, Intel(R) UHD Graphics 620)')).toBe('medium');
    expect(pickInitialTier('ANGLE (Intel, Intel(R) Arc(TM) A770 Graphics)')).toBe('high');
    expect(pickInitialTier('ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Laptop GPU)')).toBe('high');
    expect(pickInitialTier('ANGLE (AMD, AMD Radeon RX 6600)')).toBe('high');
    expect(pickInitialTier('Google SwiftShader')).toBe('low');
    expect(pickInitialTier('llvmpipe (LLVM 15.0.7, 256 bits)')).toBe('low');
    expect(pickInitialTier('Adreno (TM) 740')).toBe('medium');
    expect(pickInitialTier('')).toBe('high');
  });

  it('持续慢帧（>22ms）连续两个 0.5s 窗口后降一档：high → medium → low，之后不再变化', () => {
    const governor = new QualityGovernor('high', { warmupSeconds: 0 });
    // 40ms 帧（25 FPS）：前 2 个窗口不降档，第 2 个窗口结束（约 1.04s）降到 medium
    expect(feed(governor, 0.04, 30)).toBe('medium');
    expect(governor.tier).toBe('medium');
    // 再持续慢帧 → 降到 low
    expect(feed(governor, 0.04, 30)).toBe('low');
    expect(governor.tier).toBe('low');
    // 最低档后继续慢帧不会再变化，也不会返回非 null
    expect(feed(governor, 0.04, 60)).toBeNull();
    expect(governor.tier).toBe('low');
  });

  it('高帧率（12ms ≈ 83 FPS）不降档', () => {
    const governor = new QualityGovernor('high', { warmupSeconds: 0 });
    expect(feed(governor, 0.012, 300)).toBeNull();
    expect(governor.tier).toBe('high');
  });

  it('预热期内的慢帧不计入判定', () => {
    const governor = new QualityGovernor('high', { warmupSeconds: 1.0 });
    // 预热 1s 内喂 60ms 慢帧：全部忽略
    expect(feed(governor, 0.06, 15)).toBeNull();
    expect(governor.tier).toBe('high');
  });

  it('窗口内出现 ≥2 帧长卡顿（>45ms）时按慢窗口处理，即使平均帧间隔很快', () => {
    const governor = new QualityGovernor('high', { warmupSeconds: 0 });
    // 第一窗：约 0.5s 的 10ms 帧里夹两次 60ms 长卡顿
    feed(governor, 0.01, 10);
    feed(governor, 0.06, 1);
    feed(governor, 0.01, 10);
    feed(governor, 0.06, 1);
    feed(governor, 0.01, 18);
    expect(governor.tier).toBe('high'); // 只累积了一个慢窗口
    // 第二窗同样模式 → 降档
    feed(governor, 0.01, 10);
    feed(governor, 0.06, 1);
    feed(governor, 0.01, 10);
    feed(governor, 0.06, 1);
    const last = feed(governor, 0.01, 18);
    expect(last).toBe('medium');
    expect(governor.tier).toBe('medium');
  });

  it('切后台 / 暂停恢复的超大帧间隔（>0.25s）丢弃并清空当前窗口，不计为慢帧', () => {
    const governor = new QualityGovernor('high', { warmupSeconds: 0 });
    feed(governor, 0.04, 12); // 已接近一个慢窗口（0.48s）
    expect(governor.sample(2.5)).toBeNull(); // 超大间隔：丢弃并清空窗口
    feed(governor, 0.04, 12); // 重新累积（仍未到降档）
    expect(governor.tier).toBe('high');
  });

  it('lock 固定档位后 sample 恒返回 null（dev-only ?fx= 覆盖）', () => {
    const governor = new QualityGovernor('high', { warmupSeconds: 0 });
    governor.lock('high');
    expect(governor.locked).toBe(true);
    expect(feed(governor, 0.08, 120)).toBeNull();
    expect(governor.tier).toBe('high');

    const lockedMedium = new QualityGovernor('medium', { warmupSeconds: 0 });
    lockedMedium.lock('medium');
    expect(feed(lockedMedium, 0.08, 120)).toBeNull();
    expect(lockedMedium.tier).toBe('medium');
  });

  it('medium 起始档在持续慢帧下只降到 low（不会跳过或升高）', () => {
    const governor = new QualityGovernor('medium', { warmupSeconds: 0 });
    expect(feed(governor, 0.05, 25)).toBe('low');
    expect(governor.tier).toBe('low');
  });
});

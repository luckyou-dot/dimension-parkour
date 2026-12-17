import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../../src/app/config';
import { ScoreManager } from '../../../src/gameplay/ScoreManager';

describe('计分', () => {
  it('初始为 0 分、1.0 倍率', () => {
    const score = new ScoreManager();
    expect(score.score).toBe(0);
    expect(score.multiplier).toBe(1);
    expect(score.coins).toBe(0);
    expect(score.stars).toBe(0);
  });

  it('距离分：1 分 / m × 倍率', () => {
    const score = new ScoreManager();
    score.advanceTo(100);
    expect(score.score).toBe(100);
    score.advanceTo(150.5);
    expect(score.score).toBeCloseTo(150.5, 9);
  });

  it('距离分只计正向增量：停在实体前 / 失败后不再得分，也不倒退', () => {
    const score = new ScoreManager();
    score.advanceTo(40);
    score.advanceTo(40);
    expect(score.score).toBe(40);
    score.advanceTo(30);
    expect(score.score).toBe(40);
    score.advanceTo(50);
    expect(score.score).toBe(50);
  });

  it('金币 +10 × 倍率，星星 +50 × 倍率', () => {
    const score = new ScoreManager();
    score.addCoin();
    expect(score.score).toBe(CONFIG.score.coinScore);
    score.addStar();
    expect(score.score).toBe(CONFIG.score.coinScore + CONFIG.score.starScore);
    expect(score.coins).toBe(1);
    expect(score.stars).toBe(1);
  });

  it('每 5 颗星倍率 +0.5，最高 5.0×', () => {
    const score = new ScoreManager();
    const seen: number[] = [];
    for (let i = 1; i <= 45; i += 1) {
      score.addStar();
      seen.push(score.multiplier);
    }
    expect(seen.slice(0, 4)).toEqual([1, 1, 1, 1]);
    expect(seen[4]).toBe(1.5);
    expect(seen[9]).toBe(2);
    expect(seen[14]).toBe(2.5);
    expect(seen[39]).toBe(5);
    // 第 40 颗之后封顶
    expect(seen[40]).toBe(CONFIG.score.maxMultiplier);
    expect(seen[44]).toBe(CONFIG.score.maxMultiplier);
  });

  it('倍率生效后的金币 / 星星 / 距离分按新倍率计', () => {
    const score = new ScoreManager();
    for (let i = 0; i < 5; i += 1) score.addStar();
    expect(score.multiplier).toBe(1.5);
    const before = score.score;
    score.addCoin();
    expect(score.score - before).toBeCloseTo(CONFIG.score.coinScore * 1.5, 9);
    score.advanceTo(10);
    expect(score.score - before).toBeCloseTo(CONFIG.score.coinScore * 1.5 + 10 * 1.5, 9);
  });

  it('第 5 颗星本身按升级前的倍率计分，升级从下一份得分开始', () => {
    const score = new ScoreManager();
    for (let i = 0; i < 4; i += 1) score.addStar();
    const before = score.score;
    score.addStar();
    expect(score.score - before).toBe(CONFIG.score.starScore);
    expect(score.multiplier).toBe(1.5);
  });

  it('总分只增不减：重开才归零', () => {
    const score = new ScoreManager();
    score.advanceTo(200);
    score.addCoin();
    const total = score.score;
    score.advanceTo(200);
    expect(score.score).toBe(total);
    score.reset();
    expect(score.score).toBe(0);
    expect(score.coins).toBe(0);
    expect(score.stars).toBe(0);
    expect(score.multiplier).toBe(1);
    // 重开后距离从 0 重新计
    score.advanceTo(10);
    expect(score.score).toBe(10);
  });
});

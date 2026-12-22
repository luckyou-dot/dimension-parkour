import { CONFIG } from '../app/config';

/**
 * 计分（纯类：不依赖渲染 / DOM，可单测）：
 * - 距离分：每前进 1m 得 `distanceScorePerMeter × 当前倍率`；
 * - 金币：`coinScore × 当前倍率`；
 * - 星星：`starScore × 当前倍率`；每 `starsPerMultiplierStep` 颗星倍率 +`multiplierStep`，封顶 `maxMultiplier`；
 * - 宝石（第二十四批）：`gemScore × 当前倍率`（高于金币 / 星星），单独计数，不增加星星数 / 倍率；
 * - 总分只增不减：受击、被实体挡住、失败都不扣分，也不清倍率。
 *
 * 星星自己的得分按**收集瞬间的倍率**（升级前）计算，升级从下一份得分开始生效。
 * 距离分按玩家实际前进的米数累加（倍率在途中变化时，前后的米数各按当时的倍率计）。
 */
export class ScoreManager {
  private total = 0;
  private lastDistance = 0;
  private coinCount = 0;
  private starCount = 0;
  private gemCount = 0;

  /** 总分（未取整的精确值；HUD 显示时向下取整） */
  get score(): number {
    return this.total;
  }

  get coins(): number {
    return this.coinCount;
  }

  get stars(): number {
    return this.starCount;
  }

  get gems(): number {
    return this.gemCount;
  }

  /** 当前倍率：1.0 起，每 5 颗星 +0.5，最高 5.0 */
  get multiplier(): number {
    const { starsPerMultiplierStep, multiplierStep, maxMultiplier } = CONFIG.score;
    return Math.min(
      maxMultiplier,
      1 + Math.floor(this.starCount / starsPerMultiplierStep) * multiplierStep,
    );
  }

  /** 玩家距离前进到 distance：只计正向增量（停在实体前、失败后都不再得分） */
  advanceTo(distance: number): void {
    const delta = distance - this.lastDistance;
    if (delta <= 0) return;
    this.lastDistance = distance;
    this.total += delta * CONFIG.score.distanceScorePerMeter * this.multiplier;
  }

  addCoin(): void {
    this.coinCount += 1;
    this.total += CONFIG.score.coinScore * this.multiplier;
  }

  addStar(): void {
    this.total += CONFIG.score.starScore * this.multiplier;
    this.starCount += 1;
  }

  addGem(): void {
    this.total += CONFIG.score.gemScore * this.multiplier;
    this.gemCount += 1;
  }

  reset(): void {
    this.total = 0;
    this.lastDistance = 0;
    this.coinCount = 0;
    this.starCount = 0;
    this.gemCount = 0;
  }

  /**
   * 调试 / 验证用：把计分起点放到指定距离（不加分）。
   * 只在 dev 的 ?startDistance 入口调用；发布构建不会走到。
   */
  warp(distance: number): void {
    this.lastDistance = Math.max(0, distance);
  }
}

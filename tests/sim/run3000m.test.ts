import { describe, expect, it } from 'vitest';
import { simulateRun } from './simulateRun';

describe('P8 无头 3000m 整局模拟', () => {
  it(
    '种子 20261228 连续跑 ≥3000m：无报错、无失败、无规划失败（无必死组合）',
    { timeout: 240_000 },
    () => {
      const result = simulateRun({ seed: 20261228, targetDistance: 3000 });
      const detail = JSON.stringify(result);
      expect(result.dead, detail).toBe(false);
      expect(result.reachedTarget, detail).toBe(true);
      expect(result.planFailures, detail).toBe(0);
      expect(result.stumbles, detail).toBe(0);
      expect(result.dimensionSwitches, detail).toBeGreaterThanOrEqual(15);
      expect(result.coins + result.stars + result.gems, detail).toBeGreaterThan(0);
      expect(result.score, detail).toBeGreaterThan(3000);
      // 活跃 chunk / 拾取物 / 飞行物数量有界，说明没有随里程持续堆积
      expect(result.maxActiveChunks, detail).toBeLessThanOrEqual(16);
      expect(result.maxPickups, detail).toBeLessThanOrEqual(500);
      expect(result.maxProjectiles, detail).toBeLessThanOrEqual(4);
    },
  );

  it(
    '换种子 20261229 连续跑 ≥3000m：每局随机种子下依然可通关',
    { timeout: 240_000 },
    () => {
      const result = simulateRun({ seed: 20261229, targetDistance: 3000 });
      const detail = JSON.stringify(result);
      expect(result.dead, detail).toBe(false);
      expect(result.reachedTarget, detail).toBe(true);
      expect(result.planFailures, detail).toBe(0);
      expect(result.maxActiveChunks, detail).toBeLessThanOrEqual(16);
      expect(result.maxPickups, detail).toBeLessThanOrEqual(500);
    },
  );
});

import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/app/config';
import {
  computeSwitchSafetyWindowLength,
  isSwitchLandingSafe,
  switchLandingClearance,
  switchProtectionDuration,
  type SwitchObstacle,
} from '../../src/gameplay/switchSafety';

const R = CONFIG.player.radius;

/** 与 P3 调试轨道布局一致的障碍列表：65 全宽断崖、85 侧道立柱、95 中道护栏 */
const OBSTACLES: readonly SwitchObstacle[] = [
  { z: 65, depth: 3, lane: null },
  { z: 85, depth: 1, lane: 0 },
  { z: 95, depth: 0.14, lane: 1 },
];

describe('换维落地安全窗', () => {
  it('保护时长：3D→2D≈2.30s，2D→3D≈1.25s', () => {
    expect(switchProtectionDuration('2d')).toBeCloseTo(2.3, 6);
    expect(switchProtectionDuration('3d')).toBeCloseTo(1.25, 6);
  });

  it('窗长由速度推导：保护行程 + 反应距离', () => {
    const speed = CONFIG.run.speed; // 10
    expect(computeSwitchSafetyWindowLength(speed, '2d')).toBeCloseTo(
      speed * (switchProtectionDuration('2d') + CONFIG.dimension.switchReactionLead),
      6,
    );
    expect(computeSwitchSafetyWindowLength(speed, '3d')).toBeCloseTo(
      speed * (switchProtectionDuration('3d') + CONFIG.dimension.switchReactionLead),
      6,
    );
  });

  it('车道相关性：2D 计入侧道，3D 仅计中道 / 全景', () => {
    // z=80 之后：2D 最近障碍是 85 的侧道立柱；3D 忽略它，最近是 95 的中道护栏
    const c2d = switchLandingClearance(80, '2d', OBSTACLES);
    const c3d = switchLandingClearance(80, '3d', OBSTACLES);
    expect(c3d).toBeGreaterThan(c2d);
    expect(c2d).toBeCloseTo(85 - 0.5 - R - 80, 6); // 立柱 depth 1 → 半 0.5
    expect(c3d).toBeCloseTo(95 - 0.07 - R - 80, 6); // 护栏 depth 0.14 → 半 0.07
  });

  it('gap 在两种模式下都算危险（断崖仍结算）', () => {
    // z=60 之后最近是 65 的全宽断崖（depth 3 → 半 1.5）
    const c2d = switchLandingClearance(60, '2d', OBSTACLES);
    const c3d = switchLandingClearance(60, '3d', OBSTACLES);
    expect(c2d).toBeCloseTo(65 - 1.5 - R - 60, 6);
    expect(c3d).toBeCloseTo(c2d, 6);
  });

  it('速度决定安全窗：密集障碍下低速判安全、高速判不安全', () => {
    // z=80：2D 净空约 4.15m、3D 净空约 14.58m；低速窗小 → 安全，高速窗大 → 不安全
    expect(isSwitchLandingSafe(80, '3d', OBSTACLES, 1)).toBe(true);
    expect(isSwitchLandingSafe(80, '2d', OBSTACLES, 1)).toBe(true);
    expect(isSwitchLandingSafe(80, '3d', OBSTACLES, CONFIG.run.speed)).toBe(false);
    expect(isSwitchLandingSafe(80, '2d', OBSTACLES, CONFIG.run.speed)).toBe(false);
  });

  it('前方已无相关障碍时净空为 Infinity 且判安全', () => {
    expect(switchLandingClearance(300, '2d', OBSTACLES)).toBe(Infinity);
    expect(isSwitchLandingSafe(300, '2d', OBSTACLES)).toBe(true);
  });

  it('障碍压在切点上时净空为 0', () => {
    expect(switchLandingClearance(64.5, '2d', OBSTACLES)).toBe(0);
  });
});

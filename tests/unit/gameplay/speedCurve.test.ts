import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../../src/app/config';
import { RunManager, speedAtDistance, speedRatioAt } from '../../../src/gameplay/RunManager';
import {
  SIDE_STREAKS,
  SideSpeedLines,
  createSideStreakLayout,
  sideStreakOpacity,
} from '../../../src/render/SideSpeedLines';

describe('恒定速度 speedAtDistance', () => {
  it('全程恒定速度（起点与 3000m 处一致）', () => {
    expect(CONFIG.run.speed).toBeGreaterThan(0);
    expect(speedAtDistance(0)).toBeCloseTo(CONFIG.run.speed, 12);
    expect(speedAtDistance(3000)).toBeCloseTo(CONFIG.run.speed, 12);
  });

  it('任意距离（含负距离 / 极远处）都返回同一恒定速度', () => {
    for (const distance of [-100, 0, 1, 250, 500, 1500, 2500, 3000, 100000]) {
      expect(speedAtDistance(distance)).toBeCloseTo(CONFIG.run.speed, 12);
    }
  });
});

describe('速度比例 speedRatioAt（仅用于速度感表现）', () => {
  it('参考区间 [stumble.minSpeed, run.speed]：下界 0，上界 1，中间线性', () => {
    expect(speedRatioAt(CONFIG.stumble.minSpeed)).toBeCloseTo(0, 12);
    expect(speedRatioAt(CONFIG.run.speed)).toBeCloseTo(1, 12);
    const mid = (CONFIG.stumble.minSpeed + CONFIG.run.speed) / 2;
    expect(speedRatioAt(mid)).toBeCloseTo(0.5, 12);
  });

  it('巡航速度的速度感比例恒为 1', () => {
    expect(speedRatioAt(speedAtDistance(1234))).toBe(1);
  });

  it('低于参考下界 / 高于参考上界时钳制到 [0, 1]', () => {
    expect(speedRatioAt(CONFIG.stumble.minSpeed - 10)).toBe(0);
    expect(speedRatioAt(CONFIG.run.speed + 10)).toBe(1);
  });
});

describe('RunManager 自动前进', () => {
  it('起点速度等于恒定速度，前进后距离与 z 同步增加', () => {
    const run = new RunManager();
    expect(run.speed).toBeCloseTo(CONFIG.run.speed, 12);
    expect(run.distance).toBe(0);

    run.advance(1);
    expect(run.distance).toBeCloseTo(CONFIG.run.speed, 12);
    expect(run.z).toBeCloseTo(run.distance, 12);
  });

  it('只向前推进：负 dt 不会倒退', () => {
    const run = new RunManager();
    run.advance(2);
    const z = run.z;
    run.advance(-5);
    expect(run.z).toBeCloseTo(z, 12);
  });

  it('长跑 400s 后越过 2500m，速度仍为恒定值', () => {
    const run = new RunManager();
    const dt = CONFIG.loop.fixedDt;
    for (let step = 0; step < 60 * 400; step += 1) {
      run.advance(dt);
    }
    expect(run.distance).toBeGreaterThan(2500);
    expect(run.speed).toBeCloseTo(CONFIG.run.speed, 12);
  });

  it('reset 后回到起点', () => {
    const run = new RunManager();
    run.advance(10);
    run.reset();
    expect(run.distance).toBe(0);
    expect(run.speed).toBeCloseTo(CONFIG.run.speed, 12);
  });
});

describe('巡航速度与速度感（Task 7.5）', () => {
  it('run.speed 为 11 m/s，speedAtDistance 在任意距离都恒为 11', () => {
    expect(CONFIG.run.speed).toBe(11);
    for (const distance of [-500, 0, 1, 37, 999, 3000, 123456]) {
      expect(speedAtDistance(distance)).toBe(11);
    }
  });

  it('巡航时 speedRatioAt(run.speed) === 1（巡航与长跑后都一样）', () => {
    expect(speedRatioAt(CONFIG.run.speed)).toBe(1);
    const run = new RunManager();
    expect(speedRatioAt(run.speed)).toBe(1);
    for (let step = 0; step < 60 * 30; step += 1) {
      run.advance(CONFIG.loop.fixedDt);
    }
    expect(speedRatioAt(run.speed)).toBe(1);
  });

  it('Stumble：受击瞬间速度感比例回落但仍大于 0，保持后线性恢复到 1', () => {
    const run = new RunManager();
    run.applyStumble();

    const held = run.speed;
    expect(held).toBeCloseTo(CONFIG.run.speed * CONFIG.stumble.speedFactor, 9);
    expect(held).toBeGreaterThan(CONFIG.stumble.minSpeed);
    const heldRatio = speedRatioAt(held);
    expect(heldRatio).toBeGreaterThan(0);
    expect(heldRatio).toBeLessThan(1);

    run.advance(CONFIG.stumble.holdDuration);
    expect(run.stumblePhase).toBe('hold');
    expect(speedRatioAt(run.speed)).toBeCloseTo(heldRatio, 12);

    let previous = speedRatioAt(run.speed);
    for (let step = 0; step < 60 * 3; step += 1) {
      run.advance(CONFIG.loop.fixedDt);
      const ratio = speedRatioAt(run.speed);
      expect(ratio).toBeGreaterThanOrEqual(previous - 1e-9);
      previous = ratio;
    }
    expect(run.isStumbling).toBe(false);
    run.advance(0);
    expect(run.speed).toBeCloseTo(CONFIG.run.speed, 9);
    expect(speedRatioAt(run.speed)).toBe(1);
  });
});

describe('2D 侧视速度线布局（SideSpeedLines，纯函数）', () => {
  const layout = createSideStreakLayout();
  /** 16:9 下 2D 画面相对玩家 z 的横向可见范围：[lookAhead − 半宽, lookAhead + 半宽] */
  const halfWidth = CONFIG.camera.side.orthoSize * (16 / 9);
  const visibleBehind = CONFIG.camera.side.lookAhead - halfWidth;
  const visibleAhead = CONFIG.camera.side.lookAhead + halfWidth;

  it('布局确定：重复生成完全一致（固定种子、无随机源）', () => {
    expect(createSideStreakLayout()).toEqual(layout);
  });

  it('光条数量与配置一致', () => {
    expect(SIDE_STREAKS.count).toBeGreaterThan(0);
    expect(layout).toHaveLength(SIDE_STREAKS.count);
  });

  it('全部落在画面上部高度带：高于任何障碍与角色二段跳的最高头顶，且在画面顶边以内', () => {
    const obstacleTop = Math.max(
      CONFIG.obstacle.ironFrameHeight,
      CONFIG.obstacle.pillarShortHeight,
      CONFIG.obstacle.pillarTallHeight,
      CONFIG.obstacle.phaseWall.upperTop,
      CONFIG.obstacle.saw.pivotHeight,
      CONFIG.obstacle.lowBarBottom + CONFIG.obstacle.lowBarHeight,
      CONFIG.obstacle.guardrailBottom + CONFIG.obstacle.guardrailHeight,
    );
    const jumpApex =
      CONFIG.jump.firstJumpSpeed ** 2 / (2 * CONFIG.jump.gravity) +
      CONFIG.jump.doubleJumpSpeed ** 2 / (2 * CONFIG.jump.gravity);
    const headTop = jumpApex + CONFIG.player.standHeight;
    const visibleTop = CONFIG.camera.side.height + CONFIG.camera.side.orthoSize;

    expect(SIDE_STREAKS.yMin).toBeGreaterThan(obstacleTop);
    expect(SIDE_STREAKS.yMin).toBeGreaterThan(headTop);
    expect(SIDE_STREAKS.yMax).toBeLessThan(visibleTop);
    for (const streak of layout) {
      expect(streak.y).toBeGreaterThanOrEqual(SIDE_STREAKS.yMin);
      expect(streak.y).toBeLessThanOrEqual(SIDE_STREAKS.yMax);
    }
  });

  it('沿前进方向（+Z）铺开并覆盖 2D 画面横向可见范围，两端淡出区在画面之外', () => {
    const nearFadeEdge = -SIDE_STREAKS.zBehind + SIDE_STREAKS.fadeOut;
    const farFadeEdge = SIDE_STREAKS.zAhead - SIDE_STREAKS.fadeIn;
    expect(nearFadeEdge).toBeLessThanOrEqual(visibleBehind);
    expect(farFadeEdge).toBeGreaterThanOrEqual(visibleAhead);
    for (const streak of layout) {
      expect(streak.z).toBeGreaterThanOrEqual(-SIDE_STREAKS.zBehind);
      expect(streak.z).toBeLessThanOrEqual(SIDE_STREAKS.zAhead);
    }
  });

  it('光条细长：长度系数在 [0.7, 1.3] 内，粗细远小于长度', () => {
    for (const streak of layout) {
      expect(streak.lengthFactor).toBeGreaterThanOrEqual(0.7);
      expect(streak.lengthFactor).toBeLessThanOrEqual(1.3);
    }
    expect(SIDE_STREAKS.thickness).toBeLessThan(SIDE_STREAKS.minLength * 0.7);
  });
});

describe('2D 侧视速度线不透明度（SideSpeedLines，纯函数）', () => {
  it('3D 下完全淡出，2D 下淡入', () => {
    expect(sideStreakOpacity(1, 0)).toBe(0);
    expect(sideStreakOpacity(1, 1)).toBeCloseTo(SIDE_STREAKS.maxOpacity, 12);
    const half = sideStreakOpacity(1, 0.5);
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(SIDE_STREAKS.maxOpacity);
  });

  it('巡航（速度比例 1）最强，受击减速（速度比例趋近 0）减弱但仍可见', () => {
    expect(sideStreakOpacity(1, 1)).toBeCloseTo(SIDE_STREAKS.maxOpacity, 12);
    expect(sideStreakOpacity(0, 1)).toBeCloseTo(SIDE_STREAKS.minOpacity, 12);
    expect(sideStreakOpacity(0, 1)).toBeGreaterThan(0);

    const stumbleSpeed = Math.max(
      CONFIG.run.speed * CONFIG.stumble.speedFactor,
      CONFIG.stumble.minSpeed,
    );
    const stumbleOpacity = sideStreakOpacity(speedRatioAt(stumbleSpeed), 1);
    expect(stumbleOpacity).toBeGreaterThan(0);
    expect(stumbleOpacity).toBeLessThan(sideStreakOpacity(1, 1));
  });
});

describe('SideSpeedLines 实例（不启动浏览器）', () => {
  const span = SIDE_STREAKS.zBehind + SIDE_STREAKS.zAhead;

  /** 各光条的世界 z（实例矩阵的平移 + mesh 的 z） */
  function worldZs(lines: SideSpeedLines): number[] {
    const matrix = new THREE.Matrix4();
    const zs: number[] = [];
    for (let i = 0; i < SIDE_STREAKS.count; i += 1) {
      lines.mesh.getMatrixAt(i, matrix);
      zs.push((matrix.elements[14] ?? 0) + lines.mesh.position.z);
    }
    return zs;
  }

  it('挂到传入的场景；3D 下隐藏、2D 下可见', () => {
    const scene = new THREE.Scene();
    const lines = new SideSpeedLines(scene);
    expect(lines.mesh.parent).toBe(scene);

    lines.update(0, 1, 0);
    expect(lines.mesh.visible).toBe(false);
    lines.update(0, 1, 1);
    expect(lines.mesh.visible).toBe(true);
  });

  it('光条世界坐标固定：锚点推进后相对锚点后退同样的距离，只在循环点回绕', () => {
    const scene = new THREE.Scene();
    const lines = new SideSpeedLines(scene);
    lines.update(0, 1, 1);
    const before = worldZs(lines);

    lines.update(11, 1, 1);
    const after = worldZs(lines);

    expect(after).toHaveLength(before.length);
    for (let i = 0; i < before.length; i += 1) {
      const delta = ((((after[i] ?? 0) - (before[i] ?? 0)) % span) + span) % span;
      expect(Math.min(delta, span - delta)).toBeLessThan(1e-6);
    }
  });
});

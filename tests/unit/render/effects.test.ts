import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { EFFECTS_TUNING, Effects } from '../../../src/render/Effects';
import { SideSpeedLines } from '../../../src/render/SideSpeedLines';
import { SpeedLines } from '../../../src/render/SpeedLines';

/** 测试里读取私有字段 */
interface SpeedLinesProbe {
  material: THREE.MeshBasicMaterial;
  mesh: THREE.InstancedMesh;
}
interface SideSpeedLinesProbe {
  material: THREE.MeshBasicMaterial;
}

function freshCamera(): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(58, 16 / 9, 0.1, 400);
  camera.position.set(0, 4.2, -10);
  camera.up.set(0, 1, 0);
  camera.lookAt(0, 1.2, 8);
  camera.updateMatrixWorld();
  return camera;
}

describe('P8 受击表现 / 减少动态效果', () => {
  it('镜头震动：叠加后产生位移与滚转，随时间指数衰减归零', () => {
    const effects = new Effects({ screenShake: true, reduceMotion: false });
    const camera = freshCamera();
    effects.addShake(0.6);
    effects.update(1 / 60);
    effects.applyTo(camera);
    const moved = new THREE.Vector3(0, 4.2, -10).distanceTo(camera.position);
    expect(moved).toBeGreaterThan(0);
    expect(moved).toBeLessThanOrEqual(EFFECTS_TUNING.maxOffsetX + EFFECTS_TUNING.maxOffsetY + 1e-6);
    const offset = effects.currentOffset;
    expect(Math.abs(offset.roll)).toBeGreaterThan(0);

    // 衰减到 0 后不再改动机位
    effects.update(1);
    const before = camera.position.clone();
    effects.update(1 / 60);
    effects.applyTo(camera);
    expect(camera.position.distanceTo(before)).toBe(0);
    expect(effects.shakeLevel).toBe(0);
  });

  it('屏幕震动关闭 / 减少动态效果开启时：抖动与色差脉冲均被禁用', () => {
    const noShake = new Effects({ screenShake: false, reduceMotion: false });
    noShake.addShake(0.8);
    noShake.pulseChromatic(0.8);
    noShake.update(1 / 60);
    expect(noShake.shakeLevel).toBe(0);
    expect(noShake.currentOffset.x).toBe(0);
    expect(noShake.chromaticLevel).toBeGreaterThan(0);

    const reduced = new Effects({ screenShake: true, reduceMotion: true });
    reduced.addShake(0.8);
    reduced.pulseChromatic(0.8);
    reduced.update(1 / 60);
    expect(reduced.shakeLevel).toBe(0);
    expect(reduced.chromaticLevel).toBe(0);
    expect(reduced.motionReduced).toBe(true);
    // 运行中打开减少动态效果：旧震动 / 色差立刻清零
    const live = new Effects({ screenShake: true, reduceMotion: false });
    live.addShake(0.7);
    live.pulseChromatic(0.7);
    live.setOptions({ reduceMotion: true });
    expect(live.shakeLevel).toBe(0);
    expect(live.chromaticLevel).toBe(0);
  });

  it('色差脉冲按每秒衰减速率归零', () => {
    const effects = new Effects();
    effects.pulseChromatic(1);
    effects.update(0.1);
    const afterOne = effects.chromaticLevel;
    expect(afterOne).toBeGreaterThan(0);
    expect(afterOne).toBeLessThan(1);
    effects.update(1);
    expect(effects.chromaticLevel).toBe(0);
    effects.pulseChromatic(1);
    effects.reset();
    expect(effects.chromaticLevel).toBe(0);
  });

  it('速度风线：减少动态效果开启时冻结整体 / 逐条脉动，关闭时随时间闪烁', () => {
    const scene = new THREE.Scene();
    const lines = new SpeedLines(scene);
    const material = (lines as unknown as SpeedLinesProbe).material;
    lines.update(0, 11, 1, 0.05, () => 0);
    const a = material.opacity;
    lines.update(0, 11, 1, 0.12, () => 0);
    const b = material.opacity;
    expect(Math.abs(a - b)).toBeGreaterThan(0.0005);

    lines.setReduceMotion(true);
    lines.update(0, 11, 1, 0.1, () => 0);
    const c = material.opacity;
    lines.update(0, 11, 1, 0.37, () => 0);
    const d = material.opacity;
    expect(c).toBeCloseTo(d, 8);
    // 减少动态效果下风线仍按速度显示（不是关闭），但长度收敛（略短）
    expect(c).toBeGreaterThan(0);
  });

  it('2D 侧视速度线：减少动态效果开启后透明度不再随距离脉动', () => {
    const scene = new THREE.Scene();
    const lines = new SideSpeedLines(scene);
    const material = (lines as unknown as SideSpeedLinesProbe).material;
    lines.update(100, 1, 1, () => 0);
    const a = material.opacity;
    lines.update(101.3, 1, 1, () => 0);
    const b = material.opacity;
    expect(Math.abs(a - b)).toBeGreaterThan(0.0005);

    lines.setReduceMotion(true);
    lines.update(102.1, 1, 1, () => 0);
    const c = material.opacity;
    lines.update(103.4, 1, 1, () => 0);
    const d = material.opacity;
    expect(c).toBeCloseTo(d, 8);
    expect(c).toBeGreaterThan(0);
  });
});

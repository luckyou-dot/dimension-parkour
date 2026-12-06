import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/app/config';
import { CameraRig } from '../../src/render/CameraRig';

const DT = 1 / 60;

describe('CameraRig（3D 跟随与速度感）', () => {
  it('起步：位置与朝向符合规范，FOV 为基础值', () => {
    const rig = new CameraRig(16 / 9);
    rig.update(0, 0, 0, DT);

    expect(rig.camera.fov).toBeCloseTo(CONFIG.camera.fov3d, 12);
    expect(rig.camera.position.x).toBeCloseTo(0, 12);
    expect(rig.camera.position.y).toBeCloseTo(3.6, 12);
    expect(rig.camera.position.z).toBeCloseTo(-6.5, 12);

    const direction = new THREE.Vector3();
    rig.camera.getWorldDirection(direction);
    const expected = new THREE.Vector3(0, 1.2 - 3.6, 3 - -6.5).normalize();
    expect(direction.x).toBeCloseTo(expected.x, 6);
    expect(direction.y).toBeCloseTo(expected.y, 6);
    expect(direction.z).toBeCloseTo(expected.z, 6);
  });

  it('满速时 FOV 拉宽到 fov3dMax，中速线性', () => {
    const rig = new CameraRig(16 / 9);

    rig.update(0, 0, 1, DT);
    expect(rig.camera.fov).toBeCloseTo(CONFIG.camera.fov3dMax, 12);

    rig.update(0, 0, 0.5, DT);
    expect(rig.camera.fov).toBeCloseTo((CONFIG.camera.fov3d + CONFIG.camera.fov3dMax) / 2, 12);
  });

  it('速度比例越界时钳制', () => {
    const rig = new CameraRig(16 / 9);
    rig.update(0, 0, 2, DT);
    expect(rig.camera.fov).toBeCloseTo(CONFIG.camera.fov3dMax, 12);

    rig.update(0, 0, -1, DT);
    expect(rig.camera.fov).toBeCloseTo(CONFIG.camera.fov3d, 12);
  });

  it('变道过渡中相机只平移、不偏航，避免二次摆动', () => {
    const rig = new CameraRig(16 / 9);
    rig.update(2.5, 100, 0.5, DT);

    const direction = new THREE.Vector3();
    rig.camera.getWorldDirection(direction);
    expect(Math.abs(direction.x)).toBeLessThan(1e-9);

    const expected = new THREE.Vector3(0, 1.2 - 3.6, 3 - -6.5).normalize();
    expect(direction.y).toBeCloseTo(expected.y, 9);
    expect(direction.z).toBeCloseTo(expected.z, 9);
  });

  it('相机 x 平滑跟随 player.x * 0.5，z 严格跟随', () => {
    const rig = new CameraRig(16 / 9);
    const targetX = 2.5 * CONFIG.camera.follow3d.xFollow;

    rig.update(2.5, 100, 0.5, DT);
    expect(rig.camera.position.x).toBeGreaterThan(0);
    expect(rig.camera.position.x).toBeLessThan(targetX);
    expect(rig.camera.position.z).toBeCloseTo(100 + CONFIG.camera.follow3d.offsetZ, 12);

    for (let i = 0; i < 300; i += 1) {
      rig.update(2.5, 100, 0.5, DT);
    }
    expect(rig.camera.position.x).toBeCloseTo(targetX, 6);
  });
});

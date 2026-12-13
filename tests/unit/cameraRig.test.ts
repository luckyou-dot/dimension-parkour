import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/app/config';
import { CameraRig, type DimensionCameraState } from '../../src/render/CameraRig';

const ASPECT = 16 / 9;
const CHASE = CONFIG.camera.chase;
const SIDE = CONFIG.camera.side;
const STAGES = CONFIG.camera.blendStages;
const ENTRANCE_SCREEN_X = CONFIG.camera.entranceScreenX2d;
const DEG2RAD = Math.PI / 180;

/** 3D→2D 登场起点的 2D 前视距离（由宽高比推出，使角色落在左侧 6%） */
function edgeLookAhead(aspect: number): number {
  return SIDE.orthoSize * aspect * (1 - 2 * ENTRANCE_SCREEN_X);
}

/** 追尾姿态的视线俯角（向下为正） */
const CHASE_PITCH = Math.atan2(
  CHASE.height - CHASE.lookHeight,
  CHASE.distanceBehind + CHASE.lookAhead,
);

function stable3d(clipHalfWidth = STAGES.clipOpenHalfWidth): DimensionCameraState {
  return { phase: 'stable', rotateProgress: 1, target2d: false, clipHalfWidth };
}

function stable2d(clipHalfWidth = CONFIG.world.sliceHalfWidth): DimensionCameraState {
  return { phase: 'stable', rotateProgress: 1, target2d: true, clipHalfWidth };
}

function rotateState(
  rotateProgress: number,
  target2d: boolean,
  clipHalfWidth = 3.25,
): DimensionCameraState {
  return { phase: 'rotate', rotateProgress, target2d, clipHalfWidth };
}

function entranceState(target2d: boolean, clipHalfWidth = 3.25): DimensionCameraState {
  return { phase: 'entrance', rotateProgress: 1, target2d, clipHalfWidth };
}

/** 世界点的屏幕横向比例（0..1） */
function screenX(rig: CameraRig, worldY: number, charZ: number): number | null {
  return rig.screenXOf(0, worldY, charZ);
}

/** 世界点的屏幕纵向比例（0 = 底边，1 = 顶边） */
function screenFromBottom(rig: CameraRig, worldY: number, charZ: number): number {
  rig.camera.updateMatrixWorld();
  const point = new THREE.Vector3(0, worldY, charZ).project(rig.camera);
  return (point.y + 1) / 2;
}

describe('CameraRig（两段式换维：转镜 → 登场）', () => {
  it('3D stable：相机在角色后方追尾，FOV 52，投影为透视', () => {
    const rig = new CameraRig(ASPECT);
    rig.update(100, stable3d());
    rig.camera.updateMatrixWorld();

    expect(rig.projectionBlend).toBe(0);
    expect(rig.fov).toBeCloseTo(CHASE.fov, 12);
    expect(rig.orthoSize).toBeCloseTo(SIDE.orthoSize, 12);
    expect(rig.camera.position.x).toBeCloseTo(0, 9);
    expect(rig.camera.position.y).toBeCloseTo(CHASE.height, 9);
    expect(rig.camera.position.z).toBeCloseTo(100 - CHASE.distanceBehind, 9);

    const forward = new THREE.Vector3();
    rig.camera.getWorldDirection(forward);
    expect(forward.x).toBeCloseTo(0, 6);
    expect(forward.y).toBeCloseTo(-Math.sin(CHASE_PITCH), 6);
    expect(forward.z).toBeCloseTo(Math.cos(CHASE_PITCH), 6);

    expect(rig.yawDeg).toBeCloseTo(0, 6);
    expect(rig.pitchDeg).toBeCloseTo(CHASE_PITCH / DEG2RAD, 6);

    // 透视投影矩阵的 w 行：elements[11] = -1、elements[15] = 0
    expect(rig.camera.projectionMatrix.elements[11] ?? 0).toBeCloseTo(-1, 9);
    expect(rig.camera.projectionMatrix.elements[15] ?? 0).toBeCloseTo(0, 9);
  });

  it('2D stable：相机在 -X 正侧视，投影为正交，角色约 32%、地面约 22%', () => {
    const rig = new CameraRig(ASPECT);
    rig.update(100, stable2d());
    rig.camera.updateMatrixWorld();

    expect(rig.projectionBlend).toBe(1);
    expect(rig.camera.position.x).toBeCloseTo(-SIDE.distance, 9);
    expect(rig.camera.position.y).toBeCloseTo(SIDE.height, 9);
    expect(rig.camera.position.z).toBeCloseTo(100 + SIDE.lookAhead, 9);

    const forward = new THREE.Vector3();
    rig.camera.getWorldDirection(forward);
    expect(forward.x).toBeCloseTo(1, 9);
    expect(forward.y).toBeCloseTo(0, 9);
    expect(forward.z).toBeCloseTo(0, 9);
    expect(rig.yawDeg).toBeCloseTo(90, 6);
    expect(rig.pitchDeg).toBeCloseTo(0, 6);

    // 正交投影矩阵：elements[11] = 0、elements[15] = 1
    expect(rig.camera.projectionMatrix.elements[11] ?? 0).toBeCloseTo(0, 9);
    expect(rig.camera.projectionMatrix.elements[15] ?? 0).toBeCloseTo(1, 9);

    const midScreenX = screenX(rig, CONFIG.player.standHeight / 2, 100);
    expect(midScreenX).not.toBeNull();
    expect(midScreenX!).toBeGreaterThan(0.29);
    expect(midScreenX!).toBeLessThan(0.33);

    const feet = screenFromBottom(rig, 0, 100);
    const head = screenFromBottom(rig, CONFIG.player.standHeight, 100);
    expect(feet).toBeGreaterThan(0.2);
    expect(feet).toBeLessThan(0.24);
    expect(head - feet).toBeGreaterThan(0.15);
    expect(head - feet).toBeLessThan(0.2);
  });

  it('rotate 中点：极坐标圆弧一半、yaw 45°、俯角 1/4、投影中间值', () => {
    const rig = new CameraRig(ASPECT);
    rig.update(100, stable3d());
    const start = rig.camera.position.clone();
    const startMatrix = rig.camera.projectionMatrix.clone();

    rig.update(100, rotateState(0.5, true));

    const edge = edgeLookAhead(ASPECT);
    const endRadius = Math.hypot(SIDE.distance, edge);
    const endAngle = Math.atan2(SIDE.distance, -edge);
    const angle = endAngle / 2;
    const radius = (CHASE.distanceBehind + endRadius) / 2;

    expect(rig.camera.position.x).toBeCloseTo(-radius * Math.sin(angle), 6);
    expect(rig.camera.position.y).toBeCloseTo((CHASE.height + SIDE.height) / 2, 6);
    expect(rig.camera.position.z).toBeCloseTo(100 - radius * Math.cos(angle), 6);
    expect(rig.yawDeg).toBeCloseTo(45, 6);
    expect(rig.pitchDeg).toBeCloseTo((CHASE_PITCH * 0.25) / DEG2RAD, 6);
    expect(rig.camera.projectionMatrix.elements[11] ?? 0).toBeCloseTo(-0.5, 9);
    expect(rig.camera.projectionMatrix.elements[15] ?? 0).toBeCloseTo(0.5, 9);

    // 转镜全程连续：相机位置逐帧小步移动、yaw 单调、角色横向单调左移
    let prev = start;
    let prevYaw = 0;
    let prevScreenX = 1;
    const steps = 40;
    for (let i = 1; i <= steps; i += 1) {
      rig.update(100, rotateState(i / steps, true));
      rig.camera.updateMatrixWorld();
      const pos = rig.camera.position.clone();
      expect(pos.distanceTo(prev)).toBeLessThan(1.2);
      expect(rig.yawDeg).toBeGreaterThanOrEqual(prevYaw - 1e-6);
      const charScreenX = screenX(rig, CONFIG.player.standHeight / 2, 100);
      expect(charScreenX).not.toBeNull();
      expect(charScreenX!).toBeLessThanOrEqual(prevScreenX + 1e-6);
      prev = pos;
      prevYaw = rig.yawDeg;
      prevScreenX = charScreenX!;
    }

    rig.update(100, rotateState(1, true));
    const end = rig.camera.position.clone();
    expect(end.distanceTo(start)).toBeGreaterThan(10);
    expect(rig.camera.projectionMatrix.elements[11] ?? 0).toBeCloseTo(0, 9);
    expect(rig.camera.projectionMatrix.elements[15] ?? 0).toBeCloseTo(1, 9);
    expect(rig.camera.projectionMatrix.elements[11] ?? 0).not.toBeCloseTo(
      startMatrix.elements[11] ?? 0,
      2,
    );
    expect(rig.camera.position.z).toBeCloseTo(100 + edge, 6);
  });

  it('3D→2D 登场（16:9）：缓拍锚点推进，起点 6%±1%、终点 29–33%、横向单调、脚底与屏高稳定', () => {
    const rig = new CameraRig(ASPECT);
    const charZ = 100;
    const midY = CONFIG.player.standHeight / 2;
    // 与 App 一致：镜头锚点 = 角色 z − 相对位移 × 线性登场时间
    const relative = edgeLookAhead(ASPECT) - SIDE.lookAhead;

    rig.update(charZ, entranceState(true));
    const startScreenX = screenX(rig, midY, charZ);
    expect(startScreenX).not.toBeNull();
    expect(Math.abs(startScreenX! - ENTRANCE_SCREEN_X)).toBeLessThan(0.01);

    const samples: Array<{ x: number; feet: number; height: number }> = [];
    const steps = 60;
    for (let i = 0; i <= steps; i += 1) {
      rig.update(charZ - relative * (i / steps), entranceState(true));
      rig.camera.updateMatrixWorld();
      const x = screenX(rig, midY, charZ);
      expect(x).not.toBeNull();
      expect(x!).toBeGreaterThan(0);
      expect(x!).toBeLessThan(1);
      const feet = screenFromBottom(rig, 0, charZ);
      const head = screenFromBottom(rig, CONFIG.player.standHeight, charZ);
      samples.push({ x: x!, feet, height: head - feet });
    }

    for (let i = 1; i < samples.length; i += 1) {
      const prev = samples[i - 1]!;
      const cur = samples[i]!;
      // 角色横向单调向右，不会中途反向
      expect(cur.x).toBeGreaterThanOrEqual(prev.x - 1e-6);
      expect(Math.abs(cur.x - prev.x)).toBeLessThan(0.02);
      // 正交投影固定，脚底与屏高不应该上下跳
      expect(Math.abs(cur.feet - prev.feet)).toBeLessThan(1e-6);
      expect(Math.abs(cur.height - prev.height)).toBeLessThan(1e-6);
      expect(cur.feet).toBeGreaterThan(0.18);
      expect(cur.feet).toBeLessThan(0.24);
      expect(cur.height).toBeGreaterThan(0.14);
      expect(cur.height).toBeLessThan(0.19);
    }

    const endScreenX = samples[samples.length - 1]!.x;
    expect(endScreenX).toBeGreaterThan(0.29);
    expect(endScreenX).toBeLessThan(0.33);
  });

  it('3D→2D 登场（4:3）：起点同样 6%±1%，横向单调且不飞出画面', () => {
    const aspect = 4 / 3;
    const rig = new CameraRig(aspect);
    const charZ = 100;
    const midY = CONFIG.player.standHeight / 2;
    const relative = edgeLookAhead(aspect) - SIDE.lookAhead;
    const steps = 60;
    let prevX = 0;

    for (let i = 0; i <= steps; i += 1) {
      rig.update(charZ - relative * (i / steps), entranceState(true));
      rig.camera.updateMatrixWorld();
      const x = screenX(rig, midY, charZ);
      expect(x).not.toBeNull();
      expect(x!).toBeGreaterThan(0);
      expect(x!).toBeLessThan(1);
      if (i === 0) {
        expect(Math.abs(x! - ENTRANCE_SCREEN_X)).toBeLessThan(0.01);
      }
      if (i > 0) expect(x!).toBeGreaterThanOrEqual(prevX - 1e-6);
      prevX = x!;

      const feet = screenFromBottom(rig, 0, charZ);
      expect(feet).toBeGreaterThan(0.18);
      expect(feet).toBeLessThan(0.24);
    }
  });

  it('2D→3D 登场：切点角色在镜头前方但纵向出画，终点横向 47–53%，相机只后退不甩左', () => {
    const rig = new CameraRig(ASPECT);
    const charZ = 100;
    const midY = CONFIG.player.standHeight / 2;
    // 与 App 一致：镜头锚点从角色身后 entranceBehind3d 退到追尾 distanceBehind
    const relative = CHASE.distanceBehind - CONFIG.camera.entranceBehind3d;

    rig.update(charZ, entranceState(false));
    rig.camera.updateMatrixWorld();
    expect(rig.camera.position.x).toBeCloseTo(0, 9);
    expect(rig.camera.position.y).toBeCloseTo(CHASE.height, 9);
    expect(rig.camera.position.z).toBeCloseTo(charZ - CONFIG.camera.entranceBehind3d, 9);

    const forward = new THREE.Vector3();
    rig.camera.getWorldDirection(forward);
    const toChar = new THREE.Vector3(0, midY, charZ).sub(rig.camera.position);
    // 角色在镜头前方，但位于画面下方（纵向出画），screenXOf 返回 null
    expect(toChar.dot(forward)).toBeGreaterThan(0);
    expect(screenX(rig, midY, charZ)).toBeNull();

    const steps = 60;
    let prevPos = rig.camera.position.clone();
    let prevZ = rig.camera.position.z;
    for (let i = 1; i <= steps; i += 1) {
      rig.update(charZ - relative * (i / steps), entranceState(false));
      rig.camera.updateMatrixWorld();
      const pos = rig.camera.position.clone();
      // 相机只从角色身后退到追尾位，横向始终为 0（不会先甩到左边缘）
      expect(pos.x).toBeCloseTo(0, 9);
      expect(pos.z).toBeLessThan(prevZ - 1e-6);
      expect(pos.distanceTo(prevPos)).toBeLessThan(0.5);

      const x = screenX(rig, midY, charZ);
      if (x !== null) {
        expect(x).toBeGreaterThan(0.45);
        expect(x).toBeLessThan(0.55);
      }

      prevPos = pos;
      prevZ = pos.z;
    }

    rig.update(charZ - relative, entranceState(false));
    const endScreenX = screenX(rig, midY, charZ);
    expect(endScreenX).not.toBeNull();
    expect(endScreenX!).toBeGreaterThan(0.47);
    expect(endScreenX!).toBeLessThan(0.53);
  });

  it('切点连续：rotateProgress=1 与 entrance 起点的相机位置 / 朝向 / 投影一致', () => {
    for (const target2d of [true, false]) {
      const rig = new CameraRig(ASPECT);
      rig.update(100, rotateState(1, target2d));
      const position = rig.camera.position.clone();
      const quaternion = rig.camera.quaternion.clone();
      const projection = rig.camera.projectionMatrix.clone();
      const yaw = rig.yawDeg;
      const pitch = rig.pitchDeg;

      rig.update(100, entranceState(target2d));
      expect(rig.camera.position.distanceTo(position)).toBeLessThan(1e-9);
      expect(rig.camera.quaternion.angleTo(quaternion)).toBeLessThan(1e-6);
      expect(rig.yawDeg).toBeCloseTo(yaw, 9);
      expect(rig.pitchDeg).toBeCloseTo(pitch, 9);
      for (let i = 0; i < 16; i += 1) {
        expect(rig.camera.projectionMatrix.elements[i] ?? 0).toBeCloseTo(
          projection.elements[i] ?? 0,
          9,
        );
      }
      expect(rig.projectionBlend).toBe(target2d ? 1 : 0);
    }
  });

  it('切片裁剪：3D 关闭裁剪，2D 只保留中心线两侧 2m', () => {
    const rig = new CameraRig(ASPECT);
    rig.update(100, stable3d());
    expect(rig.clippingPlanes[0]?.normal.x).toBeCloseTo(1, 12);
    expect(rig.clippingPlanes[1]?.normal.x).toBeCloseTo(-1, 12);
    expect(rig.clippingPlanes[0]?.constant).toBeGreaterThan(1e5);
    expect(rig.clippingPlanes[1]?.constant).toBeGreaterThan(1e5);

    rig.update(100, stable2d());
    expect(rig.clippingPlanes[0]?.constant).toBeCloseTo(CONFIG.world.sliceHalfWidth, 12);
    expect(rig.clippingPlanes[1]?.constant).toBeCloseTo(CONFIG.world.sliceHalfWidth, 12);
  });

  it('中心线：3D 相机站在中心线上并沿切线看向前方', () => {
    const rig = new CameraRig(ASPECT);
    const slope = 0.1;
    const center = (z: number): number => 3 + slope * z;
    rig.update(100, stable3d(), center);

    expect(rig.camera.position.x).toBeCloseTo(center(100 - CHASE.distanceBehind), 9);
    const span = CHASE.distanceBehind + CHASE.lookAhead;
    expect(rig.yawDeg).toBeCloseTo(Math.atan2(slope * span, span) / DEG2RAD, 6);
    // 3D 下不裁剪
    expect(rig.clippingPlanes[0]?.constant).toBeGreaterThan(1e5);
  });

  it('中心线：2D 相机在中心线外侧 side.distance，裁剪平面跟随中心线', () => {
    const rig = new CameraRig(ASPECT);
    const center = (): number => 5;
    rig.update(100, stable2d(), center);

    expect(rig.camera.position.x).toBeCloseTo(5 - SIDE.distance, 9);
    expect(rig.camera.position.z).toBeCloseTo(100 + SIDE.lookAhead, 9);
    expect(rig.clippingPlanes[0]?.constant).toBeCloseTo(5 + CONFIG.world.sliceHalfWidth, 9);
    expect(rig.clippingPlanes[1]?.constant).toBeCloseTo(
      CONFIG.world.sliceHalfWidth - 5,
      9,
    );
  });

  it('setAspect 同时更新透视 / 正交矩阵，FOV 与正交半高不变', () => {
    const rig = new CameraRig(ASPECT);
    rig.setAspect(4 / 3);

    expect(rig.fov).toBeCloseTo(CHASE.fov, 12);
    expect(rig.orthoSize).toBeCloseTo(SIDE.orthoSize, 12);
    expect(rig.camera.aspect).toBeCloseTo(4 / 3, 12);
  });

  it('reset 回到 3D 追尾姿态并关闭裁剪', () => {
    const rig = new CameraRig(ASPECT);
    rig.update(100, stable2d());
    rig.reset();

    expect(rig.projectionBlend).toBe(0);
    expect(rig.camera.position.z).toBeCloseTo(-CHASE.distanceBehind, 9);
    expect(rig.clippingPlanes[0]?.constant).toBeGreaterThan(1e5);
  });
});

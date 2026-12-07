import * as THREE from 'three';
import { CONFIG } from '../app/config';
import { clamp01, damp, lerp } from '../core/math';

/**
 * 3D 相机跟随：位于角色后上方，看向前方。
 * - z 严格跟随角色（保持构图与速度感），x 用指数平滑跟随 `player.x * xFollow`；
 * - 看向平滑后的相机 x：变道时相机只做横向平移、不偏航，避免二次摆动；
 * - FOV 随速度从 60° 拉宽到 64°（速度感，P2 最小版）；
 * - 不提供鼠标自由视角；
 * - P4 在此基础上加入 2D 正交相机与 0.25s 过渡。
 */
export class CameraRig {
  public readonly camera: THREE.PerspectiveCamera;
  private readonly lookTarget = new THREE.Vector3();
  private cameraX = 0;

  constructor(aspect: number) {
    const { fov3d, follow3d } = CONFIG.camera;
    this.camera = new THREE.PerspectiveCamera(fov3d, aspect, 0.1, 300);
    this.camera.position.set(0, follow3d.offsetY, follow3d.offsetZ);
    this.lookTarget.set(0, follow3d.lookAheadY, follow3d.lookAheadZ);
    this.camera.lookAt(this.lookTarget);
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /** 重开本轮：把 x 平滑状态与相机重置到起点，避免从结算位置平移回起点 */
  reset(): void {
    const { follow3d, fov3d } = CONFIG.camera;
    this.cameraX = 0;
    this.camera.position.set(0, follow3d.offsetY, follow3d.offsetZ);
    this.lookTarget.set(0, follow3d.lookAheadY, follow3d.lookAheadZ);
    this.camera.lookAt(this.lookTarget);
    this.camera.fov = fov3d;
    this.camera.updateProjectionMatrix();
  }

  get fov(): number {
    return this.camera.fov;
  }

  /**
   * playerX 为渲染插值后的角色 x；cameraZ 为相机所在的世界 z（正常 = playerZ，失败慢镜头时 = playerZ + lead）；
   * speedRatio ∈ [0,1]；dt 为渲染帧间隔。
   */
  update(playerX: number, cameraZ: number, speedRatio: number, dt: number): void {
    const { follow3d: follow, fov3d, fov3dMax } = CONFIG.camera;
    const targetX = playerX * follow.xFollow;
    const safeDt = Math.min(Math.max(dt, 0), CONFIG.loop.maxFrameDelta);

    this.cameraX = damp(this.cameraX, targetX, follow.xSmoothLambda, safeDt);
    this.camera.position.set(this.cameraX, follow.offsetY, cameraZ + follow.offsetZ);

    // 速度感：FOV 从基础值线性拉宽到满速值（速度曲线本身已经连续）
    const targetFov = lerp(fov3d, fov3dMax, clamp01(speedRatio));
    if (Math.abs(this.camera.fov - targetFov) > 0.001) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }

    // 看向相机自身所在的正前方（x 用平滑后的相机位置）：
    // 变道时相机只做横向平移，不会「先转向新车道、再回正」造成二次摆动。
    // 稳定后 cameraX = player.x * xFollow，与规范看向 player.x * xFollow 等价。
    this.lookTarget.set(this.cameraX, follow.lookAheadY, cameraZ + follow.lookAheadZ);
    this.camera.lookAt(this.lookTarget);
  }
}

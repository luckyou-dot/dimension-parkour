import * as THREE from 'three';
import { CONFIG } from '../app/config';
import { clamp01, lerp } from '../core/math';
import type { DimensionPhase } from '../gameplay/DimensionManager';

const NEAR = 0.1;
const FAR = 400;
const DEG2RAD = Math.PI / 180;
const FORWARD_DEPTH_EPSILON = 0.01;
/** 3D 下关闭切片裁剪的常量：弯道会把前方内容带出固定切片，平面裁剪不再等价于「不裁剪」 */
const CLIP_DISABLED = 1e6;
/** 默认中心线：恒为 x = 0（P3 / P4 的直线轨道） */
const STRAIGHT_CENTERLINE = (): number => 0;

export interface DimensionCameraState {
  /** 当前换维阶段：stable / rotate（转镜）/ entrance（登场） */
  readonly phase: DimensionPhase;
  /** 转镜进度 0..1（已平滑）；转镜结束后为 1 */
  readonly rotateProgress: number;
  /** 目标是否为 2D（切到 2D 为 true，切回 3D 为 false） */
  readonly target2d: boolean;
  /** 切片裁剪半宽（世界 x，m）：4.5 = 不裁剪（赛道装饰最大 |x| 4.06），2 = 只保留中央切片 */
  readonly clipHalfWidth: number;
}

const CAMERA_3D: DimensionCameraState = {
  phase: 'stable',
  rotateProgress: 1,
  target2d: false,
  clipHalfWidth: CONFIG.camera.blendStages.clipOpenHalfWidth,
};

/**
 * 维度相机（方案 A：追尾 3D ↔ 正交侧视 2D），换维分两段：
 *
 * - **rotate（转镜）**：相机沿以角色为圆心的极坐标圆弧，从源姿态转到目标姿态；
 *   投影矩阵随 `target2d ? rotateProgress : 1 - rotateProgress` 从源投影过渡到目标投影，
 *   转镜结束时精确到达 0 / 1。3D→2D 的终点是侧视（前视距离用 edgeLookAhead，角色落在
 *   画面左侧约 6%）；2D→3D 的终点是角色身后 entranceBehind3d 处（角色在镜头前方、纵向出画）。
 * - **entrance（登场）**：投影已固定为目标模式，构图保持切点姿态不变；`cameraZ` 由 App
 *   传入「缓拍锚点」（镜头 / 跑道中段 30%、两端平滑回速），角色按脚本速度跑，从而从切点构图
 *   滑入稳定构图：3D→2D 角色 6% → 约 31%；2D→3D 角色从画面下缘追上并居中。
 * - **stable（稳定）**：3D 用追尾构图、2D 用侧视构图，投影精确。
 *
 * 转镜的视线方向仍用 `yaw = 90° × blend`、`pitch = chasePitch × (1 − blend)²` 连续插值，
 * 其中 blend 为 `target2d ? rotateProgress : 1 - rotateProgress`。投影仅在转镜中间值按
 * 角色深度重新归一化 x / y 缩放，避免参考深度的缩放先缩小再突然放大。
 *
 * 相机不追角色横移、不做第三人称自由环绕；失败时由 App 把 cameraZ 前移。
 */
export class CameraRig {
  public readonly camera: THREE.PerspectiveCamera;
  /** 2D 切片裁剪平面：由 ChunkView / 障碍材质以 localClipping 方式引用 */
  public readonly clippingPlanes: THREE.Plane[];

  /** 追尾姿态的视线俯角（弧度，向下为正） */
  private readonly chasePitch: number;
  /** 注视点沿视线方向的距离：取追尾距离 + 前视距离 */
  private readonly lookDistance: number;
  /** 3D 追尾姿态下角色中点沿视线的深度：投影归一化时作为透视缩放的参考 */
  private readonly chaseCharDepth: number;
  private readonly position = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private readonly camSpace = new THREE.Vector3();
  private readonly projected = new THREE.Vector3();
  private readonly perspProjection = new THREE.Matrix4();
  private readonly orthoProjection = new THREE.Matrix4();
  private readonly blendedProjection = new THREE.Matrix4();
  private readonly clipKeepMaxX: THREE.Plane;
  private readonly clipKeepMinX: THREE.Plane;

  private aspectValue: number;
  private blendValue = 0;
  private yawDegValue = 0;
  private pitchDegValue = 0;

  constructor(aspect: number) {
    const chase = CONFIG.camera.chase;
    this.aspectValue = aspect;
    this.camera = new THREE.PerspectiveCamera(chase.fov, aspect, NEAR, FAR);
    this.camera.up.set(0, 1, 0);

    this.chasePitch = Math.atan2(
      chase.height - chase.lookHeight,
      chase.distanceBehind + chase.lookAhead,
    );
    this.lookDistance = chase.distanceBehind + chase.lookAhead;
    // 3D 端：角色中点 (0, 1.8/2, cameraZ) 相对相机的视线深度（相机俯视角色，故略有缩短）
    this.chaseCharDepth =
      (CONFIG.player.standHeight / 2 - chase.height) * -Math.sin(this.chasePitch) +
      chase.distanceBehind * Math.cos(this.chasePitch);

    // 裁剪语义（three.js）：保留 normal·p + constant >= 0 的一侧（distanceToPoint >= 0）
    // clipKeepMaxX 保留 x <= centerX + limit，clipKeepMinX 保留 x >= centerX - limit
    this.clipKeepMaxX = new THREE.Plane(
      new THREE.Vector3(-1, 0, 0),
      CONFIG.camera.blendStages.clipOpenHalfWidth,
    );
    this.clipKeepMinX = new THREE.Plane(
      new THREE.Vector3(1, 0, 0),
      CONFIG.camera.blendStages.clipOpenHalfWidth,
    );
    this.clippingPlanes = [this.clipKeepMaxX, this.clipKeepMinX];

    this.rebuildProjections();
    this.reset();
  }

  /** 只改宽高比；FOV / 正交半高 / distance 不变 */
  setAspect(aspect: number): void {
    this.aspectValue = aspect;
    this.camera.aspect = aspect;
    this.rebuildProjections();
  }

  /** 重开本轮：回到 3D 追尾姿态，恢复完整裁剪半宽 */
  reset(): void {
    this.blendValue = 0;
    this.update(0);
  }

  /** 当前 3D 竖直 FOV（度）；测试与表现查询用 */
  get fov(): number {
    return this.camera.fov;
  }

  /** 当前 2D 正交半高；测试与表现查询用 */
  get orthoSize(): number {
    return CONFIG.camera.side.orthoSize;
  }

  /** 0 = 纯透视，1 = 纯正交；测试与表现查询用 */
  get projectionBlend(): number {
    return this.blendValue;
  }

  get yawDeg(): number {
    return this.yawDegValue;
  }

  get pitchDeg(): number {
    return this.pitchDegValue;
  }

  /**
   * 3D→2D 登场起点的 2D 前视距离：
   * edgeLookAhead = orthoSize × aspect × (1 − 2 × entranceScreenX2d)，
   * 使角色屏幕横向落在左侧约 entranceScreenX2d。
   */
  private get edgeLookAhead(): number {
    return (
      CONFIG.camera.side.orthoSize *
      this.aspectValue *
      (1 - 2 * CONFIG.camera.entranceScreenX2d)
    );
  }

  /** 3D→2D 切点构图的 2D 前视距离；App 用它与 side.lookAhead 的差计算登场相对位移 */
  get entranceEdgeLookAhead(): number {
    return this.edgeLookAhead;
  }

  /**
   * cameraZ = 缓拍锚点（登场阶段）或玩家 z（转镜 / 稳定 / 失败慢镜头）。
   * 相机姿态由阶段驱动：rotate 用极坐标圆弧转到目标姿态，entrance 保持切点构图，
   * stable 直接使用目标模式的精确构图。
   *
   * `centerline(z)` 给出中心线在世界 x 上的位置：3D 追尾时相机站在中心线上并沿切线看向前方；
   * 2D 侧视时相机在中心线外 side.distance 处、视线垂直于前进轴；转镜的圆弧横向分量叠加在中心线上，
   * 所以各阶段在边界处位置连续。
   */
  update(
    cameraZ: number,
    dimension: DimensionCameraState = CAMERA_3D,
    centerline: (z: number) => number = STRAIGHT_CENTERLINE,
  ): void {
    const chase = CONFIG.camera.chase;
    const side = CONFIG.camera.side;
    const phase = dimension.phase;
    const rotateProgress = clamp01(dimension.rotateProgress);
    const target2d = dimension.target2d;

    // 3D 追尾姿态的视线偏航：相机在中心线上，注视点取前方 lookAhead 处的中心线
    const yaw3d = Math.atan2(
      centerline(cameraZ + chase.lookAhead) - centerline(cameraZ - chase.distanceBehind),
      chase.distanceBehind + chase.lookAhead,
    );

    let x: number;
    let y: number;
    let z: number;
    let yaw: number;
    let pitch: number;
    let blend: number;

    if (phase === 'rotate') {
      blend = target2d ? rotateProgress : 1 - rotateProgress;
      let fromRadius: number;
      let fromAngle: number;
      let fromHeight: number;
      let toRadius: number;
      let toAngle: number;
      let toHeight: number;

      if (target2d) {
        // 3D 追尾 → 2D 侧视（前视距离用 edgeLookAhead，角色落在画面左边缘）
        const edgeLookAhead = this.edgeLookAhead;
        fromRadius = chase.distanceBehind;
        fromAngle = 0;
        fromHeight = chase.height;
        toRadius = Math.hypot(side.distance, edgeLookAhead);
        toAngle = Math.atan2(side.distance, -edgeLookAhead);
        toHeight = side.height;
      } else {
        // 2D 侧视 → 角色身后 entranceBehind3d（角色在镜头前方、纵向出画下方）
        fromRadius = Math.hypot(side.distance, side.lookAhead);
        fromAngle = Math.atan2(side.distance, -side.lookAhead);
        fromHeight = side.height;
        toRadius = CONFIG.camera.entranceBehind3d;
        toAngle = 0;
        toHeight = chase.height;
      }

      const radius = lerp(fromRadius, toRadius, rotateProgress);
      const angle = lerp(fromAngle, toAngle, rotateProgress);
      const height = lerp(fromHeight, toHeight, rotateProgress);
      z = cameraZ - radius * Math.cos(angle);
      // 圆弧的横向分量叠加在中心线上：3D 端（angle = 0）正好落在中心线，2D 端在侧视距离处
      x = centerline(z) - radius * Math.sin(angle);
      y = height;
      yaw = lerp(yaw3d, Math.PI / 2, blend);
      pitch = this.chasePitch * (1 - blend) * (1 - blend);
    } else if (phase === 'entrance') {
      blend = target2d ? 1 : 0;
      if (target2d) {
        // 2D 登场：投影固定正交，构图保持切点侧视（cameraZ 由 App 的缓拍锚点推进）
        z = cameraZ + this.edgeLookAhead;
        x = centerline(z) - side.distance;
        y = side.height;
        yaw = Math.PI / 2;
        pitch = 0;
      } else {
        // 3D 登场：构图保持切点（角色身后 entranceBehind3d），cameraZ 由缓拍锚点推进；
        // 角色与镜头拉开距离后从画面下缘升起并居中。
        z = cameraZ - CONFIG.camera.entranceBehind3d;
        x = centerline(z);
        y = chase.height;
        yaw = yaw3d;
        pitch = this.chasePitch;
      }
    } else {
      blend = target2d ? 1 : 0;
      if (target2d) {
        z = cameraZ + side.lookAhead;
        x = centerline(z) - side.distance;
        y = side.height;
        yaw = Math.PI / 2;
        pitch = 0;
      } else {
        z = cameraZ - chase.distanceBehind;
        x = centerline(z);
        y = chase.height;
        yaw = yaw3d;
        pitch = this.chasePitch;
      }
    }

    this.blendValue = blend;
    this.position.set(x, y, z);
    const cosPitch = Math.cos(pitch);
    this.forward.set(Math.sin(yaw) * cosPitch, -Math.sin(pitch), Math.cos(yaw) * cosPitch);

    this.target.copy(this.position).addScaledVector(this.forward, this.lookDistance);
    this.camera.position.copy(this.position);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.target);

    this.applyProjection(blend, cameraZ, centerline(cameraZ));

    this.yawDegValue = yaw / DEG2RAD;
    this.pitchDegValue = pitch / DEG2RAD;

    // 切片裁剪跟随玩家所在位置的中心线（2D 段可能是横移后的直线，中心线不一定在 x = 0）；
    // limit ≥ clipOpenHalfWidth 时关闭裁剪（3D）
    this.setClipLimit(dimension.clipHalfWidth, centerline(cameraZ));
  }

  /**
   * 用当前相机投影返回角色屏幕横向比例（0..1）。
   * 角色在相机后方（相机空间深度 <= 0.01）、投影非有限或纵向出画（|y| > 1）时返回 null。
   * 2D→3D 切点角色在镜头前方但位于画面下方，也会因纵向出画返回 null（不可见）。
   */
  screenXOf(worldX: number, worldY: number, worldZ: number): number | null {
    this.camera.updateMatrixWorld();
    this.camSpace.set(worldX, worldY, worldZ).applyMatrix4(this.camera.matrixWorldInverse);
    const depth = -this.camSpace.z;
    if (!Number.isFinite(depth) || depth <= FORWARD_DEPTH_EPSILON) return null;

    this.projected.set(worldX, worldY, worldZ).project(this.camera);
    if (!Number.isFinite(this.projected.x) || !Number.isFinite(this.projected.y)) return null;
    if (Math.abs(this.projected.y) > 1) return null;
    return (this.projected.x + 1) / 2;
  }

  private applyProjection(blend: number, cameraZ: number, pivotX = 0): void {
    if (blend <= 0) {
      this.camera.projectionMatrix.copy(this.perspProjection);
      this.camera.projectionMatrixInverse.copy(this.perspProjection).invert();
      return;
    }
    if (blend >= 1) {
      this.camera.projectionMatrix.copy(this.orthoProjection);
      this.camera.projectionMatrixInverse.copy(this.orthoProjection).invert();
      return;
    }

    // 转镜中间值：透视 ↔ 正交逐元素插值，再按角色所在深度重新归一化 x / y 缩放。
    // 逐元素混合会让「角色所在深度」的缩放先变小、到终点再快速放大（角色看起来从画面
    // 下方冒出再弹回）。这里以角色中点为参考深度重新归一化：
    // 参考深度处的缩放按 blend 线性变化，角色屏幕位置 / 大小因此全程平滑。
    const persp = this.perspProjection.elements;
    const ortho = this.orthoProjection.elements;
    const blended = this.blendedProjection.elements;
    for (let i = 0; i < 16; i += 1) {
      blended[i] = lerp(persp[i] ?? 0, ortho[i] ?? 0, blend);
    }
    const charDepth = Math.max(
      0.1,
      (pivotX - this.position.x) * this.forward.x +
        (CONFIG.player.standHeight / 2 - this.position.y) * this.forward.y +
        (cameraZ - this.position.z) * this.forward.z,
    );
    const wAtChar = (1 - blend) * charDepth + blend;
    // 透视参考取 3D 端角色深度（固定值）：若用逐帧变化的当前深度，角色会在转镜中先缩小再放大
    const scalePersp = (persp[5] ?? 0) / this.chaseCharDepth;
    const scaleY = lerp(scalePersp, ortho[5] ?? 0, blend) * wAtChar;
    blended[5] = scaleY;
    blended[0] = scaleY / this.aspectValue;

    this.camera.projectionMatrix.copy(this.blendedProjection);
    this.camera.projectionMatrixInverse.copy(this.blendedProjection).invert();
  }

  private rebuildProjections(): void {
    const chase = CONFIG.camera.chase;
    const side = CONFIG.camera.side;
    const top = NEAR * Math.tan((chase.fov * DEG2RAD) / 2);
    const right = top * this.aspectValue;
    this.perspProjection.makePerspective(-right, right, top, -top, NEAR, FAR);
    const halfWidth = side.orthoSize * this.aspectValue;
    this.orthoProjection.makeOrthographic(
      -halfWidth,
      halfWidth,
      side.orthoSize,
      -side.orthoSize,
      NEAR,
      FAR,
    );
  }

  /**
   * 切片裁剪半宽：limit ≥ clipOpenHalfWidth 时关闭裁剪（3D）；
   * 否则只保留中心线两侧 limit 以内（2D），即 x ∈ [centerX - limit, centerX + limit]，
   * 中心线取 2D 段的 x。关闭时两个常数都取 CLIP_DISABLED（等价于不裁剪）。
   */
  private setClipLimit(limit: number, centerX: number): void {
    if (limit >= CONFIG.camera.blendStages.clipOpenHalfWidth) {
      this.clipKeepMaxX.constant = CLIP_DISABLED;
      this.clipKeepMinX.constant = CLIP_DISABLED;
      return;
    }
    this.clipKeepMaxX.constant = centerX + limit;
    this.clipKeepMinX.constant = limit - centerX;
  }
}

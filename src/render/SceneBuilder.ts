import * as THREE from 'three';
import { CONFIG } from '../app/config';
import { BlobShadow } from './BlobShadow';

/** P1 占位配色（取自首个主题「霓虹折纸」）；P5 起由 ThemeManager 接管。 */
const PLACEHOLDER = {
  background: 0x0b1020,
  ground: 0x2a3350,
  player: 0x37f5d4,
} as const;

/**
 * P1 空场景：地面 + 占位角色 + 灯光 + 雾 + 3D 相机。
 * 后续阶段会替换为：无限地面与车道（P2）、CameraRig（P2/P4）、主题与 chunk 视图（P5）。
 */
export class GameScene {
  public readonly scene = new THREE.Scene();
  public readonly camera: THREE.PerspectiveCamera;
  /** 占位角色：尺寸与碰撞体一致的胶囊 */
  public readonly player: THREE.Mesh;
  public readonly shadow: BlobShadow;

  constructor() {
    const { world, player: playerConfig, camera: cameraConfig } = CONFIG;

    this.scene.background = new THREE.Color(PLACEHOLDER.background);
    this.scene.fog = new THREE.Fog(PLACEHOLDER.background, 30, 110);

    // 灯光：不开启实时阴影
    const hemisphere = new THREE.HemisphereLight(0xffffff, 0x1b2238, 1.1);
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(-6, 12, -4);
    this.scene.add(hemisphere, sun);

    // 临时地面：P2 换成随玩家推进的无限地面
    const groundGeometry = new THREE.PlaneGeometry(world.trackWidth, 160);
    groundGeometry.rotateX(-Math.PI / 2);
    const ground = new THREE.Mesh(
      groundGeometry,
      new THREE.MeshStandardMaterial({ color: PLACEHOLDER.ground, roughness: 0.9, metalness: 0 }),
    );
    ground.position.set(0, world.groundY, 60);
    this.scene.add(ground);

    // 占位角色：胶囊总高 = 站立高，直径 = 2 × 半径
    const capsuleHeight = playerConfig.standHeight - playerConfig.radius * 2;
    const capsuleGeometry = new THREE.CapsuleGeometry(playerConfig.radius, capsuleHeight, 8, 16);
    const capsuleMaterial = new THREE.MeshStandardMaterial({
      color: PLACEHOLDER.player,
      roughness: 0.4,
      metalness: 0.1,
    });
    this.player = new THREE.Mesh(capsuleGeometry, capsuleMaterial);
    this.player.position.set(0, playerConfig.standHeight / 2, 0);
    this.scene.add(this.player);

    this.shadow = new BlobShadow(playerConfig.radius * 1.4);
    this.shadow.setPosition(0, 0);
    this.scene.add(this.shadow.mesh);

    // 3D 相机：位置与朝向取自 config；P2 由 CameraRig 接管
    const follow = cameraConfig.follow3d;
    this.camera = new THREE.PerspectiveCamera(cameraConfig.fov3d, 1, 0.1, 300);
    this.camera.position.set(0, follow.offsetY, follow.offsetZ);
    this.camera.lookAt(0, follow.lookAheadY, follow.lookAheadZ);
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }
}

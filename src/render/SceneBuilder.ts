import * as THREE from 'three';

/** P1 占位背景色（取自首个主题「霓虹折纸」）；P5 起由 ThemeManager 接管。 */
const BACKGROUND_COLOR = 0x070b16;
const FOG_NEAR = 30;
const FOG_FAR = 110;

/**
 * 场景骨架：背景、雾、灯光。
 * P2 起赛道与角色分别由 TrackView / PlayerView 装配；
 * 相机由 CameraRig 持有；P5 由 ThemeManager 接管配色与雾。
 */
export class GameScene {
  public readonly scene = new THREE.Scene();
  /** 环境光与主光：ThemeManager 按主题调色板改色 / 改强度 */
  public readonly hemisphere: THREE.HemisphereLight;
  public readonly sun: THREE.DirectionalLight;

  constructor() {
    this.scene.background = new THREE.Color(BACKGROUND_COLOR);
    this.scene.fog = new THREE.Fog(BACKGROUND_COLOR, FOG_NEAR, FOG_FAR);

    // 不开启实时阴影：角色使用 blob 阴影
    this.hemisphere = new THREE.HemisphereLight(0xffffff, 0x1b2238, 1.1);
    this.sun = new THREE.DirectionalLight(0xffffff, 1.4);
    this.sun.position.set(-6, 12, -4);
    this.scene.add(this.hemisphere, this.sun);
  }
}

import * as THREE from 'three';

/** P1 占位背景色（P5 起由 ThemeManager 接管：纸雕白昼的天空渐变贴图） */
const BACKGROUND_COLOR = 0xf3ead8;
const FOG_NEAR = 45;
const FOG_FAR = 175;

/**
 * 场景骨架：背景、雾、灯光（P7 画质升级：太阳光启用实时柔和阴影 + 冷色补光，跟随玩家锚点移动）。
 */
export class GameScene {
  public readonly scene = new THREE.Scene();
  /** 环境光与主光：ThemeManager 按纸雕白昼调色板设置颜色 / 强度 */
  public readonly hemisphere: THREE.HemisphereLight;
  public readonly sun: THREE.DirectionalLight;
  /** 冷色补光（无阴影）：从太阳反侧压低阴影面的死黑，给纸雕增加冷暖对比 */
  public readonly fill: THREE.DirectionalLight;

  constructor() {
    this.scene.background = new THREE.Color(BACKGROUND_COLOR);
    this.scene.fog = new THREE.Fog(BACKGROUND_COLOR, FOG_NEAR, FOG_FAR);

    // 实时阴影：PCF 柔和阴影，方向光跟随玩家锚点（App.render 每帧更新位置与 target）
    this.hemisphere = new THREE.HemisphereLight(0xe2f0ff, 0xe0c9a0, 1.08);
    this.sun = new THREE.DirectionalLight(0xfff0cf, 2.7);
    this.sun.position.set(-6, 12, -4);
    this.sun.castShadow = true;
    // 2048 阴影贴图：覆盖玩家周围 52m 区域（每纹素约 2.5cm），纸雕边缘更锐利
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.left = -26;
    this.sun.shadow.camera.right = 26;
    this.sun.shadow.camera.top = 26;
    this.sun.shadow.camera.bottom = -26;
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 120;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.04;
    // P8：阴影相机开启 layer 1，只让角色阴影代理（低面数胶囊）进入阴影贴图，主相机仍只看 layer 0
    this.sun.shadow.camera.layers.enable(1);
    // 冷色补光：方向互补（太阳从右后上方，补光从左前上方），不投影
    this.fill = new THREE.DirectionalLight(0xb8d2ff, 0.52);
    this.fill.position.set(-14, 12, 16);
    this.scene.add(this.hemisphere, this.sun, this.sun.target, this.fill, this.fill.target);
  }
}

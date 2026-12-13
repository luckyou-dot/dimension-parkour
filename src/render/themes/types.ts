import type * as THREE from 'three';

export type ThemeId = 'neon' | 'paper' | 'ink';

/** 远景层的循环长度（m）：每层两份副本首尾相接，保证视野内始终有剪影 */
export const BACKDROP_LENGTH = 240;

/** 主题调色板：背景 / 雾 / 灯光 / 共享赛道材质，在主题边界 0.5s 内线性过渡 */
export interface ThemePalette {
  readonly background: number;
  /**
   * 2D 侧视天空色：正交侧视没有透视与雾，远景剪影会占满整屏；
   * 切到 2D 时背景向这个更亮的颜色过渡，让天际线与障碍都读得出来（3D 仍用 `background`）。
   */
  readonly sky2d: number;
  readonly fog: number;
  readonly fogNear: number;
  readonly fogFar: number;
  readonly hemiSky: number;
  readonly hemiGround: number;
  readonly hemiIntensity: number;
  readonly sunColor: number;
  readonly sunIntensity: number;
  readonly floorTop: number;
  readonly floorSide: number;
  readonly dash: number;
  readonly band: number;
  readonly rail: number;
  readonly post: number;
}

/** 一类路侧元素：合并后的程序化几何 + 主题自己的材质语言（原点在地表中心，y 向上） */
export interface RoadsideElement {
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.Material;
}

/** 一层远景剪影：沿 z 周期重复的几何（长度 = 远景循环长度）+ 预混背景的纯色 */
export interface BackdropLayer {
  readonly geometry: THREE.BufferGeometry;
  readonly color: number;
  readonly opacity: number;
  /** 到中心线的横向距离（两侧各放一份） */
  readonly offset: number;
  /** 视差系数：0 = 跟着相机走，1 = 固定在世界 */
  readonly parallax: number;
}

export interface ThemeDefinition {
  readonly id: ThemeId;
  /** 调试面板显示用的中文名 */
  readonly label: string;
  readonly palette: ThemePalette;
  readonly roadside: readonly RoadsideElement[];
  readonly backdrop: readonly BackdropLayer[];
  /** 贴地路面细节 overlay 的材质（纯代码生成的 DataTexture） */
  readonly surface: THREE.Material;
}

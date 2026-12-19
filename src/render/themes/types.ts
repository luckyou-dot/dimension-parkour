import type * as THREE from 'three';

/** 主题标识：2026-12-17 起只保留纸雕白昼 */
export type ThemeId = 'paper';

/** 远景层的循环长度（m）：每层两份副本首尾相接，保证视野内始终有剪影 */
export const BACKDROP_LENGTH = 240;

/** 主题调色板：背景 / 雾 / 灯光 / 共享赛道材质 */
export interface ThemePalette {
  readonly background: number;
  /** 2D 侧视天空色（纸雕白昼与 3D 背景同色） */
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
  /** 赛道两侧草地 / 路缘石（2026-12-19 场景建模升级） */
  readonly verge: number;
  readonly curb: number;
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
  /** 纵向抬升（m）：太阳 / 云层等悬空剪影用；缺省 0（贴地） */
  readonly elevation?: number;
}

export interface ThemeDefinition {
  readonly id: ThemeId;
  /** 调试面板显示用的中文名 */
  readonly label: string;
  readonly palette: ThemePalette;
  readonly roadside: readonly RoadsideElement[];
  /** 近景低矮元素（比路侧更靠近赛道，|offset| 约 6.2–8.8m；2D 下与路侧一起隐藏） */
  readonly foreground: readonly RoadsideElement[];
  readonly backdrop: readonly BackdropLayer[];
  /** 贴地路面细节 overlay 的材质（纯代码生成的 DataTexture） */
  readonly surface: THREE.Material;
  /** 天空渐变贴图（背景用；由代码生成，无外部资源） */
  readonly sky?: THREE.Texture;
}

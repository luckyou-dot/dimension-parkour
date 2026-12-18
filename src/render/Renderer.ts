import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { CONFIG } from '../app/config';

/** dev-only 画质档位覆盖（?fx=low|nobloom|nomsaa|high；发布构建恒为 high），用于无头冒烟与排查性能 */
type FxMode = 'high' | 'nobloom' | 'nomsaa' | 'low';

function parseFxMode(): FxMode {
  if (!import.meta.env.DEV) return 'high';
  const raw = new URLSearchParams(window.location.search).get('fx');
  if (raw === 'low' || raw === 'nobloom' || raw === 'nomsaa') return raw;
  return 'high';
}

export interface RenderStats {
  drawCalls: number;
  triangles: number;
}

/** 纸雕色调分级：暖调 / 冷影 + 光环 + 暗角 + 高速径向拉伸 + 纸纤维颗粒 + 受击红晕（在色调映射之前作用于线性空间） */
const PaperGradeShader = {
  name: 'PaperGradeShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uVignette: { value: 0.58 },
    uSaturation: { value: 1.08 },
    uWarm: { value: 0.035 },
    /** 0..1：高速时画面边缘沿径向轻微拉伸（中心保持清晰） */
    uSpeed: { value: 0 },
    /** 0..1：受击时四周红色晕影 */
    uDamage: { value: 0 },
    /** 屏幕纸纤维噪点强度 */
    uGrain: { value: 0.022 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uVignette;
    uniform float uSaturation;
    uniform float uWarm;
    uniform float uSpeed;
    uniform float uDamage;
    uniform float uGrain;
    varying vec2 vUv;
    void main() {
      vec2 dir = vUv - 0.5;
      float edge = smoothstep(0.16, 0.62, length(dir));
      vec3 col;
      if (uSpeed > 0.001) {
        // 径向拉伸：边缘采样更多（中心不动），速度感更强但不糊障碍
        vec3 acc = texture2D(tDiffuse, vUv).rgb;
        float w = 1.0;
        for (int i = 1; i <= 4; i++) {
          float f = float(i) * 0.008 * uSpeed * (0.3 + edge);
          acc += texture2D(tDiffuse, vUv - dir * f).rgb;
          w += 1.0;
        }
        col = acc / w;
      } else {
        col = texture2D(tDiffuse, vUv).rgb;
      }
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, uSaturation);
      // 亮部偏暖、暗部略偏冷：纸雕白昼的日光感
      col *= mix(vec3(1.0 - uWarm * 0.6, 1.0 - uWarm * 0.2, 1.0 + uWarm * 0.4), vec3(1.0 + uWarm, 1.0 + uWarm * 0.35, 1.0 - uWarm * 0.5), smoothstep(0.15, 0.85, luma));
      // 纸纤维颗粒（静态确定性噪点，叠加在亮部更明显）
      float grain = fract(sin(dot(floor(vUv * vec2(1280.0, 720.0)), vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
      col += grain * uGrain * (0.55 + 0.45 * clamp(luma, 0.0, 1.0));
      // 暗角
      float vig = 1.0 - dot(dir, dir) * uVignette;
      col *= clamp(vig, 0.0, 1.0);
      // 受击红晕：只染边缘
      col = mix(col, col * vec3(1.3, 0.5, 0.45) + vec3(0.10, 0.0, 0.0), uDamage * edge);
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

/**
 * WebGLRenderer 封装（P7 画质升级）：
 * - 抗锯齿：MSAA 4x（合成器 HalfFloat 渲染目标）+ 像素比上限 2；
 * - 实时柔和阴影：PCFSoftShadowMap（低分辨率 2048 贴图，太阳光跟随玩家锚点）；
 * - 色调映射：NeutralToneMapping（保色相的 PBR 中性映射，适合明亮的纸雕白昼）；
 * - 后期链：RenderPass → UnrealBloomPass（柔和泛光）→ 纸雕色调分级 / 暗角 → OutputPass（色调映射 + sRGB 输出）。
 * 合成失败或目标不支持时自动退回直接渲染，不抛错。
 */
export class Renderer {
  public readonly webgl: THREE.WebGLRenderer;
  /** 尺寸变化回调，供相机更新宽高比 */
  public onResize: ((width: number, height: number) => void) | null = null;

  private width = 1;
  private height = 1;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private readonly gradeUniforms = THREE.UniformsUtils.clone(PaperGradeShader.uniforms);
  private readonly fxMode = parseFxMode();

  constructor(private readonly container: HTMLElement) {
    this.webgl = new THREE.WebGLRenderer({
      antialias: CONFIG.renderer.antialias,
      powerPreference: 'high-performance',
    });
    // 实时柔和阴影（P7 画质升级：由 blob 阴影升级为 PCF 阴影贴图，blob 仍作脚底接触阴影）
    // 注：three r187 已移除 PCFSoftShadowMap（自动回退 PCFShadowMap 并告警），这里直接用 PCFShadowMap
    this.webgl.shadowMap.enabled = this.fxMode !== 'low';
    this.webgl.shadowMap.type = THREE.PCFShadowMap;
    // 色调映射：Neutral 保留纸雕高饱和色的色相；OutputPass 会读取这里的配置
    this.webgl.toneMapping = THREE.NeutralToneMapping;
    this.webgl.toneMappingExposure = 1.05;
    this.webgl.outputColorSpace = THREE.SRGBColorSpace;
    // 2D 切片裁剪改用材质级 localClipping：只裁赛道装饰 / 障碍
    this.webgl.localClippingEnabled = true;
    // 后期链有多个 pass：手动 reset，让 F1 的绘制调用 / 三角面统计累计整帧
    this.webgl.info.autoReset = false;

    this.container.appendChild(this.webgl.domElement);
    window.addEventListener('resize', this.handleResize);
    this.handleResize();
  }

  get aspect(): number {
    return this.width / this.height;
  }

  /** 初始化后期合成器（首次 render 时创建，确保场景与相机已就绪） */
  private ensureComposer(scene: THREE.Scene, camera: THREE.Camera): void {
    if (this.composer !== null || this.fxMode === 'low') return;
    try {
      const target = new THREE.WebGLRenderTarget(this.width, this.height, {
        type: THREE.HalfFloatType,
        samples: this.fxMode === 'nomsaa' ? 0 : 2,
      });
      const composer = new EffectComposer(this.webgl, target);
      composer.addPass(new RenderPass(scene, camera));
      if (this.fxMode !== 'nobloom') {
        const bloom = new UnrealBloomPass(
          new THREE.Vector2(this.width, this.height),
          0.3,
          0.68,
          0.74,
        );
        composer.addPass(bloom);
        this.bloomPass = bloom;
      }
      const grade = new ShaderPass({
        ...PaperGradeShader,
        uniforms: this.gradeUniforms,
      });
      composer.addPass(grade);
      composer.addPass(new OutputPass());
      composer.setSize(this.width, this.height);
      this.composer = composer;
    } catch {
      this.composer = null;
    }
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    this.webgl.info.reset();
    this.ensureComposer(scene, camera);
    if (this.composer !== null) {
      this.composer.render();
      return;
    }
    this.webgl.render(scene, camera);
  }

  getStats(): RenderStats {
    const { calls, triangles } = this.webgl.info.render;
    return { drawCalls: calls, triangles };
  }

  /** 每帧由 App 设置的分级动态参数：速度感 0..1 / 受击 0..1（会钳制，不影响玩法） */
  setGradeState(state: { speed: number; damage: number }): void {
    this.gradeUniforms.uSpeed = { value: Math.min(1, Math.max(0, state.speed)) };
    this.gradeUniforms.uDamage = { value: Math.min(1, Math.max(0, state.damage)) };
  }

  dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    this.composer?.dispose();
    this.webgl.dispose();
    this.webgl.domElement.remove();
  }

  private readonly handleResize = (): void => {
    this.width = Math.max(1, this.container.clientWidth || window.innerWidth);
    this.height = Math.max(1, this.container.clientHeight || window.innerHeight);
    // 每次 resize 重读像素比：跨屏拖动或系统缩放变化后画布仍保持清晰
    this.webgl.setPixelRatio(Math.min(window.devicePixelRatio || 1, CONFIG.renderer.maxPixelRatio));
    this.webgl.setSize(this.width, this.height);
    // 合成器尺寸按 CSS 像素设置（EffectComposer 内部会乘 pixelRatio），泛光分辨率同步
    this.composer?.setSize(this.width, this.height);
    this.bloomPass?.setSize(this.width, this.height);
    this.onResize?.(this.width, this.height);
  };
}

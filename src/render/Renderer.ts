import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { CONFIG } from '../app/config';
import {
  QUALITY_PRESETS,
  QualityGovernor,
  pickInitialTier,
  type QualityPreset,
} from './QualityGovernor';

/**
 * dev-only 画质覆盖（?fx=high|medium|low|nobloom|nomsaa；发布构建恒为 auto）：
 * - high / medium / low：锁定档位（不自动降档）；
 * - nobloom：high 但关闭泛光；nomsaa：high 但关闭 MSAA（排查用）。
 */
type FxMode = 'auto' | 'high' | 'medium' | 'low' | 'nobloom' | 'nomsaa';

function parseFxMode(): FxMode {
  if (!import.meta.env.DEV) return 'auto';
  const raw = new URLSearchParams(window.location.search).get('fx');
  if (raw === 'high' || raw === 'medium' || raw === 'low' || raw === 'nobloom' || raw === 'nomsaa') {
    return raw;
  }
  return 'auto';
}

/** 泛光强度（加在纸雕调色之前，线性 HDR 空间）：2026-12-19 画风升级稍提高，让阳光与暖色灯笼更有光感 */
const BLOOM_STRENGTH = 0.46;
/** 泛光亮度阈值与软膝：亮度高于阈值的部分才进入泛光缓冲 */
const BLOOM_THRESHOLD = 0.72;

/** 一帧渲染统计（场景主通道与含后期 / 阴影的总计；供 P8 性能验收 / dev 快照读取） */
export interface RenderStats {
  /** 本帧全部 draw call（含阴影 / 后期 pass） */
  readonly calls: number;
  /** 本帧全部三角面（含阴影 / 后期 pass） */
  readonly triangles: number;
  readonly lines: number;
  readonly points: number;
  /** 场景主通道（不含阴影 / 后期）的 draw call */
  readonly sceneCalls: number;
  /** 场景主通道（不含阴影 / 后期）的三角面 */
  readonly sceneTriangles: number;
}

const QUAD_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/** 亮部提取 + 4 点下采样（到 1/2 或 1/4 分辨率） */
const BRIGHT_FRAGMENT = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec2 uTexel;
  uniform float uThreshold;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tDiffuse, vUv + uTexel * vec2(-0.5, -0.5)).rgb;
    c += texture2D(tDiffuse, vUv + uTexel * vec2(0.5, -0.5)).rgb;
    c += texture2D(tDiffuse, vUv + uTexel * vec2(-0.5, 0.5)).rgb;
    c += texture2D(tDiffuse, vUv + uTexel * vec2(0.5, 0.5)).rgb;
    c *= 0.25;
    float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float w = smoothstep(uThreshold, uThreshold + 0.28, luma);
    gl_FragColor = vec4(c * w, 1.0);
  }
`;

/** 可分离高斯模糊（5 次采样近似 9 抽头，用线性采样合并相邻权重） */
const BLUR_FRAGMENT = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec2 uDirection;
  varying vec2 vUv;
  void main() {
    vec3 sum = texture2D(tDiffuse, vUv).rgb * 0.227027;
    sum += (texture2D(tDiffuse, vUv + uDirection * 1.3846153846).rgb
          + texture2D(tDiffuse, vUv - uDirection * 1.3846153846).rgb) * 0.3162162162;
    sum += (texture2D(tDiffuse, vUv + uDirection * 3.2307692308).rgb
          + texture2D(tDiffuse, vUv - uDirection * 3.2307692308).rgb) * 0.0702702703;
    gl_FragColor = vec4(sum, 1.0);
  }
`;

/**
 * 最终合成：泛光叠加 + 纸雕调色（饱和度 / 亮暖暗冷 / 纸颗粒 / 暗角 / 高速径向拉伸 / 受击红晕）
 * + Neutral 色调映射 + sRGB 输出（一次全屏 pass 完成，取代原来的 ShaderPass + OutputPass）。
 */
const COMPOSITE_FRAGMENT = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform sampler2D tBloom;
  uniform float uBloom;
  uniform float uSaturation;
  uniform float uWarm;
  uniform float uVignette;
  uniform float uGrain;
  uniform float uSpeed;
  uniform float uRadial;
  uniform float uDamage;
  uniform float uChromatic;
  uniform float uExposure;
  varying vec2 vUv;

  vec3 neutralToneMapping(vec3 color) {
    const float startCompression = 0.8 - 0.04;
    const float desaturation = 0.15;
    color *= uExposure;
    float x = min(color.r, min(color.g, color.b));
    float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
    color -= offset;
    float peak = max(color.r, max(color.g, color.b));
    if (peak < startCompression) return color;
    float d = 1.0 - startCompression;
    float newPeak = 1.0 - d * d / (peak + d - startCompression);
    color *= newPeak / peak;
    float g = 1.0 - 1.0 / (desaturation * (peak - newPeak) + 1.0);
    return mix(color, vec3(newPeak), g);
  }

  vec3 linearToSrgb(vec3 c) {
    return mix(
      pow(c, vec3(0.41666)) * 1.055 - vec3(0.055),
      c * 12.92,
      vec3(lessThanEqual(c, vec3(0.0031308)))
    );
  }

  void main() {
    vec2 dir = vUv - 0.5;
    float edge = smoothstep(0.16, 0.62, length(dir));
    float speedAmt = uSpeed * uRadial;
    vec3 col;
    if (speedAmt > 0.001) {
      // 径向拉伸：边缘采样更多（中心不动），速度感更强但不糊障碍
      vec3 acc = texture2D(tDiffuse, vUv).rgb;
      float w = 1.0;
      for (int i = 1; i <= 3; i++) {
        float f = float(i) * 0.008 * speedAmt * (0.3 + edge);
        acc += texture2D(tDiffuse, vUv - dir * f).rgb;
        w += 1.0;
      }
      col = acc / w;
    } else {
      col = texture2D(tDiffuse, vUv).rgb;
    }
    if (uBloom > 0.0) col += texture2D(tBloom, vUv).rgb * uBloom;
    // 色差脉冲（受击 / 护盾破碎瞬间的边缘红蓝分离；「减少动态效果」下恒为 0）
    if (uChromatic > 0.001) {
      vec2 ca = dir * (0.006 * uChromatic * (0.35 + edge));
      vec3 redSample = texture2D(tDiffuse, vUv + ca).rgb;
      vec3 blueSample = texture2D(tDiffuse, vUv - ca).rgb;
      col.r = mix(col.r, redSample.r, 0.85);
      col.b = mix(col.b, blueSample.b, 0.85);
    }
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(luma), col, uSaturation);
    // 亮部偏暖、暗部略偏冷：纸雕白昼的日光感
    vec3 cool = vec3(1.0 - uWarm * 0.6, 1.0 - uWarm * 0.2, 1.0 + uWarm * 0.4);
    vec3 warm = vec3(1.0 + uWarm, 1.0 + uWarm * 0.35, 1.0 - uWarm * 0.5);
    col *= mix(cool, warm, smoothstep(0.15, 0.85, luma));
    // 纸纤维颗粒（静态确定性噪点，叠加在亮部更明显）
    float grain = fract(sin(dot(floor(vUv * vec2(1280.0, 720.0)), vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    col += grain * uGrain * (0.55 + 0.45 * clamp(luma, 0.0, 1.0));
    // 暗角
    float vig = 1.0 - dot(dir, dir) * uVignette;
    col *= clamp(vig, 0.0, 1.0);
    // 受击红晕：只染边缘
    col = mix(col, col * vec3(1.3, 0.5, 0.45) + vec3(0.10, 0.0, 0.0), uDamage * edge);
    col = neutralToneMapping(col);
    gl_FragColor = vec4(linearToSrgb(clamp(col, 0.0, 1.0)), 1.0);
  }
`;

/**
 * WebGLRenderer 封装（2026-12-18 自适应画质）：
 * - 画质档位（QualityGovernor）：high = MSAA2 + 1/2 分辨率泛光 + 2048² 每帧阴影 + 像素比 ≤ 2；
 *   medium = 无 MSAA + 1/4 分辨率泛光 + 1024² 隔帧阴影 + 像素比 ≤ 1.25；
 *   low = 直接渲染到屏幕（无后期 / 无阴影）+ 像素比 ≤ 1；
 * - 后期链手写：场景 → 离屏 HalfFloat 目标（可选 MSAA）→ 亮部提取 → 可分离高斯模糊（H/V）
 *   → 最终合成（泛光 + 纸雕调色 + Neutral 色调映射 + sRGB）一次完成，比 UnrealBloomPass 的 5 级 mip 链轻得多；
 * - 档位只降不升、由实测帧时间驱动；切换档位只重建离屏目标与画布像素比，不触发材质重编译；
 * - 合成失败或目标不支持时自动退回直接渲染，不抛错。
 */
export class Renderer {
  public readonly webgl: THREE.WebGLRenderer;
  /** 尺寸变化回调，供相机更新宽高比 */
  public onResize: ((width: number, height: number) => void) | null = null;
  /** 画质档位变化回调（App 据此调整阴影贴图尺寸 / 更新节奏） */
  public onQualityChange: ((preset: QualityPreset) => void) | null = null;

  /** 当前 GPU 渲染器字符串（初始画质档位判定用；可能为空） */
  public readonly gpuName: string;

  private width = 1;
  private height = 1;
  private pixelRatio = 1;
  private readonly fxMode: FxMode;
  private readonly governor: QualityGovernor;
  private currentPreset: QualityPreset;

  private sceneTarget: THREE.WebGLRenderTarget | null = null;
  private bloomA: THREE.WebGLRenderTarget | null = null;
  private bloomB: THREE.WebGLRenderTarget | null = null;
  private bloomWidth = 2;
  private bloomHeight = 2;
  private quad: FullScreenQuad | null = null;
  private brightMaterial: THREE.ShaderMaterial | null = null;
  private blurMaterial: THREE.ShaderMaterial | null = null;
  private compositeMaterial: THREE.ShaderMaterial | null = null;
  private readonly gradeUniforms = {
    uSpeed: { value: 0 },
    uDamage: { value: 0 },
    uChromatic: { value: 0 },
  };
  private readonly frameStats: {
    calls: number;
    triangles: number;
    lines: number;
    points: number;
    sceneCalls: number;
    sceneTriangles: number;
  } = { calls: 0, triangles: 0, lines: 0, points: 0, sceneCalls: 0, sceneTriangles: 0 };
  private postFailed = false;

  constructor(private readonly container: HTMLElement) {
    this.webgl = new THREE.WebGLRenderer({
      antialias: CONFIG.renderer.antialias,
      powerPreference: 'high-performance',
    });
    // 实时柔和阴影：PCF 阴影贴图；贴图尺寸与更新节奏由 App 按画质档位驱动（autoUpdate = false）
    // 注：three r187 已移除 PCFSoftShadowMap（自动回退 PCFShadowMap 并告警），这里直接用 PCFShadowMap
    this.webgl.shadowMap.enabled = true;
    this.webgl.shadowMap.type = THREE.PCFShadowMap;
    this.webgl.shadowMap.autoUpdate = false;
    // 色调映射：Neutral 保留纸雕高饱和色的色相（直接渲染到屏幕时由 three 应用；后期链在合成里手写）
    this.webgl.toneMapping = THREE.NeutralToneMapping;
    this.webgl.toneMappingExposure = 1.08;
    this.webgl.outputColorSpace = THREE.SRGBColorSpace;
    // 2D 切片裁剪改用材质级 localClipping：只裁赛道装饰 / 障碍
    this.webgl.localClippingEnabled = true;
    // 手动重置统计：一帧内可能有阴影 / 后期多次 render，render() 开头 reset 后读取总数
    this.webgl.info.autoReset = false;

    this.gpuName = this.detectGpuRenderer();
    this.fxMode = parseFxMode();
    const initial =
      this.fxMode === 'high' || this.fxMode === 'nobloom' || this.fxMode === 'nomsaa'
        ? 'high'
        : this.fxMode === 'medium'
          ? 'medium'
          : this.fxMode === 'low'
            ? 'low'
            : pickInitialTier(this.gpuName);
    this.governor = new QualityGovernor(initial);
    if (this.fxMode !== 'auto') this.governor.lock(initial);
    this.currentPreset = this.effectivePreset();

    this.container.appendChild(this.webgl.domElement);
    window.addEventListener('resize', this.handleResize);
    this.handleResize();
    this.initPost();
  }

  get aspect(): number {
    return this.width / this.height;
  }

  /** 当前生效的画质预设（含 dev-only 覆盖） */
  get qualityPreset(): QualityPreset {
    return this.currentPreset;
  }

  /** 当前画布像素比（实际生效值，已按档位上限与像素预算钳制） */
  get canvasPixelRatio(): number {
    return this.pixelRatio;
  }

  /** 请求下一次 render 刷新阴影贴图（App 按档位节奏调用） */
  requestShadowUpdate(): void {
    this.webgl.shadowMap.needsUpdate = true;
  }

  /** 初始化全屏后期材质与 quad（懒创建离屏目标） */
  private initPost(): void {
    const bright = new THREE.ShaderMaterial({
      name: 'BrightPass',
      uniforms: {
        tDiffuse: { value: null as THREE.Texture | null },
        uTexel: { value: new THREE.Vector2(1, 1) },
        uThreshold: { value: BLOOM_THRESHOLD },
      },
      vertexShader: QUAD_VERTEX,
      fragmentShader: BRIGHT_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    const blur = new THREE.ShaderMaterial({
      name: 'PaperBloomBlur',
      uniforms: {
        tDiffuse: { value: null as THREE.Texture | null },
        uDirection: { value: new THREE.Vector2(1, 0) },
      },
      vertexShader: QUAD_VERTEX,
      fragmentShader: BLUR_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    const composite = new THREE.ShaderMaterial({
      name: 'PaperComposite',
      uniforms: {
        tDiffuse: { value: null as THREE.Texture | null },
        tBloom: { value: null as THREE.Texture | null },
        uBloom: { value: 0 },
        uSaturation: { value: 1.15 },
        uWarm: { value: 0.052 },
        uVignette: { value: 0.46 },
        uGrain: { value: 0.018 },
        uSpeed: this.gradeUniforms.uSpeed,
        uRadial: { value: 1 },
        uDamage: this.gradeUniforms.uDamage,
        uChromatic: this.gradeUniforms.uChromatic,
        uExposure: { value: this.webgl.toneMappingExposure },
      },
      vertexShader: QUAD_VERTEX,
      fragmentShader: COMPOSITE_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    this.brightMaterial = bright;
    this.blurMaterial = blur;
    this.compositeMaterial = composite;
    this.quad = new FullScreenQuad(composite);
  }

  /** 读取 GPU 渲染器字符串（WebGL 扩展；拿不到时为空串） */
  private detectGpuRenderer(): string {
    try {
      const gl = this.webgl.getContext();
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      if (ext !== null) {
        return String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? '');
      }
      return String(gl.getParameter(gl.RENDERER) ?? '');
    } catch {
      return '';
    }
  }

  /** 当前档位的生效预设：dev-only nobloom / nomsaa 在 high 基础上关掉单项 */
  private effectivePreset(): QualityPreset {
    const base = QUALITY_PRESETS[this.governor.tier];
    if (this.fxMode === 'nobloom') return { ...base, bloomScale: 0 };
    if (this.fxMode === 'nomsaa') return { ...base, msaa: 0 };
    return base;
  }

  /** 按档位设置画布 CSS 尺寸与像素比（含内部像素预算兜底，避免 4K / 超宽屏下像素爆炸） */
  private applyCanvasScale(preset: QualityPreset): void {
    const deviceRatio = window.devicePixelRatio || 1;
    const budget =
      preset.tier === 'high' ? 6_000_000 : preset.tier === 'medium' ? 2_100_000 : 2_400_000;
    let ratio = Math.min(deviceRatio, preset.pixelRatioCap);
    const pixels = this.width * ratio * this.height * ratio;
    if (pixels > budget) {
      ratio = Math.max(0.5, Math.min(ratio, Math.sqrt(budget / (this.width * this.height))));
    }
    this.pixelRatio = ratio;
    this.webgl.setPixelRatio(ratio);
    this.webgl.setSize(this.width, this.height);
  }

  /** 释放离屏目标（尺寸 / 档位变化时下一次 render 懒重建） */
  private disposeTargets(): void {
    this.sceneTarget?.dispose();
    this.bloomA?.dispose();
    this.bloomB?.dispose();
    this.sceneTarget = null;
    this.bloomA = null;
    this.bloomB = null;
  }

  /** 确保离屏目标与当前尺寸 / 档位匹配；返回场景目标（失败时置 postFailed 并返回 null） */
  private ensureTargets(preset: QualityPreset): THREE.WebGLRenderTarget | null {
    if (this.postFailed) return null;
    const renderW = Math.max(1, Math.round(this.width * this.pixelRatio));
    const renderH = Math.max(1, Math.round(this.height * this.pixelRatio));
    try {
      if (
        this.sceneTarget === null ||
        this.sceneTarget.width !== renderW ||
        this.sceneTarget.height !== renderH ||
        this.sceneTarget.samples !== preset.msaa
      ) {
        this.sceneTarget?.dispose();
        const target = new THREE.WebGLRenderTarget(renderW, renderH, {
          type: THREE.HalfFloatType,
          samples: preset.msaa,
          depthBuffer: true,
          stencilBuffer: false,
          minFilter: THREE.LinearFilter,
          magFilter: THREE.LinearFilter,
          generateMipmaps: false,
        });
        this.sceneTarget = target;
      }
      if (preset.bloomScale > 0) {
        const bw = Math.max(2, Math.round(renderW * preset.bloomScale));
        const bh = Math.max(2, Math.round(renderH * preset.bloomScale));
        if (
          this.bloomA === null ||
          this.bloomB === null ||
          this.bloomA.width !== bw ||
          this.bloomA.height !== bh
        ) {
          this.bloomA?.dispose();
          this.bloomB?.dispose();
          this.bloomA = new THREE.WebGLRenderTarget(bw, bh, {
            type: THREE.HalfFloatType,
            depthBuffer: false,
            stencilBuffer: false,
            minFilter: THREE.LinearFilter,
            magFilter: THREE.LinearFilter,
            generateMipmaps: false,
          });
          this.bloomB = new THREE.WebGLRenderTarget(bw, bh, {
            type: THREE.HalfFloatType,
            depthBuffer: false,
            stencilBuffer: false,
            minFilter: THREE.LinearFilter,
            magFilter: THREE.LinearFilter,
            generateMipmaps: false,
          });
        }
        this.bloomWidth = bw;
        this.bloomHeight = bh;
      } else {
        this.bloomA?.dispose();
        this.bloomB?.dispose();
        this.bloomA = null;
        this.bloomB = null;
      }
    } catch {
      this.postFailed = true;
      this.disposeTargets();
      return null;
    }
    return this.sceneTarget;
  }

  render(scene: THREE.Scene, camera: THREE.Camera, frameDelta = 0): void {
    this.updateQuality(frameDelta);
    const preset = this.currentPreset;
    const info = this.webgl.info;
    info.reset();

    if (!preset.post) {
      this.webgl.setRenderTarget(null);
      this.webgl.render(scene, camera);
      this.captureStats(info.render.calls, info.render.triangles, info.render.calls, info.render.triangles, info.render.lines, info.render.points);
      return;
    }
    const sceneTarget = this.ensureTargets(preset);
    const quad = this.quad;
    const bright = this.brightMaterial;
    const blur = this.blurMaterial;
    const composite = this.compositeMaterial;
    if (sceneTarget === null || quad === null || bright === null || blur === null || composite === null) {
      this.webgl.setRenderTarget(null);
      this.webgl.render(scene, camera);
      this.captureStats(info.render.calls, info.render.triangles, info.render.calls, info.render.triangles, info.render.lines, info.render.points);
      return;
    }

    // 1) 场景 → 离屏 HalfFloat 目标（可选 MSAA；此时 three 不做色调映射）
    this.webgl.setRenderTarget(sceneTarget);
    this.webgl.render(scene, camera);
    const sceneCalls = info.render.calls;
    const sceneTriangles = info.render.triangles;

    // 2) 泛光：亮部提取 → 横向模糊 → 纵向模糊（低分辨率）
    let bloomTexture: THREE.Texture = sceneTarget.texture;
    let bloomStrength = 0;
    if (preset.bloomScale > 0 && this.bloomA !== null && this.bloomB !== null) {
      bright.uniforms.tDiffuse!.value = sceneTarget.texture;
      const texel = bright.uniforms.uTexel!.value as THREE.Vector2;
      texel.set(1 / sceneTarget.width, 1 / sceneTarget.height);
      quad.material = bright;
      this.webgl.setRenderTarget(this.bloomA);
      quad.render(this.webgl);

      const dir = blur.uniforms.uDirection!.value as THREE.Vector2;
      blur.uniforms.tDiffuse!.value = this.bloomA.texture;
      dir.set(1 / this.bloomWidth, 0);
      quad.material = blur;
      this.webgl.setRenderTarget(this.bloomB);
      quad.render(this.webgl);

      blur.uniforms.tDiffuse!.value = this.bloomB.texture;
      dir.set(0, 1 / this.bloomHeight);
      this.webgl.setRenderTarget(this.bloomA);
      quad.render(this.webgl);

      bloomTexture = this.bloomA.texture;
      bloomStrength = BLOOM_STRENGTH;
    }

    // 3) 合成到屏幕：泛光 + 纸雕调色 + Neutral 色调映射 + sRGB
    composite.uniforms.tDiffuse!.value = sceneTarget.texture;
    composite.uniforms.tBloom!.value = bloomTexture;
    composite.uniforms.uBloom!.value = bloomStrength;
    composite.uniforms.uRadial!.value = preset.radialStretch;
    quad.material = composite;
    this.webgl.setRenderTarget(null);
    quad.render(this.webgl);
    this.captureStats(
      sceneCalls,
      sceneTriangles,
      info.render.calls,
      info.render.triangles,
      info.render.lines,
      info.render.points,
    );
  }

  /** 上一帧渲染统计（场景主通道 + 总计；P8 性能验收 / dev 快照用） */
  get renderStats(): RenderStats {
    return { ...this.frameStats };
  }

  private captureStats(
    sceneCalls: number,
    sceneTriangles: number,
    calls: number,
    triangles: number,
    lines: number,
    points: number,
  ): void {
    this.frameStats.sceneCalls = sceneCalls;
    this.frameStats.sceneTriangles = sceneTriangles;
    this.frameStats.calls = calls;
    this.frameStats.triangles = triangles;
    this.frameStats.lines = lines;
    this.frameStats.points = points;
  }

  /** 每帧由 App 设置的分级动态参数：速度感 0..1 / 受击 0..1 / 色差脉冲 0..1（会钳制，不影响玩法） */
  setGradeState(state: { speed: number; damage: number; chromatic?: number }): void {
    this.gradeUniforms.uSpeed.value = Math.min(1, Math.max(0, state.speed));
    this.gradeUniforms.uDamage.value = Math.min(1, Math.max(0, state.damage));
    this.gradeUniforms.uChromatic.value = Math.min(1, Math.max(0, state.chromatic ?? 0));
  }

  dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    this.disposeTargets();
    this.brightMaterial?.dispose();
    this.blurMaterial?.dispose();
    this.compositeMaterial?.dispose();
    this.quad?.dispose();
    this.webgl.dispose();
    this.webgl.domElement.remove();
  }

  /** 喂给降档器；档位变化时按新预设重设画布比例 / 离屏目标并通知 App */
  private updateQuality(frameDelta: number): void {
    if (frameDelta <= 0) return;
    const changed = this.governor.sample(frameDelta);
    if (changed === null) return;
    this.currentPreset = this.effectivePreset();
    this.applyCanvasScale(this.currentPreset);
    this.disposeTargets();
    this.onQualityChange?.(this.currentPreset);
  }

  private readonly handleResize = (): void => {
    this.width = Math.max(1, this.container.clientWidth || window.innerWidth);
    this.height = Math.max(1, this.container.clientHeight || window.innerHeight);
    // 每次 resize 重读像素比：跨屏拖动或系统缩放变化后画布仍保持清晰
    this.applyCanvasScale(this.currentPreset);
    this.disposeTargets();
    this.onResize?.(this.width, this.height);
  };
}

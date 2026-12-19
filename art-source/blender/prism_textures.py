"""
《折界跑酷 / Dimension Dash》棱镜 Prism v8 程序化贴图（Blender 5.3 自带 numpy）。

build_characters.py 在生成材质 / 导出 GLB 前调用 generate_textures(out_dir)：
为 7 个材质（primary / secondary / front / back / skin / hair / eye）各生成 4 张可平铺贴图：
  baseColor 1024² JPEG（sRGB）  —— 底色与图案（v8：primary 深靛蓝斜纹机能布 + 弱 V 形运动纹；secondary 象牙白折纸机能布 + 钴蓝折线 / 青色微滚边；
                                   front 冰晶折射；back 披帛渐变；skin 暖肤色；hair 深靛蓝发丝 + 冰青发梢；eye 杏眼 / 弧眉 / 唇 / 腮红图集）
  emissive  1024² JPEG（sRGB）  —— 自发光图案（运行时由 PlayerView 呼吸 / 受击闪红调制）
  orm        512² JPEG（Non-Color）—— G = roughness，B = metallic
  normal     512² JPEG（Non-Color）—— 切线空间法线（面板接缝 / 棱镜凹槽 / 织物肌理）
全部图案由周期函数生成（无缝平铺），UV 以「平铺次数」为单位，贴图在 Blender / glTF 中重复采样。
"""
import os
import numpy as np

BASE_SIZE = 1024
MATTE_SIZE = 512


def _srgb(hex_color):
    value = hex_color.lstrip("#")
    return np.array(
        [int(value[0:2], 16) / 255.0, int(value[2:4], 16) / 255.0, int(value[4:6], 16) / 255.0],
        dtype=np.float32,
    )


def _grid(size):
    """返回 (u, v) ∈ [0,1)²；v = 0 对应图像底行（Blender UV 原点）。"""
    y, x = np.mgrid[0:size, 0:size].astype(np.float32)
    return (x + 0.5) / size, (y + 0.5) / size


def _frac(x):
    return x - np.floor(x)


def _pulse(x, width, soft=0.08):
    """周期脉冲：x 的周期为 1，距整数 < width 时为 1，边缘按 soft 羽化。"""
    d = np.abs(_frac(x + 0.5) - 0.5)
    return np.clip(1.0 - (d - width) / max(soft, 1e-4), 0.0, 1.0)


def _smoothstep(edge0, edge1, x):
    t = np.clip((x - edge0) / max(edge1 - edge0, 1e-5), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def _mix(a, b, t):
    t = t[..., None] if (isinstance(t, np.ndarray) and t.ndim == 2) else t
    return a * (1.0 - t) + b * t


def _spectrum(t):
    """t ∈ [0,1) → 棱镜彩虹（青 → 蓝 → 紫 → 品红 → 金 → 青 的近似循环色带）。"""
    stops = np.array(
        [
            [0.35, 0.98, 0.90],
            [0.25, 0.62, 1.00],
            [0.62, 0.45, 1.00],
            [1.00, 0.55, 0.86],
            [1.00, 0.86, 0.55],
            [0.55, 1.00, 0.78],
            [0.35, 0.98, 0.90],
        ],
        dtype=np.float32,
    )
    tt = _frac(t) * (len(stops) - 1)
    i = np.floor(tt).astype(np.int32)
    f = (tt - i)[..., None]
    i = np.clip(i, 0, len(stops) - 2)
    return stops[i] * (1.0 - f) + stops[i + 1] * f


def _value_noise(u, v, fu, fv, seed=0):
    """周期平滑噪声（双线性 + 平滑插值，周期 fu/fv）。"""
    x = u * fu
    y = v * fv
    x0 = np.floor(x)
    y0 = np.floor(y)
    fx = x - x0
    fy = y - y0
    fx = fx * fx * (3.0 - 2.0 * fx)
    fy = fy * fy * (3.0 - 2.0 * fy)

    def h(ix, iy):
        n = np.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453
        return n - np.floor(n)

    i0 = x0
    i1 = np.floor(x0 + 1.0)
    j0 = y0
    j1 = np.floor(y0 + 1.0)
    # 周期性：把格子索引折回 [0, fu) / [0, fv)
    i0 = np.mod(i0, fu)
    i1 = np.mod(i1, fu)
    j0 = np.mod(j0, fv)
    j1 = np.mod(j1, fv)
    a = h(i0, j0) * (1 - fx) + h(i1, j0) * fx
    b = h(i0, j1) * (1 - fx) + h(i1, j1) * fx
    return a * (1 - fy) + b * fy


def paper_grain(u, v, seed=0):
    """纸纤维颗粒：纵横交错的高频细纤维（用于法线高度场，给面料 / 纸张肌理）。"""
    fiber_h = _value_noise(u, v, 128, 24, seed=seed)
    fiber_v = _value_noise(u, v, 24, 128, seed=seed + 1)
    grain = _value_noise(u, v, 160, 160, seed=seed + 2)
    return fiber_h * 0.35 + fiber_v * 0.35 + grain * 0.30


def _normal_from_height(height, strength=2.0):
    """周期高度场 → 切线空间法线贴图（像素 0..1）。"""
    dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * 0.5
    dy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * 0.5
    scale = strength * (height.shape[1] / 512.0) * 2.5
    nx = -dx * scale
    ny = -dy * scale
    nz = np.ones_like(height)
    length = np.sqrt(nx * nx + ny * ny + nz * nz)
    out = np.stack([nx / length, ny / length, nz / length], axis=-1)
    return np.clip(out * 0.5 + 0.5, 0.0, 1.0)


# ---------------------------------------------------------------------------
# 1) primary：深靛蓝机能运动裤 / 内搭 / 手套 / 鞋底（斜纹织物 + 青色 V 形运动纹 + 拼缝车线）
# ---------------------------------------------------------------------------
def _tex_primary(size):
    u, v = _grid(size)
    # v12 画风统一：降饱和（偏纸雕莫兰迪蓝）+ 柔和青色；假 AO 斑驳避免平涂塑料感
    cyan = np.array([0.33, 0.80, 0.73], dtype=np.float32)
    deep = np.array([0.058, 0.070, 0.155], dtype=np.float32)
    mid = np.array([0.100, 0.130, 0.285], dtype=np.float32)
    hi = np.array([0.180, 0.235, 0.450], dtype=np.float32)

    # 斜纹织物 + 大块明暗 + 细织物噪声
    twill = 0.5 + 0.5 * np.sin((u * 40.0 + v * 40.0) * 6.28318)
    facet = _value_noise(u, v, 3, 3, seed=1) * 0.60 + _value_noise(u, v, 6, 6, seed=4) * 0.40
    weave = _value_noise(u, v, 96, 96, seed=2) * 0.5 + twill * 0.30
    base = _mix(deep, mid, np.clip(facet * 0.55 + weave * 0.22, 0.0, 1.0))
    base = _mix(base, hi, np.clip((facet - 0.55) * 1.4, 0.0, 1.0) * 0.45)

    # 拼缝 + 车线 + 棱镜暗纹
    d1 = u + v
    d2 = u - v
    lattice = np.maximum(_pulse(d1, 0.008, 0.014), _pulse(d2, 0.008, 0.014))
    seam_v = _pulse(u * 2.0 + 0.25, 0.006, 0.010)
    stitch = _pulse(v * 6.0, 0.0035, 0.005) * _pulse(u * 2.0 + 0.25, 0.030, 0.030)
    line = np.clip(seam_v + stitch * 0.8 + lattice * 0.42, 0.0, 1.0)
    base = _mix(base, np.array([0.40, 0.48, 0.74], dtype=np.float32), np.clip(line * 0.50, 0.0, 1.0))
    # 假 AO：低频明暗斑驳（模拟布料自遮蔽与纸感做旧）
    ao = 0.84 + 0.16 * _value_noise(u, v, 4, 4, seed=7)
    base = base * ao[..., None]

    # 青色 V 形运动纹（裤腿外侧观感）+ 细滚边
    chevron_raw = 0.5 + 0.5 * np.sin((v * 2.0 + np.abs(_frac(u * 2.0 + 0.25) - 0.5) * 0.50) * 6.28318)
    chevron = np.clip((chevron_raw - 0.90) / 0.10, 0.0, 1.0)
    base = _mix(base, cyan, chevron * 0.30)
    base = np.clip(base, 0.0, 1.0)

    # 自发光：V 形纹与车线极弱泛光
    glow = np.clip(chevron * 0.55 + seam_v * 0.20 + np.clip(lattice, 0.0, 1.0) * 0.10, 0.0, 1.0)
    emis = np.clip(cyan[None, None, :] * glow[..., None] * 0.16, 0.0, 1.0)

    rough = np.clip(0.70 - chevron * 0.10 - line * 0.08 + weave * 0.08, 0.38, 0.90)
    metal = np.clip(0.00 + line * 0.03 + chevron * 0.03, 0.0, 0.2)

    fiber = _value_noise(u * 1.0, v * 1.0, 12, 96, seed=8)
    height = seam_v * 0.6 + stitch * 0.32 + lattice * 0.22 + weave * 0.16 + fiber * 0.18 + paper_grain(u, v, 9) * 0.10
    return np.clip(base, 0.0, 1.0), emis, rough, metal, height


# ---------------------------------------------------------------------------
# 2) secondary：象牙白折纸机能外套 / 手套 / 运动鞋（折纸切面 + 钴蓝折线 + 青色滚边 + 纸布肌理）
# ---------------------------------------------------------------------------
def _tex_secondary(size):
    u, v = _grid(size)
    ivory = np.array([0.935, 0.918, 0.868], dtype=np.float32)
    cream = np.array([0.815, 0.798, 0.752], dtype=np.float32)
    cool = np.array([0.720, 0.770, 0.870], dtype=np.float32)
    cobalt = np.array([0.170, 0.360, 0.700], dtype=np.float32)
    cyan = np.array([0.33, 0.80, 0.73], dtype=np.float32)
    ice = np.array([0.870, 0.930, 0.915], dtype=np.float32)

    # 折纸大切面：斜线切菱形面片，每块独立明暗（低对比，保持象牙白干净）
    a = u + v
    b = u - v
    ca = np.floor(a)
    cb = np.floor(b)
    cell_hash = np.mod(np.sin(ca * 12.9898 + cb * 78.233) * 43758.5453, 1.0)
    tri = _frac(a) + _frac(b)
    facet = np.clip(0.35 + cell_hash * 0.45 + (tri - 1.0) * 0.30, 0.0, 1.0)
    paper = _value_noise(u, v, 48, 48, seed=12) * 0.5 + _value_noise(u, v, 128, 128, seed=13) * 0.5
    base = _mix(cream, ivory, np.clip(facet * 0.85 + paper * 0.28, 0.0, 1.0))

    # 冷灰折痕阴影（面片边界） + 冰白折线高光
    edge = np.maximum(_pulse(a, 0.012, 0.020), _pulse(b, 0.012, 0.020))
    fold_shadow = np.maximum(_pulse(a + 0.018, 0.010, 0.030), _pulse(b + 0.018, 0.010, 0.030)) * 0.5
    base = _mix(base, cool, np.clip(fold_shadow * 0.42, 0.0, 1.0))
    base = _mix(base, ice, edge * 0.35)

    # 钴蓝机能折线（大菱形边，隔一取一）+ 青色微滚边
    pipe = np.maximum(_pulse(a * 0.5 + 0.25, 0.007, 0.010), _pulse(b * 0.5 + 0.25, 0.007, 0.010))
    pipe = pipe * edge
    base = _mix(base, cobalt, np.clip(pipe * 0.72, 0.0, 1.0))
    micro = np.maximum(_pulse(a * 0.5 + 0.25, 0.004, 0.007), _pulse(b * 0.5 + 0.25, 0.004, 0.007)) * edge
    base = _mix(base, cyan, np.clip(micro * 0.55, 0.0, 1.0))

    # 细微纸纤维 / 磨损 + 假 AO（低频斑驳）
    scratch = _value_noise(u * 1.0, v * 1.0, 96, 8, seed=11) * 0.08
    base = np.clip(base + scratch[..., None] * 0.5 - 0.020, 0.0, 1.0)
    ao = 0.86 + 0.14 * _value_noise(u, v, 4, 4, seed=6)
    base = np.clip(base * ao[..., None], 0.0, 1.0)

    # 自发光：折线 / 滚边克制的冰蓝微光（保持象牙白为主）
    glow = np.clip(micro * 0.42 + pipe * 0.18 + edge * 0.10, 0.0, 1.0)
    emis = np.clip((cyan[None, None, :] * 0.60 + ice[None, None, :] * 0.40) * glow[..., None] * 0.42, 0.0, 1.0)

    rough = np.clip(0.66 - pipe * 0.16 - edge * 0.06 + scratch * 0.4 - facet * 0.06, 0.28, 0.86)
    metal = np.clip(0.00 + pipe * 0.06 + edge * 0.02, 0.0, 0.25)

    height = edge * 0.50 - fold_shadow * 0.5 + pipe * 0.30 + scratch * 0.6 + paper * 0.12 + paper_grain(u, v, 14) * 0.16
    return base, emis, rough, metal, height


# ---------------------------------------------------------------------------
# 3) front：冰晶 / 面罩 / 胸核（冰白底 + 棱镜折射彩光 + 锐利切面）
# ---------------------------------------------------------------------------
def _tex_front(size):
    u, v = _grid(size)
    ice = _srgb("#e8fffb")
    cyan = _srgb("#37f5d4")
    violet = np.array([0.62, 0.45, 1.0], dtype=np.float32)

    # 棱镜切面：多族三角 / 菱形切面，每块切面不同色散
    a = u * 4.0 + v * 4.0
    b = u * 4.0 - v * 4.0
    ca = np.floor(a)
    cb = np.floor(b)
    # 三角细分：奇偶格点切到不同三角形，产生碎冰感
    tri = np.floor((_frac(a) + _frac(b)) * 1.0)
    tri_a = np.where(tri > 0.5, ca + 0.5, ca)
    tri_b = np.where(tri > 0.5, cb + 0.5, cb)
    h = np.mod(np.sin(tri_a * 39.3 + tri_b * 91.7) * 43758.5453, 1.0)
    # 色散带：沿对角线连续变化 + 切面偏移
    disp = _spectrum(u * 2.0 + v * 3.0 + h * 0.35)
    # 每块切面亮度 / 色调不同（色散更浓：青 / 蓝 / 紫 / 品红 / 金）
    shade = 0.54 + h * 0.50
    base = _mix(ice * shade[..., None], disp, 0.74)

    # 折线边缘（冰白高光）+ 细切面纹
    edge = np.maximum(_pulse(a, 0.018, 0.014), _pulse(b, 0.018, 0.014))
    edge2 = np.maximum(_pulse(a * 2.0 + 0.3, 0.011, 0.011), _pulse(b * 2.0 + 0.3, 0.011, 0.011)) * 0.50
    seam = np.clip(edge + edge2, 0.0, 1.0)
    base = _mix(base, np.array([0.92, 1.0, 1.0], dtype=np.float32), seam * 0.48)
    base = np.clip(base, 0.0, 1.0)

    # 自发光：冰晶内部色散 + 切面闪点（不整片过曝成纯白）
    spark = np.clip(h * 1.7 - 0.80, 0.0, 1.0)
    glow = np.clip(0.40 + 0.30 * seam + spark * 0.50, 0.0, 1.0)
    emis = np.clip(_mix(ice * 0.24 + disp * 0.80, np.array([0.95, 1.0, 1.0], dtype=np.float32), seam * 0.45) * glow[..., None], 0.0, 1.0)
    # 中心偏青的弱泛光
    emis = np.clip(emis * 0.60 + cyan[None, None, :] * 0.06, 0.0, 1.0)

    rough = np.clip(0.26 + h * 0.10 - seam * 0.08, 0.12, 0.48)
    metal = np.clip(0.04 + h * 0.08 + seam * 0.10, 0.0, 0.4)

    height = seam * 0.9 + h * 0.5 + edge2 * 0.3
    return base, emis, rough, metal, height


# ---------------------------------------------------------------------------
# 4) back：背棱翼 / 披帛（根部深蓝 → 青 → 冰白，尾端彩虹光谱 + 星屑）
# ---------------------------------------------------------------------------
def _tex_back(size):
    u, v = _grid(size)
    ice = _srgb("#e8fffb")
    cyan = _srgb("#37f5d4")
    blue = _srgb("#2f7dff")
    deep = np.array([0.035, 0.150, 0.520], dtype=np.float32)
    violet = np.array([0.55, 0.42, 1.0], dtype=np.float32)

    # 沿 v（0 = 根部 → 1 = 尾端）渐变：深蓝 → 宝蓝 → 青 → 冰白 → 彩虹
    t = v
    grad = _mix(deep, blue, _smoothstep(0.0, 0.34, t))
    grad = _mix(grad, cyan, _smoothstep(0.28, 0.62, t))
    grad = _mix(grad, ice, _smoothstep(0.58, 0.86, t))
    spectrum = _spectrum(t * 1.4 + u * 0.35 + 0.08)
    rainbow_mask = _smoothstep(0.72, 0.98, t)
    base = _mix(grad, spectrum, rainbow_mask * 0.72)

    # 纵向流光丝线（披帛褶皱 / 棱翼棱线）+ 尾端弧形光谱波纹
    streak_phase = u * 7.0 + np.sin(v * 6.28318) * 0.35
    streak = _pulse(streak_phase, 0.06, 0.08)
    ribbon_edge = np.maximum(_pulse(u + 0.5, 0.035, 0.04), _pulse(u, 0.035, 0.04))
    wave = _pulse(v * 5.0 + np.sin(u * 6.28318) * 0.18, 0.035, 0.05)
    line = np.clip(streak * 0.55 + ribbon_edge * 0.75 + wave * 0.35, 0.0, 1.0)
    base = _mix(base, np.array([0.95, 1.0, 1.0], dtype=np.float32), line * 0.55)

    # 星屑（周期网格随机点，越靠尾端越密）
    gx, gy = u * 14.0, v * 14.0
    cx, cy = np.floor(gx), np.floor(gy)
    fx = _frac(gx) - 0.5
    fy = _frac(gy) - 0.5
    rnd = np.mod(np.sin(cx * 17.13 + cy * 57.71) * 43758.5453, 1.0)
    rnd2 = np.mod(np.sin(cx * 91.7 + cy * 13.3) * 24634.6345, 1.0)
    star = np.exp(-((fx - (rnd - 0.5) * 0.6) ** 2 + (fy - (rnd2 - 0.5) * 0.6) ** 2) * 900.0)
    star = star * (rnd > 0.62) * (0.35 + 0.65 * t)
    base = _mix(base, np.array([1.0, 1.0, 1.0], dtype=np.float32), np.clip(star * 1.4, 0.0, 1.0))

    # 自发光：沿 v 渐强的流光 + 边线 + 星屑
    glow_curve = 0.30 + 0.70 * _smoothstep(0.05, 0.95, t)
    glow_col = _mix(cyan * 0.85 + deep * 0.3, ice, _smoothstep(0.45, 0.9, t))
    glow_col = _mix(glow_col, _spectrum(t * 1.4 + u * 0.35 + 0.08) * 1.0, rainbow_mask * 0.65)
    emis = np.clip(glow_col * (glow_curve * (0.45 + line * 0.75))[..., None] + np.array([1.0, 1.0, 1.0]) * (star[..., None] * 0.9), 0.0, 1.0)
    emis = np.clip(emis * 0.85, 0.0, 1.0)

    rough = np.clip(0.50 - line * 0.14 - rainbow_mask * 0.06 + streak * 0.04, 0.22, 0.76)
    metal = np.clip(0.03 + line * 0.10 + rainbow_mask * 0.06, 0.0, 0.4)

    height = line * 0.6 + wave * 0.5 + star * 0.8 + streak * 0.2
    return base, emis, rough, metal, height


# ---------------------------------------------------------------------------
# 导出入口：把 16 张图写进 out_dir（由 build_characters.py 建材质并打包进 GLB）
# ---------------------------------------------------------------------------
# 5) skin：人类皮肤（暖肤色，细微肤质；脸部 / 脖子 / 手）
# ---------------------------------------------------------------------------
def _tex_skin(size):
    u, v = _grid(size)
    warm = np.array([0.995, 0.870, 0.775], dtype=np.float32)
    shade = np.array([0.945, 0.775, 0.675], dtype=np.float32)
    n = _value_noise(u, v, 6, 6, seed=21) * 0.55 + _value_noise(u, v, 3, 3, seed=22) * 0.45
    base = _mix(shade, warm, n)
    grain = _value_noise(u, v, 128, 128, seed=23) * 0.03
    base = np.clip(base + grain[..., None] - 0.015, 0.0, 1.0)
    emis = np.clip(base * 0.06, 0.0, 1.0)
    rough = np.clip(0.52 + grain * 2.0, 0.38, 0.68)
    metal = np.zeros_like(rough)
    height = grain * 4.0 + n * 0.08
    return base, emis, rough, metal, height


# ---------------------------------------------------------------------------
# 6) hair：深靛蓝发丝（冰青挑染高光 + 发梢渐亮）
# ---------------------------------------------------------------------------
def _tex_hair(size):
    u, v = _grid(size)
    dark = np.array([0.045, 0.045, 0.190], dtype=np.float32)
    midc = np.array([0.085, 0.105, 0.430], dtype=np.float32)
    hi = np.array([0.480, 0.830, 1.000], dtype=np.float32)
    warp = np.sin(v * 6.28318 + u * 4.0) * 0.35
    strand = (0.5 + 0.5 * np.sin((u * 18.0 + warp * 2.0) * 6.28318)) ** 1.3
    fine = _value_noise(u, v, 64, 8, seed=31)
    base = _mix(dark, midc, np.clip(strand * 0.36 + fine * 0.28, 0.0, 1.0))
    # 发丝高光带（丝状亮带，柔和不塑料）
    sheen = np.clip(strand * strand * 0.85 + fine * 0.15 - 0.48, 0.0, 1.0)
    base = _mix(base, hi, sheen * 0.32)
    # 发梢渐亮（v 越大越偏冰青）
    tip = _smoothstep(0.62, 0.98, v)
    base = _mix(base, np.array([0.44, 0.80, 1.0], dtype=np.float32), tip * 0.24)
    base = np.clip(base, 0.0, 1.0)
    emis = np.clip(
        hi[None, None, :] * (sheen * 0.12)[..., None]
        + np.array([0.18, 0.56, 1.0], dtype=np.float32) * (tip * 0.07)[..., None],
        0.0,
        1.0,
    )
    rough = np.clip(0.54 - strand * 0.08 + fine * 0.08, 0.34, 0.72)
    metal = np.clip(0.00 + strand * 0.03, 0.0, 0.12)
    height = strand * 0.8 + fine * 0.3
    return base, emis, rough, metal, height


# ---------------------------------------------------------------------------
# 7) eye：面部细节图集（1024²）：左上=动漫风杏眼（眼白 / 大青蓝虹膜 / 高光 / 粗上睫毛 / 眼睑阴影），
#    右上=弧眉，右中=微笑唇，右下=腮红
# ---------------------------------------------------------------------------
def _tex_eye(size):
    u, v = _grid(size)
    skin = np.array([0.972, 0.828, 0.738], dtype=np.float32)
    ones = np.ones((size, size, 3), dtype=np.float32)
    base = ones * skin
    emis = np.zeros((size, size, 3), dtype=np.float32)
    rough = np.full((size, size), 0.52, dtype=np.float32)
    metal = np.zeros((size, size), dtype=np.float32)
    height = np.zeros((size, size), dtype=np.float32)

    # --- 眼睛（左上）：区域 u ∈ [0.03, 0.47]，v ∈ [0.53, 0.97]；局部坐标 ex, ey ∈ [-1, 1] ---
    ex = (u - 0.25) / 0.22
    ey = (v - 0.75) / 0.22
    region_eye = (u > 0.03) & (u < 0.47) & (v > 0.53) & (v < 0.97)
    ax = np.clip(ex, -0.999, 0.999)
    # 杏眼开口：上眼睑拱形、下眼睑浅弧（外眼角略上挑）
    lid_w = 0.88
    arch = np.sqrt(np.clip(1.0 - (ax / lid_w) ** 2, 0.0, 1.0))
    y_top = 0.10 + 0.56 * arch + 0.10 * ax
    y_bot = -0.06 - 0.50 * arch + 0.04 * ax
    aperture = (np.abs(ex) < lid_w) & (ey < y_top) & (ey > y_bot)

    # 巩膜（眼白）：顶部带冷灰蓝上眼睑投影、底部略暖
    t_up = np.clip((ey - y_bot) / np.maximum(y_top - y_bot, 1e-4), 0.0, 1.0)
    sclera = _mix(
        np.array([0.985, 0.975, 0.965], dtype=np.float32),
        np.array([0.760, 0.830, 0.940], dtype=np.float32),
        _smoothstep(0.55, 1.0, t_up) * 0.78,
    )
    # 眼白边缘暖色暗角
    sclera = _mix(sclera, np.array([0.86, 0.76, 0.74], dtype=np.float32), np.clip((np.abs(ex) / lid_w) ** 4, 0.0, 1.0) * 0.35)

    # 虹膜：大而纵向略长（动漫风）；顶部深靛青 → 底部亮青蓝
    ix = ex + 0.01
    iy = ey - 0.005
    irx = 0.49
    iry = 0.54
    ir = np.sqrt((ix / irx) ** 2 + (iy / iry) ** 2)
    it = np.clip(0.5 - iy / (2.0 * iry), 0.0, 1.0)  # 0 顶部 → 1 底部
    iris_top = np.array([0.045, 0.155, 0.360], dtype=np.float32)
    iris_mid = np.array([0.110, 0.520, 0.720], dtype=np.float32)
    iris_bot = np.array([0.520, 0.980, 0.930], dtype=np.float32)
    iris_col = _mix(iris_top, iris_mid, _smoothstep(0.05, 0.55, it))
    iris_col = _mix(iris_col, iris_bot, _smoothstep(0.50, 0.95, it))
    # 放射状虹膜纹理（围绕中心的细丝明暗）
    ang = np.arctan2(iy, ix)
    radial = 0.5 + 0.5 * np.sin(ang * 26.0 + np.sin(ang * 7.0) * 1.5)
    iris_col = iris_col * (0.86 + 0.22 * radial[..., None])
    # 深色外环（角膜缘）
    iris_col = _mix(iris_col, np.array([0.020, 0.085, 0.190], dtype=np.float32), _smoothstep(0.80, 1.0, ir))
    # 瞳孔（竖椭圆，稍偏上）
    pr = np.sqrt((ix / 0.205) ** 2 + ((iy - 0.035) / 0.250) ** 2)
    pupil_m = 1.0 - _smoothstep(0.82, 1.02, pr)
    iris_col = _mix(iris_col, np.array([0.012, 0.035, 0.085], dtype=np.float32), pupil_m)
    # 高光：左上大圆点 + 右下小圆点 + 细环光
    hl1 = np.clip(1.0 - np.sqrt((ex + 0.215) ** 2 + (ey - 0.230) ** 2) / 0.135, 0.0, 1.0)
    hl1 = np.clip(hl1 * 4.0, 0.0, 1.0)
    hl2 = np.clip(1.0 - np.sqrt((ex - 0.200) ** 2 + (ey + 0.215) ** 2) / 0.062, 0.0, 1.0)
    hl2 = np.clip(hl2 * 4.0, 0.0, 1.0)
    hl3 = np.clip(1.0 - np.abs(ir - 0.74) / 0.045, 0.0, 1.0) * np.clip(1.0 - it * 1.4, 0.0, 1.0) * 0.55

    col = np.where((ir < 1.0)[..., None], iris_col, sclera)
    # 上眼睑投在虹膜上的阴影（顶部压暗）
    iris_shadow = np.clip((y_top - 0.12 - ey) / 0.20, 0.0, 1.0)
    col = col * (0.55 + 0.45 * iris_shadow[..., None])
    col = _mix(col, np.array([1.0, 1.0, 1.0], dtype=np.float32), np.clip(hl1 + hl2 + hl3, 0.0, 1.0))
    # 眼内边缘阴影
    col = _mix(col, np.array([0.10, 0.16, 0.30], dtype=np.float32), _smoothstep(0.92, 1.0, np.abs(ex) / lid_w) * 0.4)

    # 上睫毛（粗黑靛蓝：沿上眼睑外侧加厚，眼角上挑）
    lash_thick = 0.13 + 0.09 * arch + 0.06 * np.clip(ax, 0.0, 1.0)
    upper_lash = (np.abs(ex) < lid_w + 0.10) & (ey >= y_top - 0.02) & (ey <= y_top + lash_thick)
    # 眼角上挑睫毛尾
    flick = (np.abs(ex) < lid_w + 0.16) & (ey >= y_top - 0.10 + 0.55 * (np.abs(ex) - lid_w)) & (ey <= y_top + 0.10 + 0.55 * (np.abs(ex) - lid_w)) & (np.abs(ex) > lid_w - 0.04)
    lash_col = np.array([0.030, 0.040, 0.105], dtype=np.float32)
    col_l = np.where((upper_lash | flick)[..., None], lash_col, col)
    # 上睫毛内侧高光挑线（蓝色反光）
    lash_glint = upper_lash & (ey > y_top + lash_thick * 0.25) & (ey < y_top + lash_thick * 0.55) & (np.abs(ax) < 0.62)
    col_l = np.where(lash_glint[..., None], np.array([0.16, 0.30, 0.56], dtype=np.float32), col_l)
    # 下眼线（细，靠外眼角加重）
    lower_lash = (np.abs(ex) < lid_w * 0.94) & (np.abs(ey - y_bot) < 0.045 + 0.03 * np.clip(ax, 0.0, 1.0))
    col_l = np.where(lower_lash[..., None], np.array([0.060, 0.080, 0.170], dtype=np.float32), col_l)
    # 双眼皮褶线（浅棕）
    crease_y = y_top + lash_thick + 0.085
    crease = (np.abs(ex) < lid_w * 0.82) & (np.abs(ey - crease_y) < 0.026)
    col_l = np.where(crease[..., None], np.array([0.72, 0.52, 0.48], dtype=np.float32), col_l)

    eye_mask = region_eye & (aperture | upper_lash | flick | lower_lash | crease)
    # 眼周柔和桃色眼影（外眼角＋眼睑上方，给眼窝立体感）
    shade_w = np.exp(-(((np.abs(ex) - 0.55) / 0.55) ** 2 + ((ey - 0.42) / 0.30) ** 2)) * 0.30
    shade_w = np.where(region_eye & ~eye_mask, shade_w, 0.0)
    base = _mix(base, np.array([0.930, 0.690, 0.640], dtype=np.float32), shade_w)
    base = np.where(eye_mask[..., None], col_l, base)
    eglow = np.where(
        (region_eye & aperture & (ir < 0.98) & (pupil_m < 0.5) & ((hl1 + hl2) < 0.5))[..., None],
        iris_col * 0.42 + np.array([0.05, 0.20, 0.20], dtype=np.float32),
        0.0,
    )
    emis = np.clip(emis + eglow, 0.0, 1.0)
    rough = np.where(eye_mask, 0.24, rough)

    # --- 眉毛（右上）：深靛蓝弧眉（中段略弓，两端收尖）---
    region_brow = (u > 0.56) & (u < 0.94) & (v > 0.80) & (v < 0.92)
    bx = (u - 0.75) / 0.19
    by = (v - 0.862) / 0.055
    brow_c = 0.30 * (1.0 - np.clip(bx, -1.0, 1.0) ** 2) - 0.15 + 0.10 * bx
    brow_h = 0.62 * np.sqrt(np.clip(1.0 - np.clip(np.abs(bx) / 0.95, 0.0, 1.0) ** 2, 0.0, 1.0)) * (0.72 + 0.28 * np.clip(bx, -1.0, 1.0))
    in_brow = region_brow & (np.abs(bx) < 0.95) & (np.abs(by - brow_c) < brow_h)
    brow_t = np.clip((by - brow_c + brow_h) / np.maximum(brow_h * 2.0, 1e-4), 0.0, 1.0)
    brow_col = _mix(
        np.array([0.048, 0.070, 0.175], dtype=np.float32),
        np.array([0.130, 0.210, 0.420], dtype=np.float32),
        brow_t,
    )
    base = np.where(in_brow[..., None], brow_col, base)
    rough = np.where(in_brow, 0.40, rough)

    # --- 嘴（右中）：肤色底 + 微笑唇（上唇线 + 下唇丰满 + 高光）---
    region_mouth = (u > 0.54) & (u < 0.96) & (v > 0.27) & (v < 0.42)
    mx = (u - 0.75) / 0.19
    my = (v - 0.345) / 0.062
    curve = -0.20 + 0.62 * mx * mx
    in_mouth = region_mouth & (np.abs(mx) < 0.86)
    taper = 0.20 * np.sqrt(np.clip(1.0 - (np.abs(mx) / 0.86) ** 2, 0.0, 1.0))
    line = in_mouth & (np.abs(my - curve) < taper * 1.15)
    # 嘴角上扬加深
    corner = in_mouth & (np.abs(np.abs(mx) - 0.80) < 0.07) & (np.abs(my - curve) < 0.16)
    upper_lip = in_mouth & (my > curve) & (my < curve + 0.45) & (np.abs(mx) < 0.60)
    lower_lip = in_mouth & (my < curve - 0.02) & (my > curve - 0.48 * np.sqrt(np.clip(1.0 - (np.abs(mx) / 0.62) ** 2, 0.0, 1.0))) & (np.abs(mx) < 0.62)
    base = np.where(upper_lip[..., None], _mix(base, np.array([0.870, 0.560, 0.565], dtype=np.float32), 0.55), base)
    base = np.where(lower_lip[..., None], _mix(base, np.array([0.930, 0.640, 0.630], dtype=np.float32), 0.62), base)
    # 下唇高光
    lip_hl = in_mouth & (np.abs(mx + 0.10) < 0.22) & (np.abs(my - curve + 0.28) < 0.07)
    base = np.where(lip_hl[..., None], np.array([0.995, 0.840, 0.820], dtype=np.float32), base)
    base = np.where(line[..., None], np.array([0.480, 0.180, 0.230], dtype=np.float32), base)
    rough = np.where(line, 0.32, rough)

    # --- 腮红（右下）：肤色底 + 柔和玫瑰红晕 ---
    region_blush = (u > 0.56) & (u < 0.94) & (v > 0.05) & (v < 0.22)
    cx = (u - 0.75) / 0.19
    cy = (v - 0.135) / 0.085
    blush_w = np.exp(-((cx / 0.85) ** 2 + (cy / 0.80) ** 2) * 2.2)
    base = _mix(base, np.array([0.985, 0.590, 0.575], dtype=np.float32), blush_w * 0.62)
    rough = np.where(region_blush, 0.52, rough)

    return np.clip(base, 0.0, 1.0), np.clip(emis, 0.0, 1.0), rough, metal, height


# ---------------------------------------------------------------------------
def _write_image(bpy, path, arr):
    """arr: (H, W, 3) 或 (H, W) ∈ [0,1]，行 0 = 图像底行（v=0）。"""
    if arr.ndim == 2:
        arr = np.stack([arr, arr, arr], axis=-1)
    h, w = arr.shape[:2]
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[..., :3] = np.clip(arr, 0.0, 1.0)
    name = os.path.splitext(os.path.basename(path))[0]
    existing = bpy.data.images.get(name)
    if existing is not None:
        bpy.data.images.remove(existing)
    img = bpy.data.images.new(name, w, h, alpha=False)
    img.pixels.foreach_set(rgba.ravel())
    img.filepath_raw = path
    img.file_format = "JPEG"
    img.save()
    bpy.data.images.remove(img)


def generate_textures(bpy, out_dir):
    """生成 7 材质 × (base / emissive / orm / normal) 贴图，返回 {key: {slot: path}}。"""
    os.makedirs(out_dir, exist_ok=True)
    generators = {
        "primary": _tex_primary,
        "secondary": _tex_secondary,
        "front": _tex_front,
        "back": _tex_back,
        "skin": _tex_skin,
        "hair": _tex_hair,
        "eye": _tex_eye,
    }
    paths = {}
    for key, fn in generators.items():
        base, emis, _rough, _metal, _height = fn(BASE_SIZE)
        # ORM / normal 用 512²（同一周期图案 / 图集重新生成，保证比例一致）
        _b2, _e2, rough, metal, height = fn(MATTE_SIZE)
        orm = np.stack([np.ones_like(rough), rough, metal], axis=-1)
        normal = _normal_from_height(height, strength=1.6)
        entry = {
            "base": os.path.join(out_dir, f"prism_{key}_base.jpg"),
            "emissive": os.path.join(out_dir, f"prism_{key}_emissive.jpg"),
            "orm": os.path.join(out_dir, f"prism_{key}_orm.jpg"),
            "normal": os.path.join(out_dir, f"prism_{key}_normal.jpg"),
        }
        _write_image(bpy, entry["base"], base)
        _write_image(bpy, entry["emissive"], emis)
        _write_image(bpy, entry["orm"], orm)
        _write_image(bpy, entry["normal"], normal)
        paths[key] = entry
    return paths


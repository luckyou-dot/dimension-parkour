"""
《折界跑酷 / Dimension Dash》角色外观建模 / 导出脚本（Blender 5.3）。

在 Blender 的脚本编辑器里打开本文件并运行（或通过 MCP for Blender 的 execute_blender_code、
或 `blender --background --python art-source/blender/build_characters.py` 执行）。
产物：public/assets/models/prism.glb（唯一外观「棱镜 · Prism」）。

2026-12-19 第十四版（按反馈「3D 视角下背臀位置看着很怪」）：
- **移除夹克后摆双燕尾**（两块垂在臀部的象牙白布片是 3D 追尾视角下「白尿布 / 露臀」观感的根源），背面衣摆在腰线干净收口；
- **裤腿外侧象牙白宽条改为前侧强调色细发光线**（宽度约减半、厚度 0.003），背面大腿不再出现浅色块，裤子整体读作深靛蓝。
- 其它不变：12 节点 / 高 1.88m / 居中偏移 0.0885 / 脚本 14292 三角面 / 7 材质 28 贴图。

2026-12-19 第十三版（按反馈「后背外挂有些怪、无灵动感，去掉外部配套」）：
- **移除背后披帛（prism_ribbon_l1/l2/r1/r2 共 4 个节点）**：删除 build_prism 中的披帛构建段、`Part.ribbon()` 与 `ribbon_rows()` 辅助函数及 RIBBON 系列常量；
  节点数 16 → 12（torso / head / arm_l,r / forearm_l,r / leg_l,r / shin_l,r / foot_l,r），居中偏移不变（0.0885），
  高 1.88m、脚本三方面 14380、check-assets 口径 3268、7 材质 28 贴图不变；背后仅保留双燕尾 + 单层棱晶小翼。
  同步移除 `PlayerView` 的 ribbon 绑骨字段 / `applyRibbonPose()` / 重挂层级，以及 `ProceduralCharacter` 兜底披帛节点与辅助函数。

2026-12-19 第十二版（P2 材质去塑料感与画风统一）：
- **去塑料感**：全部材质金属度大幅下调（primary 0→≤0.06、secondary 0→≤0.08、skin 0、hair 0→≤0.04、front 0.04~0.16、back 0.03~0.16），
  粗糙度整体提高（布料 0.66~0.86、头发 0.54+、皮肤/眼睛更哑光），PRISM 冰晶 / 披帛保留少量半透光泽；
  贴图加入**低频假 AO 斑驳**（布料 / 纸面自遮蔽感）与 `paper_grain()` 纸纤维颗粒法线（纵横纤维 + 颗粒），告别平涂塑料反光。
- **降饱和与纸雕画风统一**：primary 深靛蓝降饱和为偏灰蓝、V 形运动纹与滚边改为柔和莫兰迪青；secondary 钴蓝折线改为灰蓝、冰白滚边柔化；
  `PlayerView` 轮廓光整体压低（core 0.42 / wing 0.40 / primary 0.20 / secondary 0.16 / other 0.08），不再全身泛青。
- 几何无变化：高 1.88m / 14700 三角面 / 居中偏移 0.0885 / 7 材质 28 张贴图；预览 `.screenshots/char-v12/`。

2026-12-19 第十一版（P1 身体结构与衣服简化）：
- **身体结构**：上臂塑形为三角肌鼓点 → 肱二头微前鼓 → 肘部收细；前臂肘窄 → 前臂肌腹微鼓 → 腕收；袖口 / 腕环同步收细；
  肩片压扁变小（rz 0.025）贴合肩线；手掌略放大、四指加指节环并加长，拇指保持半握；大腿臀腿衔接收窄并向膝收细；
  小腿加膝部收窄 + 裤褶环 + 小腿肚曲线；腿外侧条纹随新裤型内收贴合；骨盆底环略放宽与大腿衔接。
- **衣服与信息量简化**：夹克前襟白色厚折边改为前侧强调色细滚边（发光细线）；立领降低减外翻；
  移除左侧垂坠腰饰与背翼下层（背后只留 1 层小翼 + 双燕尾 + 2 段披帛）；象牙白底色压到 0.935 / 0.815 并降滚边自发光（0.42），
  避免强光过曝又不过暗发灰。
- 结果：`prism.glb` 高 1.88m / 脚本 14700 三角面 / 居中偏移 0.0885（`ProceduralCharacter.PIVOTS` 同步为 0.089 / 0.077 / −0.023 / −0.071）；
  `check-assets.ts`：高 1.88m | 前侧 z 0.063 | 后侧 z -0.114 | 三角面 3340 | UV + 28 贴图内嵌；预览 `.screenshots/char-v11b/`。

2026-12-19 第十版（用户反馈「有些角色建模地方奇怪」→ 头发 + 脸深度重构）：
- **头发发片层方案**：去掉圆管尖刺 + 球体发帽，改为贴合头型的开脸发壳 `open_loft`（连续覆盖两侧 / 后脑 / 头顶，
  发丝纹理沿环向自然垂落）+ 头顶发量补充球；刘海 9 片更宽更薄（0.0055）的交叠发片（含 1 片顶前衔接片盖住发际）；
  头顶发旋 → 后脑 10 片薄长束（替代放射状尖刺）；鬓发更薄更贴；高马尾（主束 0.018 厚 + 两侧 + 后层）与呆毛保留。
- **脸部立体化**：脸型加颧骨 / 眉弓环并略收中庭；眼片内嵌进脸面（边缘沉入皮肤、弧面中部微凸）+ 新增**上眼睑 / 眉骨脊**
  皮肤薄片压住眼片上缘产生眼窝阴影；鼻子改为从眉间延伸的鼻梁（不再孤立水滴）；嘴加宽、唇线加粗更明显；腮红随新脸型内收；脖子略收细。

2026-12-19 第九版（用户反馈「效果可以，但还是存在着继续优化的空间」）：
- 精修：肩育克压扁（rz 0.032）减轻球状肩；头顶发束压低收窄使轮廓更利落；`prism_textures.py` 头发再压暗降光泽、
  虹膜纵向略收（iry 0.54）眼神更聚焦；运动鞋新增 2 道靛蓝鞋带横条；`PlayerView` 把 skin / hair / eye（`other`）
  的青色轮廓光 0.28 → 0.14（secondary 保持 0.28），避免肤色与发色被染绿。

2026-12-19 第八版（用户反馈「人物建模外观上还是可以提升 100 倍」）：
- **整体美术升级（象牙白折纸机能外套 + 深靛蓝拼袖 / 束脚裤 + 动漫风五官 + 层次长发）**：
  - **配色重设计**：`secondary` 改为象牙白折纸机能面料（折纸切面明暗 + 钴蓝细折线 + 青色微滚边），用于开襟短夹克
    （`open_loft` 前襟 V 形敞开 + 门襟折边 + 低立领 + 颈后垂帽 + 后摆双燕尾）、肩育克、罗纹袖口 / 裤口、手套背与运动鞋面；
    `primary` 改为深靛蓝斜纹机能布（细弱 V 形运动纹 + 拼缝车线），用于内搭 / 长裤 / 拼袖 / 腰带 / 鞋头鞋跟鞋底 / 手套；
    在暖色纸雕白昼场景中明暗与冷暖对比更强，远景剪影更清晰。
  - **人脸 v8（动漫少年）**：脸型改尖下颌 + 下颌前突更有轮廓；眼睛放大为杏眼（`prism_eye` 重绘：大青蓝渐变虹膜 + 放射纹理 +
    双高光 + 粗上睫毛与眼角上挑 + 下眼线 + 双眼皮褶 + 上眼睑投影 + 杏眼开口外的皮肤底色融合），弧眉加粗，唇形带下唇高光，
    新增腮红卡片；鼻梁鼻尖缩小更自然。
  - **头发 v8**：8 片更宽更薄的交叠刘海（偏分斜扫、露出眉眼）、鬓发、平滑羽状头顶 / 后脑层次发束、高马尾（主束 + 两侧 + 后层）、
    呆毛；发丝贴图降低对比与光泽（发丝频率 18、rough 0.44、metal 0.06、更蓝紫的发色 + 冰青发梢），去除「塑料管 / 条纹头盔」感；
    发圈晶饰 + 左右棱晶发夹。
  - **服装 / 鞋 / 手**：拼袖窄肩 + 象牙白肩育克消除泡泡肩；夹克袖外侧象牙白运动条 + 青色发光滚边；瑞士蓝手套背 + 手背晶标；
    运动鞋重塑（象牙白鞋面 + 靛蓝鞋头 / 鞋跟包片 / 橡胶鞋底 + 鞋舌光条 + 鞋侧发光标）；披帛第二段加长到 0.50m。
- **关节链仍为 16 节点**（同名同枢轴，仅居中偏移 z = 0.0865 ≈ 0.087，`ProceduralCharacter.PIVOTS` 已同步），
  高 1.88m、脚本 `loop_triangles` 13336、7 材质 × 4 = 28 张内嵌贴图（`prism_textures.py` 全部重绘）。
- 以下为第七版记录（造型已由第八版替代，节点 / 贴图管线沿用）：
- **人物化重塑（棱镜跑者 · Prism）**：
  - **人脸（皮肤材质）**：脸型放样（下巴 → 下颌 → 脸颊 → 额头 → 颅顶）+ 鼻子 + 耳朵；眼睛 / 眉毛 / 嘴用
    `prism_eye` 面部细节图集（眼白 + 青蓝虹膜 + 瞳孔 + 高光 + 睫毛 / 深靛蓝眉 / 微笑唇线）贴在弯曲面片 `card()` 上；
  - **头发（hair 材质：深靛蓝发丝 + 冰青高光 + 发梢渐亮）**：发顶 / 后脑发量 + 7 片交叠尖束刘海 + 鬓发 +
    头顶 / 后脑刺猬发束 + 高马尾（发束 + 两侧发丝）+ 呆毛 + 发圈 / 侧发夹晶饰（front accent）；
  - **衣服**：深墨青运动内搭 + 束脚长裤（primary，布料缝线 / 青色滚边 / 棱镜暗纹）；宝蓝短款运动夹克
    （立领 + 颈后垂帽 + 前襟发光拉链 + 胸口棱镜徽章 + 后摆双燕尾 + 左侧垂坠腰饰）+ 腰带 / 腰扣 + 夹克袖 +
    露指手套 + 发光腕环 + 运动鞋（副色 / 强调色）；袖外侧与裤腿外侧发光 / 白色运动条纹；
  - **手**：掌心朝内的手掌 + 四指（前后排列、向掌心微屈的半握拳）+ 拇指（皮肤）；
  - **背部**：2 层 × 左右棱晶翼饰 + 保留 2 段式披帛（后侧强调色，深蓝 → 青 → 冰白 → 尾端彩虹）。
- **完整关节链仍为 16 个节点（平铺在场景根下，节点只有平移 = 关节枢轴、无旋转 / 缩放）**：
    prism_torso / prism_head / prism_arm_l,r / prism_forearm_l,r / prism_leg_l,r / prism_shin_l,r / prism_foot_l,r /
    prism_ribbon_l1,l2,r1,r2（内容随人物化造型更新，节点名 / 枢轴约定不变；高 1.87m、脚底 y = 0）。
- **贴图（UV + 7 材质 × 4 = 28 张内嵌贴图）**：见 `prism_textures.py`，新增 skin / hair / eye 三套；
  baseColor 1024² / emissive 1024² / ORM 512²（G 粗糙度、B 金属度）/ normal 512² JPEG 全部打包进 GLB；
  PlayerView 按材质名识别核心 / 棱翼做自发光呼吸与受击闪红（skin / hair / eye 归 other，仅轮廓光）。
- 约定：1 unit = 1 m；脚底 y = 0；水平居中（x / z 包围盒中点 ≈ 0）；面朝 +Z（Blender −Y）；
  无 root motion（不导出动画 / 骨骼）；高度约 1.87m。
- 材质名约定（check-assets.ts 朝向校验用）：`prism_front_accent`（拉链 / 胸徽 / 腰扣 / 发饰 / 腕环 / 鞋标）在 +Z 侧，
  `prism_back_accent`（背棱翼 / 披帛）在 −Z 侧；其余（primary / secondary / skin / hair / eye）为中性名。
"""
import math
import os
import shutil
import sys
import tempfile
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
import importlib  # noqa: E402

import prism_textures  # noqa: E402

# 在已打开的 Blender 会话里反复执行本脚本（MCP / 脚本编辑器）时，确保 prism_textures 也是最新代码
importlib.reload(prism_textures)
generate_textures = prism_textures.generate_textures

OUT_DIR = os.path.normpath(os.path.join(HERE, "..", "..", "public", "assets", "models"))
MODEL_ID = "prism"

# 调色板（前 4 色与 src/gameplay/appearances.json 一致；skin / hair / eye 为 v7 人物化新增）
COLORS = {
    "primary": "#37f5d4",
    "secondary": "#2f7dff",
    "front": "#e8fffb",
    "back": "#e8fffb",
    "skin": "#f1c6a5",
    "hair": "#0d1a3a",
    "eye": "#37f5d4",
}
# glTF emissive 强度：贴图自带亮度，这里统一 1.0（运行时 PlayerView 再做呼吸 / 受击调制）
EMISSION = {
    "primary": 1.0,
    "secondary": 1.0,
    "front": 1.0,
    "back": 1.0,
    "skin": 1.0,
    "hair": 1.0,
    "eye": 1.0,
}
MATERIAL_NAME = {
    "primary": "prism_primary",
    "secondary": "prism_secondary",
    "front": "prism_front_accent",
    "back": "prism_back_accent",
    "skin": "prism_skin",
    "hair": "prism_hair",
    "eye": "prism_eye",
}
MATERIAL_KEYS = ("primary", "secondary", "front", "back", "skin", "hair", "eye")

# 关节枢轴（Blender 世界坐标：x 左右、y 前后（-y 朝前）、z 向上）
PIVOT_TORSO = (0.0, 0.0, 0.94)
PIVOT_HEAD = (0.0, 0.0, 1.52)
SHOULDER_X = 0.195
SHOULDER_Z = 1.43
ELBOW_Z = 1.16
HIP_X = 0.095
HIP_Z = 0.94
KNEE_Z = 0.52
ANKLE_Y = 0.012
ANKLE_Z = 0.135


def hex_to_rgba(hex_color):
    value = hex_color.lstrip("#")
    return (
        int(value[0:2], 16) / 255.0,
        int(value[2:4], 16) / 255.0,
        int(value[4:6], 16) / 255.0,
        1.0,
    )


def make_material(key, tex):
    """带贴图的 PBR 材质：baseColor（sRGB）+ emissive（sRGB）+ ORM（G 粗糙度 / B 金属度）+ normal。
    glTF 导出后对应 baseColorTexture / emissiveTexture / metallicRoughnessTexture / normalTexture。"""
    name = MATERIAL_NAME[key]
    existing = bpy.data.materials.get(name)
    if existing is not None:
        bpy.data.materials.remove(existing)
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nodes = nt.nodes
    links = nt.links
    nodes.clear()
    out = nodes.new("ShaderNodeOutputMaterial")
    out.location = (620, 0)
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (260, 0)
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    def tex_node(slot, y, non_color=False):
        image = bpy.data.images.load(tex[slot], check_existing=False)
        image.colorspace_settings.name = "Non-Color" if non_color else "sRGB"
        node = nodes.new("ShaderNodeTexImage")
        node.image = image
        node.interpolation = "Linear"
        node.location = (-460, y)
        return node

    base = tex_node("base", 360)
    links.new(base.outputs["Color"], bsdf.inputs["Base Color"])

    emis = tex_node("emissive", 90)
    links.new(emis.outputs["Color"], bsdf.inputs["Emission Color"])
    bsdf.inputs["Emission Strength"].default_value = EMISSION[key]

    orm = tex_node("orm", -180, non_color=True)
    sep = nodes.new("ShaderNodeSeparateColor")
    sep.location = (-120, -180)
    links.new(orm.outputs["Color"], sep.inputs["Color"])
    links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])

    nrm_tex = tex_node("normal", -450, non_color=True)
    nrm = nodes.new("ShaderNodeNormalMap")
    nrm.location = (-120, -450)
    links.new(nrm_tex.outputs["Color"], nrm.inputs["Color"])
    links.new(nrm.outputs["Normal"], bsdf.inputs["Normal"])

    color = hex_to_rgba(COLORS[key])
    mat.diffuse_color = color
    mat.metallic = 0.10
    mat.roughness = 0.42
    # 披帛 / 面罩是薄片曲面，需要双面（Blender 默认 use_backface_culling=False → glTF doubleSided）
    mat.use_backface_culling = False
    return mat


def _catmull(p0, p1, p2, p3, t):
    t2 = t * t
    t3 = t2 * t
    return 0.5 * (
        2.0 * p1
        + (-p0 + p2) * t
        + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
        + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
    )


def pad_ring(ring):
    """ring = (z, rx, ry[, cx, cy[, front_dip, back_dip]]) → 7 元组。"""
    z, rx, ry = ring[0], ring[1], ring[2]
    cx = ring[3] if len(ring) > 3 else 0.0
    cy = ring[4] if len(ring) > 4 else 0.0
    fd = ring[5] if len(ring) > 5 else 0.0
    bd = ring[6] if len(ring) > 6 else 0.0
    return (z, rx, ry, cx, cy, fd, bd)


def smooth_rings(rings, steps):
    """用 Catmull-Rom 对控制环做细分（steps ≥ 1；steps = 1 原样返回），得到更顺滑的放样轮廓。"""
    padded = [pad_ring(r) for r in rings]
    if steps <= 1 or len(padded) < 3:
        return padded
    out = []
    n = len(padded)
    for i in range(n - 1):
        p0 = padded[max(0, i - 1)]
        p1 = padded[i]
        p2 = padded[i + 1]
        p3 = padded[min(n - 1, i + 2)]
        for k in range(steps):
            t = k / steps
            out.append(tuple(_catmull(p0[c], p1[c], p2[c], p3[c], t) for c in range(7)))
    out.append(padded[-1])
    return out


# ---------------------------------------------------------------------------
# 几何辅助：所有顶点在「部件本地坐标」中生成（原点 = 部件枢轴），
# 每个面写入材质槽下标与 smooth 标记，最后生成一个多材质网格对象。
# ---------------------------------------------------------------------------
class Part:
    def __init__(self, name, pivot):
        self.name = name
        self.pivot = pivot
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new("UVMap")
        self.slots = []

    def slot(self, key):
        name = MATERIAL_NAME[key]
        if name not in self.slots:
            self.slots.append(name)
        return self.slots.index(name)

    def _finish_face(self, verts, mat_index, smooth, uvs=None):
        try:
            face = self.bm.faces.new(verts)
        except ValueError:
            return None
        face.material_index = mat_index
        face.smooth = smooth
        if uvs is not None:
            for loop, uv in zip(face.loops, uvs):
                loop[self.uv].uv = uv
        return face

    def loft(
        self,
        key,
        rings,
        sides=18,
        phase=0.0,
        twist=0.0,
        cap_start=True,
        cap_end=True,
        smooth=True,
        subdiv=2,
        power=2.0,
        u_repeat=2.0,
        v_scale=3.0,
    ):
        """多段放样：rings = [(z, rx, ry[, cx, cy[, front_dip, back_dip]]), ...]。
        UV：u = 环向角度占比 × u_repeat（无缝平铺），v = 局部 z × v_scale（米 → 平铺次数）。
        subdiv：Catmull-Rom 细分倍数；power：截面超椭圆指数（2 = 椭圆，>2 更方 / 更硬朗）。
        front_dip / back_dip 让该环的前 / 后中心沿 -z 下沉（做 V 形下摆 / 弧形领口；front = Blender -y）。
        smooth=False + 低 sides = 棱角分明的硬折面。"""
        mat = self.slot(key)
        bm = self.bm
        loops = []
        ring_v = []
        cap_uvs = []
        for z, rx, ry, cx, cy, fd, bd in smooth_rings(rings, subdiv):
            rx = max(rx, 1e-4)
            ry = max(ry, 1e-4)
            ring_verts = []
            cap_uv = []
            for i in range(sides):
                angle = phase + (i / sides) * math.tau
                ca = math.cos(angle)
                sa = math.sin(angle)
                if power != 2.0:
                    ca = math.copysign(abs(ca) ** (2.0 / power), ca)
                    sa = math.copysign(abs(sa) ** (2.0 / power), sa)
                dz = 0.0
                if fd != 0.0:
                    dz -= fd * (max(0.0, -sa) ** 2.2)
                if bd != 0.0:
                    dz -= bd * (max(0.0, sa) ** 2.2)
                ring_verts.append(bm.verts.new((cx + rx * ca, cy + ry * sa, z + dz)))
                cap_uv.append(((ca + 1.0) * 0.5 * u_repeat, (sa + 1.0) * 0.5))
            loops.append(ring_verts)
            ring_v.append(z * v_scale)
            cap_uvs.append(cap_uv)
        for r in range(len(loops) - 1):
            lower = loops[r]
            upper = loops[r + 1]
            v0 = ring_v[r]
            v1 = ring_v[r + 1]
            for i in range(sides):
                j = (i + 1) % sides
                u_i = (i / sides) * u_repeat
                u_j = ((i + 1) / sides) * u_repeat
                self._finish_face(
                    (lower[i], lower[j], upper[j], upper[i]),
                    mat,
                    smooth,
                    [(u_i, v0), (u_j, v0), (u_j, v1), (u_i, v1)],
                )
        if cap_start:
            self._finish_face(
                list(reversed(loops[0])), mat, smooth, list(reversed(cap_uvs[0]))
            )
        if cap_end:
            self._finish_face(loops[-1], mat, smooth, cap_uvs[-1])

    def open_loft(
        self,
        key,
        rings,
        sides=20,
        smooth=True,
        subdiv=2,
        power=2.0,
        u_repeat=2.0,
        v_scale=3.0,
    ):
        """开襟壳面放样（open-front shell）：rings = [(z, rx, ry, cx, cy, gap), ...]，
        gap 为该环前开口的半角（弧度，0 = 闭合；前中心 = -Y）。从前方开口边缘出发绕后背一圈，
        用于敞开的外套 / 立领（材质双面）。u = 沿开口周长占比 × u_repeat，v = 局部 z × v_scale。"""
        mat = self.slot(key)
        bm = self.bm

        def smooth6(rows, steps):
            padded = []
            for r in rows:
                z, rx, ry = r[0], r[1], r[2]
                cx = r[3] if len(r) > 3 else 0.0
                cy = r[4] if len(r) > 4 else 0.0
                gap = r[5] if len(r) > 5 else 0.0
                padded.append((z, rx, ry, cx, cy, gap))
            if steps <= 1 or len(padded) < 3:
                return padded
            out = []
            n = len(padded)
            for i in range(n - 1):
                p0 = padded[max(0, i - 1)]
                p1 = padded[i]
                p2 = padded[i + 1]
                p3 = padded[min(n - 1, i + 2)]
                for k in range(steps):
                    t = k / steps
                    out.append(tuple(_catmull(p0[c], p1[c], p2[c], p3[c], t) for c in range(6)))
            out.append(padded[-1])
            return out

        rows = smooth6(rings, subdiv)
        grid = []
        row_v = []
        for z, rx, ry, cx, cy, gap in rows:
            rx = max(rx, 1e-4)
            ry = max(ry, 1e-4)
            gap = max(0.0, min(1.45, gap))
            start = -math.pi / 2 + gap
            end = 1.5 * math.pi - gap
            line = []
            for i in range(sides + 1):
                angle = start + (end - start) * (i / sides)
                ca = math.cos(angle)
                sa = math.sin(angle)
                if power != 2.0:
                    ca = math.copysign(abs(ca) ** (2.0 / power), ca)
                    sa = math.copysign(abs(sa) ** (2.0 / power), sa)
                line.append(bm.verts.new((cx + rx * ca, cy + ry * sa, z)))
            grid.append(line)
            row_v.append(z * v_scale)
        for r in range(len(grid) - 1):
            for i in range(sides):
                u0 = (i / sides) * u_repeat
                u1 = ((i + 1) / sides) * u_repeat
                self._finish_face(
                    (grid[r][i], grid[r][i + 1], grid[r + 1][i + 1], grid[r + 1][i]),
                    mat,
                    smooth,
                    [(u0, row_v[r]), (u1, row_v[r]), (u1, row_v[r + 1]), (u0, row_v[r + 1])],
                )

    def sphere(self, key, center, rx, ry, rz, sides=16, stacks=10, smooth=True, u_repeat=2.0):
        """椭球（拇指 / 关节过渡等有机曲面）；UV：环向 × 纬度。"""
        mat = self.slot(key)
        bm = self.bm
        cx, cy, cz = center
        rings = []
        for j in range(1, stacks):
            lat = -math.pi / 2 + (j / stacks) * math.pi
            r = math.cos(lat)
            z = math.sin(lat)
            ring = []
            for i in range(sides):
                angle = (i / sides) * math.tau
                ring.append(
                    bm.verts.new(
                        (cx + rx * r * math.cos(angle), cy + ry * r * math.sin(angle), cz + rz * z)
                    )
                )
            rings.append(ring)
        bottom = bm.verts.new((cx, cy, cz - rz))
        top = bm.verts.new((cx, cy, cz + rz))
        first = rings[0]
        v_first = 1.0 / stacks
        for i in range(sides):
            j = (i + 1) % sides
            u_i = (i / sides) * u_repeat
            u_j = ((i + 1) / sides) * u_repeat
            self._finish_face(
                (bottom, first[j], first[i]),
                mat,
                smooth,
                [((u_i + u_j) * 0.5, 0.0), (u_j, v_first), (u_i, v_first)],
            )
        for k in range(len(rings) - 1):
            lower = rings[k]
            upper = rings[k + 1]
            v0 = (k + 1) / stacks
            v1 = (k + 2) / stacks
            for i in range(sides):
                j = (i + 1) % sides
                u_i = (i / sides) * u_repeat
                u_j = ((i + 1) / sides) * u_repeat
                self._finish_face(
                    (lower[i], lower[j], upper[j], upper[i]),
                    mat,
                    smooth,
                    [(u_i, v0), (u_j, v0), (u_j, v1), (u_i, v1)],
                )
        last = rings[-1]
        v_last = (stacks - 1) / stacks
        for i in range(sides):
            j = (i + 1) % sides
            u_i = (i / sides) * u_repeat
            u_j = ((i + 1) / sides) * u_repeat
            self._finish_face(
                (top, last[i], last[j]),
                mat,
                smooth,
                [((u_i + u_j) * 0.5, 1.0), (u_i, v_last), (u_j, v_last)],
            )

    def octa(self, key, center, rx, ry, rz, rot=(0.0, 0.0, 0.0), smooth=False):
        """八面体晶饰：rx/ry/rz 为各轴半长，可绕中心旋转（宝石默认硬折面）。
        UV：按切面法向投影并加切面偏移，让每块切面取到不同的色散纹理。"""
        mat = self.slot(key)
        bm = self.bm
        matrix = Matrix.Translation(Vector(center)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
        local = [
            (1.0, 0.0, 0.0),
            (-1.0, 0.0, 0.0),
            (0.0, 1.0, 0.0),
            (0.0, -1.0, 0.0),
            (0.0, 0.0, 1.0),
            (0.0, 0.0, -1.0),
        ]
        v = [
            bm.verts.new(matrix @ Vector((p[0] * rx, p[1] * ry, p[2] * rz))) for p in local
        ]
        indexed = [
            (4, 0, 2),
            (4, 2, 1),
            (4, 1, 3),
            (4, 3, 0),
            (5, 2, 0),
            (5, 1, 2),
            (5, 3, 1),
            (5, 0, 3),
        ]
        for face_idx, face in enumerate(indexed):
            uvs = []
            for vi in face:
                lp = local[vi]
                uvs.append(
                    (
                        0.5 + 0.5 * lp[0] + 0.13 * face_idx,
                        0.5 + 0.5 * lp[2] + 0.07 * face_idx,
                    )
                )
            self._finish_face((v[face[0]], v[face[1]], v[face[2]]), mat, smooth, uvs)

    def blade(self, key, spine, widths, thickness, smooth=False, flat_axis=(1.0, 0.0, 0.0)):
        """扁平棱片 / 羽片 / 衣摆：沿脊线 spine（(x, y, z) 列表）铺出菱形截面。
        flat_axis 为「薄」的方向（默认 X：羽片宽面朝前后；衣摆 / 肩饰可传 Y：宽面横向展开）。
        UV：u = 菱形截面周长（左→上→右→下），v = 沿脊长度归一化（0 根 → 1 尖）。"""
        mat = self.slot(key)
        bm = self.bm
        pts = [Vector(p) for p in spine]
        n = len(pts)
        if n < 2:
            return
        axis = Vector(flat_axis).normalized()
        sections = []
        for i in range(n):
            if i == 0:
                tangent = pts[1] - pts[0]
            elif i == n - 1:
                tangent = pts[-1] - pts[-2]
            else:
                tangent = pts[i + 1] - pts[i - 1]
            tangent.normalize()
            side_vec = tangent.cross(axis)
            if side_vec.length < 1e-4:
                side_vec = Vector((0.0, 1.0, 0.0))
            side_vec.normalize()
            w = widths[i] if isinstance(widths, (list, tuple)) else widths
            c = pts[i]
            v_left = bm.verts.new(c + side_vec * w)
            v_top = bm.verts.new(c + axis * thickness)
            v_right = bm.verts.new(c - side_vec * w)
            v_bot = bm.verts.new(c - axis * thickness)
            sections.append((v_left, v_top, v_right, v_bot))
        lengths = [0.0]
        for k in range(1, n):
            lengths.append(lengths[-1] + (pts[k] - pts[k - 1]).length)
        total = max(lengths[-1], 1e-5)
        perim = [0.0, 0.25, 0.5, 0.75, 1.0]
        for k in range(n - 1):
            a = sections[k]
            b = sections[k + 1]
            v0 = lengths[k] / total
            v1 = lengths[k + 1] / total
            for c in range(4):
                d = (c + 1) % 4
                self._finish_face(
                    (a[c], a[d], b[d], b[c]),
                    mat,
                    smooth,
                    [(perim[c], v0), (perim[d], v0), (perim[d], v1), (perim[c], v1)],
                )
        cap_uv = [(0.0, 0.5), (0.5, 1.0), (1.0, 0.5), (0.5, 0.0)]
        self._finish_face(
            (sections[0][0], sections[0][3], sections[0][2], sections[0][1]),
            mat,
            smooth,
            [cap_uv[0], cap_uv[3], cap_uv[2], cap_uv[1]],
        )
        self._finish_face(
            (sections[-1][0], sections[-1][1], sections[-1][2], sections[-1][3]),
            mat,
            smooth,
            cap_uv,
        )

    def visor(self, key, center, rx, ry, half_angle=1.08, half_height=0.032, cols=16, rows=5, smooth=True, v_dip=0.0):
        """贴合头盔前部的弧面护目镜（单层曲面，双面材质）：u 方向绕前脸 ±half_angle，
        v 方向上下 ±half_height，两端收尖并微微下压；v_dip > 0 时两端下压成 V 形折线。
        UV：u 横向 / v 纵向归一化。front = Blender -y。"""
        mat = self.slot(key)
        bm = self.bm
        cx, cy, cz = center
        grid = []
        for r in range(rows + 1):
            v = -1.0 + 2.0 * r / rows
            row = []
            for c in range(cols + 1):
                u = -1.0 + 2.0 * c / cols
                phi = u * half_angle
                shape = max(0.0, 1.0 - u * u)
                half_h = half_height * (shape ** 0.55)
                z = cz + v * half_h - 0.010 * (u * u) - v_dip * abs(u)
                bulge = 1.0 + 0.03 * (1.0 - v * v) * shape
                x = cx + rx * math.sin(phi) * bulge
                y = cy - ry * math.cos(phi) * bulge
                row.append(bm.verts.new((x, y, z)))
            grid.append(row)
        for r in range(rows):
            for c in range(cols):
                u0 = c / cols
                u1 = (c + 1) / cols
                v0 = r / rows
                v1 = (r + 1) / rows
                self._finish_face(
                    (grid[r][c], grid[r][c + 1], grid[r + 1][c + 1], grid[r + 1][c]),
                    mat,
                    smooth,
                    [(u0, v0), (u1, v0), (u1, v1), (u0, v1)],
                )

    def card(self, key, center, half_w, half_h, rot=(0.0, 0.0, 0.0), uv_rect=(0.0, 0.0, 1.0, 1.0), bulge=0.0, cols=4, rows=4, smooth=True):
        """弯曲面片（眼睛 / 眉毛 / 嘴等面部细节）：朝 -Y 放置的 cols×rows 网格，
        中心略向前鼓起 bulge；uv_rect = (u0, v0, u1, v1) 映射到贴图图集。"""
        mat = self.slot(key)
        bm = self.bm
        matrix = Matrix.Translation(Vector(center)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
        u0, v0, u1, v1 = uv_rect
        grid = []
        for r in range(rows + 1):
            b = -1.0 + 2.0 * r / rows
            row = []
            for c in range(cols + 1):
                a = -1.0 + 2.0 * c / cols
                lx = a * half_w
                lz = b * half_h
                ly = -bulge * (1.0 - a * a) * (1.0 - b * b)
                row.append(bm.verts.new(matrix @ Vector((lx, ly, lz))))
            grid.append(row)
        for r in range(rows):
            for c in range(cols):
                ua = u0 + (c / cols) * (u1 - u0)
                ub = u0 + ((c + 1) / cols) * (u1 - u0)
                va = v0 + (r / rows) * (v1 - v0)
                vb = v0 + ((r + 1) / rows) * (v1 - v0)
                self._finish_face(
                    (grid[r][c], grid[r][c + 1], grid[r + 1][c + 1], grid[r + 1][c]),
                    mat,
                    smooth,
                    [(ua, va), (ub, va), (ub, vb), (ua, vb)],
                )

    def build(self):
        """生成 Mesh + Object（原点放在枢轴；本地顶点保持相对枢轴）。"""
        bmesh.ops.recalc_face_normals(self.bm, faces=list(self.bm.faces))
        mesh = bpy.data.meshes.new(f"{self.name}_mesh")
        self.bm.to_mesh(mesh)
        self.bm.free()
        for mat_name in self.slots:
            mesh.materials.append(bpy.data.materials[mat_name])
        obj = bpy.data.objects.new(self.name, mesh)
        obj.location = Vector(self.pivot)
        bpy.context.scene.collection.objects.link(obj)
        obj["part"] = self.name
        return obj


def _smoothstep(x):
    t = max(0.0, min(1.0, x))
    return t * t * (3.0 - 2.0 * t)


# ---------------------------------------------------------------------------
# 棱镜 Prism v5：有机流线跑者 + 羽饰 / 披帛 + 16 节点关节链（含踝关节）
# ---------------------------------------------------------------------------
def build_prism():
    """v8 棱镜人类跑者：象牙白折纸机能夹克 + 深靛蓝束脚裤 + 动漫风五官与层次长发 + 运动鞋 / 棱晶翼饰 / 披帛。"""
    parts = []

    # ================= 躯干（枢轴：髋部 z 0.94）=================
    torso = Part("prism_torso", PIVOT_TORSO)
    # 内搭上衣 + 骨盆（主色：深靛蓝机能布料）
    torso.loft(
        "primary",
        [
            (-0.098, 0.104, 0.080, 0.0, 0.004),
            (-0.052, 0.126, 0.090, 0.0, 0.004),
            (0.000, 0.127, 0.091, 0.0, 0.002),
            (0.062, 0.110, 0.079, 0.0, 0.000),
            (0.130, 0.103, 0.076, 0.0, -0.004),
            (0.210, 0.121, 0.086, 0.0, -0.008),
            (0.300, 0.149, 0.098, 0.0, -0.010),
            (0.380, 0.169, 0.104, 0.0, -0.008),
            (0.450, 0.176, 0.100, 0.0, -0.002),
            (0.505, 0.146, 0.090, 0.0, 0.002),
            (0.550, 0.094, 0.076, 0.0, 0.006),
            (0.590, 0.056, 0.052, 0.0, 0.010),
        ],
        sides=22,
        subdiv=2,
        smooth=True,
        power=2.15,
        u_repeat=2.0,
        v_scale=3.2,
    )
    # 象牙白短款开襟机能夹克（副色，前襟 V 形敞开露出内搭与拉链）
    torso.open_loft(
        "secondary",
        [
            (0.055, 0.136, 0.098, 0.0, 0.000, 0.10),
            (0.105, 0.130, 0.094, 0.0, 0.000, 0.10),
            (0.165, 0.126, 0.093, 0.0, -0.002, 0.14),
            (0.255, 0.143, 0.101, 0.0, -0.006, 0.21),
            (0.345, 0.168, 0.111, 0.0, -0.010, 0.30),
            (0.425, 0.186, 0.117, 0.0, -0.008, 0.42),
            (0.472, 0.191, 0.112, 0.0, -0.004, 0.52),
            (0.516, 0.170, 0.099, 0.0, 0.002, 0.60),
            (0.548, 0.118, 0.085, 0.0, 0.008, 0.66),
        ],
        sides=28,
        smooth=True,
        subdiv=2,
        power=2.2,
        u_repeat=2.0,
        v_scale=3.0,
    )
    # 夹克前襟滚边（前侧强调色细光条，取代厚重白色折边）
    for sd in (-1.0, 1.0):
        torso.blade(
            "front",
            [
                (sd * 0.050, -0.080, 0.520),
                (sd * 0.067, -0.110, 0.440),
                (sd * 0.079, -0.114, 0.330),
                (sd * 0.069, -0.098, 0.220),
                (sd * 0.057, -0.094, 0.110),
                (sd * 0.053, -0.092, 0.060),
            ],
            widths=[0.0040, 0.0050, 0.0052, 0.0048, 0.0040, 0.0030],
            thickness=0.0030,
            smooth=True,
            flat_axis=(0.0, 1.0, 0.0),
        )
    # 立领（象牙白，前方大开口）
    torso.open_loft(
        "secondary",
        [
            (0.542, 0.104, 0.086, 0.0, 0.006, 0.78),
            (0.566, 0.095, 0.083, 0.0, 0.008, 0.80),
            (0.586, 0.102, 0.090, 0.0, 0.014, 0.86),
        ],
        sides=18,
        smooth=True,
        subdiv=2,
        power=2.1,
        u_repeat=2.0,
        v_scale=3.0,
    )
    # 颈后垂帽（象牙白）
    torso.sphere("secondary", (0.0, 0.102, 0.552), 0.092, 0.048, 0.064, sides=16, stacks=8)
    torso.blade(
        "secondary",
        [
            (0.0, 0.108, 0.590),
            (0.0, 0.140, 0.530),
            (0.0, 0.150, 0.450),
            (0.0, 0.140, 0.380),
        ],
        widths=[0.052, 0.060, 0.050, 0.012],
        thickness=0.008,
        smooth=True,
        flat_axis=(1.0, 0.0, 0.0),
    )
    # 内搭前襟拉链光条（前侧强调色）
    torso.blade(
        "front",
        [
            (0.0, -0.090, 0.520),
            (0.0, -0.112, 0.450),
            (0.0, -0.122, 0.390),
            (0.0, -0.114, 0.320),
            (0.0, -0.100, 0.230),
            (0.0, -0.092, 0.140),
            (0.0, -0.092, 0.085),
        ],
        widths=[0.005, 0.007, 0.008, 0.008, 0.007, 0.006, 0.005],
        thickness=0.005,
        smooth=True,
        flat_axis=(0.0, 1.0, 0.0),
    )
    # 胸口棱镜徽章 + 领口小晶（前侧强调色）
    torso.octa("front", (0.0, -0.124, 0.398), 0.025, 0.014, 0.033)
    torso.octa("front", (0.0, -0.090, 0.528), 0.013, 0.009, 0.019)
    # 腰带 / 腰封（主色）+ 腰扣晶（前侧强调色）
    torso.loft(
        "primary",
        [
            (0.022, 0.128, 0.092, 0.0, 0.000),
            (0.052, 0.134, 0.096, 0.0, 0.000),
            (0.082, 0.128, 0.092, 0.0, 0.000),
        ],
        sides=20,
        subdiv=1,
        smooth=True,
        power=2.15,
        u_repeat=2.0,
        v_scale=3.0,
    )
    torso.octa("front", (0.0, -0.102, 0.052), 0.020, 0.012, 0.022)
    # （v14：移除夹克后摆双燕尾，背面衣摆在腰线干净收口，不再有垂在臀部的浅色布片）
    # 背后棱晶翼饰（后侧强调色，只留 1 层 × 左右，后掠更简洁）
    for sd in (-1.0, 1.0):
        torso.blade(
            "back",
            [
                (sd * 0.030, 0.102, 0.448),
                (sd * 0.078, 0.164, 0.516),
                (sd * 0.126, 0.232, 0.560),
                (sd * 0.172, 0.294, 0.580),
                (sd * 0.214, 0.348, 0.580),
            ],
            widths=[0.028, 0.032, 0.026, 0.016, 0.003],
            thickness=0.011,
            smooth=False,
            flat_axis=(0.0, 1.0, 0.0),
        )
    parts.append(torso)

    # ================= 头部（枢轴：颈顶 z 1.52）=================
    head = Part("prism_head", PIVOT_HEAD)
    # 脖子（皮肤，略收细）
    head.loft(
        "skin",
        [
            (-0.032, 0.040, 0.042, 0.0, 0.006),
            (0.018, 0.035, 0.037, 0.0, 0.007),
            (0.050, 0.039, 0.041, 0.0, 0.005),
        ],
        sides=16,
        subdiv=2,
        smooth=True,
        power=2.0,
        u_repeat=1.0,
        v_scale=3.0,
    )
    # 动漫少年脸型（皮肤，v10 立体化）：尖下颌 → 下颌角 → 颧骨 → 眼线 → 眉弓 → 额头 → 颅顶
    head.loft(
        "skin",
        [
            (0.014, 0.024, 0.030, 0.0, -0.020),
            (0.030, 0.048, 0.060, 0.0, -0.018),
            (0.056, 0.070, 0.082, 0.0, -0.012),
            (0.088, 0.080, 0.093, 0.0, -0.004),
            (0.118, 0.085, 0.097, 0.0, 0.000),
            (0.148, 0.088, 0.100, 0.0, 0.002),
            (0.174, 0.090, 0.101, 0.0, 0.004),
            (0.202, 0.085, 0.096, 0.0, 0.008),
            (0.232, 0.066, 0.076, 0.0, 0.012),
            (0.252, 0.038, 0.046, 0.0, 0.016),
            (0.264, 0.014, 0.018, 0.0, 0.018),
        ],
        sides=24,
        subdiv=2,
        smooth=True,
        power=2.1,
        u_repeat=1.0,
        v_scale=3.0,
    )
    # 鼻子（皮肤，v10：鼻梁从眉间延伸 → 鼻尖，不再是孤立水滴）
    head.loft(
        "skin",
        [
            (0.152, 0.0050, 0.0050, 0.0, -0.0920),
            (0.132, 0.0062, 0.0075, 0.0, -0.0968),
            (0.114, 0.0080, 0.0108, 0.0, -0.1010),
            (0.100, 0.0105, 0.0120, 0.0, -0.1040),
            (0.092, 0.0078, 0.0080, 0.0, -0.0992),
        ],
        sides=8,
        subdiv=2,
        smooth=True,
        power=2.0,
        u_repeat=1.0,
        v_scale=3.0,
    )
    for sd in (-1.0, 1.0):
        head.sphere("skin", (sd * 0.089, 0.008, 0.120), 0.011, 0.019, 0.027, sides=8, stacks=5)
    # 眼睛（动漫杏眼：内嵌 + 眼窝上睑脊）、眉毛、嘴、腮红（prism_eye 面部细节图集）
    for sd in (-1.0, 1.0):
        # 眼片内嵌进脸面 1~2mm：边缘沉入皮肤、只留弧面中部微凸
        head.card(
            "eye",
            center=(sd * 0.040, -0.0855, 0.138),
            half_w=0.0255,
            half_h=0.0248,
            rot=(0.0, -sd * 0.06, sd * 0.22),
            uv_rect=(0.03, 0.53, 0.47, 0.97),
            bulge=0.0048,
            cols=5,
            rows=5,
        )
        # 上眼睑 / 眉骨脊（皮肤，轻压眼片上缘产生眼窝阴影与立体感）
        head.blade(
            "skin",
            [
                (sd * 0.014, -0.077, 0.164),
                (sd * 0.030, -0.0885, 0.170),
                (sd * 0.048, -0.0875, 0.171),
                (sd * 0.066, -0.073, 0.163),
            ],
            widths=[0.0038, 0.0050, 0.0050, 0.0036],
            thickness=0.0032,
            smooth=True,
            flat_axis=(0.0, 1.0, 0.0),
        )
        head.card(
            "eye",
            center=(sd * 0.043, -0.0895, 0.180),
            half_w=0.0250,
            half_h=0.0060,
            rot=(0.0, -sd * 0.14, sd * 0.20),
            uv_rect=(0.56, 0.80, 0.94, 0.92),
            bulge=0.0026,
            cols=4,
            rows=2,
        )
        head.card(
            "eye",
            center=(sd * 0.056, -0.0775, 0.104),
            half_w=0.0130,
            half_h=0.0070,
            rot=(0.0, 0.0, sd * 0.32),
            uv_rect=(0.56, 0.05, 0.94, 0.22),
            bulge=0.0018,
            cols=3,
            rows=2,
        )
    head.card(
        "eye",
        center=(0.0, -0.0945, 0.062),
        half_w=0.0205,
        half_h=0.0078,
        rot=(0.03, 0.0, 0.0),
        uv_rect=(0.54, 0.27, 0.96, 0.42),
        bulge=0.0022,
        cols=4,
        rows=2,
    )
    # ---------------- 头发（hair 材质，v10 发片层方案：连续发壳 + 薄片发束）----------------
    # 发壳：贴合头型的开脸壳面（后方 / 两侧 / 头顶连续覆盖，发丝纹理沿 u 环向自然垂落）
    head.open_loft(
        "hair",
        [
            (0.138, 0.100, 0.096, 0.0, 0.026, 0.44),
            (0.170, 0.106, 0.106, 0.0, 0.018, 0.66),
            (0.204, 0.108, 0.110, 0.0, 0.012, 0.92),
            (0.234, 0.106, 0.112, 0.0, 0.006, 1.12),
            (0.262, 0.100, 0.108, 0.0, 0.002, 0.72),
            (0.288, 0.082, 0.094, 0.0, -0.002, 0.60),
            (0.308, 0.056, 0.068, 0.0, -0.004, 0.50),
            (0.320, 0.026, 0.032, 0.0, -0.004, 0.42),
        ],
        sides=30,
        smooth=True,
        subdiv=2,
        power=2.06,
        u_repeat=3.0,
        v_scale=3.5,
    )
    # 头顶发量补充（盖住发壳顶部前侧开口，避免「秃顶」露头皮）
    head.sphere("hair", (0.0, 0.004, 0.286), 0.076, 0.088, 0.044, sides=20, stacks=9, u_repeat=1.5)
    # 刘海（8 片更宽更薄的交叠发片，偏分斜扫额头，露出眉眼）
    fringe_defs = [
        ([(-0.004, -0.082, 0.258), (0.016, -0.100, 0.232), (0.044, -0.102, 0.206), (0.068, -0.092, 0.186)], [0.032, 0.036, 0.024, 0.004]),
        ([(0.000, -0.094, 0.232), (0.028, -0.108, 0.208), (0.058, -0.104, 0.188), (0.082, -0.088, 0.172)], [0.030, 0.034, 0.022, 0.004]),
        ([(0.024, -0.090, 0.236), (0.056, -0.103, 0.212), (0.084, -0.092, 0.192), (0.098, -0.070, 0.178)], [0.032, 0.036, 0.022, 0.004]),
        ([(0.050, -0.078, 0.232), (0.078, -0.088, 0.204), (0.096, -0.070, 0.178), (0.100, -0.040, 0.146)], [0.028, 0.032, 0.022, 0.004]),
        ([(-0.012, -0.095, 0.236), (-0.006, -0.111, 0.210), (0.004, -0.112, 0.188), (0.010, -0.106, 0.172)], [0.024, 0.024, 0.016, 0.004]),
        ([(-0.028, -0.090, 0.234), (-0.040, -0.105, 0.210), (-0.052, -0.102, 0.190), (-0.056, -0.094, 0.174)], [0.024, 0.026, 0.018, 0.004]),
        ([(-0.048, -0.078, 0.230), (-0.066, -0.091, 0.206), (-0.080, -0.082, 0.184), (-0.086, -0.060, 0.162)], [0.026, 0.028, 0.020, 0.004]),
        ([(-0.068, -0.058, 0.226), (-0.088, -0.066, 0.200), (-0.097, -0.042, 0.168), (-0.095, -0.018, 0.134)], [0.024, 0.026, 0.020, 0.004]),
        ([(0.036, -0.090, 0.238), (0.062, -0.095, 0.222), (0.080, -0.080, 0.206)], [0.018, 0.016, 0.004]),
    ]
    for spine, widths in fringe_defs:
        head.blade(
            "hair",
            spine,
            widths=widths,
            thickness=0.0055,
            smooth=True,
            flat_axis=(0.0, 1.0, 0.0),
        )
    for sd in (-1.0, 1.0):
        # 鬓发 / 脸侧长发束（耳前垂到下颌，发片更薄更贴）
        head.blade(
            "hair",
            [
                (sd * 0.090, -0.022, 0.204),
                (sd * 0.100, -0.038, 0.146),
                (sd * 0.097, -0.040, 0.086),
                (sd * 0.089, -0.032, 0.040),
            ],
            widths=[0.020, 0.024, 0.018, 0.004],
            thickness=0.0055,
            smooth=True,
        )
    # 头顶发旋 → 后脑的顺向长束（薄片叠压，取代放射状尖刺）
    crown_locks = [
        ([(0.000, -0.060, 0.292), (0.004, 0.010, 0.318), (0.016, 0.090, 0.322), (0.036, 0.160, 0.300)], [0.030, 0.032, 0.024, 0.004]),
        ([(0.006, -0.070, 0.282), (0.030, -0.030, 0.312), (0.058, 0.030, 0.314), (0.080, 0.090, 0.296)], [0.026, 0.028, 0.020, 0.004]),
        ([(-0.006, -0.070, 0.282), (-0.030, -0.030, 0.308), (-0.056, 0.024, 0.308), (-0.076, 0.082, 0.288)], [0.026, 0.028, 0.020, 0.004]),
        ([(0.040, -0.040, 0.292), (0.060, 0.020, 0.312), (0.086, 0.092, 0.308), (0.108, 0.156, 0.282)], [0.028, 0.028, 0.020, 0.004]),
        ([(-0.040, -0.040, 0.292), (-0.060, 0.020, 0.312), (-0.086, 0.092, 0.308), (-0.108, 0.156, 0.282)], [0.028, 0.028, 0.020, 0.004]),
        ([(0.074, -0.006, 0.268), (0.100, 0.046, 0.284), (0.126, 0.112, 0.272), (0.146, 0.166, 0.236)], [0.026, 0.026, 0.018, 0.004]),
        ([(-0.074, -0.006, 0.268), (-0.100, 0.046, 0.284), (-0.126, 0.112, 0.272), (-0.146, 0.166, 0.236)], [0.026, 0.026, 0.018, 0.004]),
        ([(0.062, 0.070, 0.222), (0.092, 0.114, 0.222), (0.118, 0.156, 0.198), (0.132, 0.190, 0.162)], [0.026, 0.026, 0.018, 0.004]),
        ([(-0.062, 0.070, 0.222), (-0.092, 0.114, 0.222), (-0.118, 0.156, 0.198), (-0.132, 0.190, 0.162)], [0.026, 0.026, 0.018, 0.004]),
        ([(0.0, 0.086, 0.222), (0.0, 0.136, 0.204), (0.0, 0.176, 0.164), (0.0, 0.200, 0.108)], [0.030, 0.030, 0.020, 0.004]),
    ]
    for spine, widths in crown_locks:
        head.blade(
            "hair",
            spine,
            widths=widths,
            thickness=0.0065,
            smooth=True,
            flat_axis=(0.0, 1.0, 0.0),
        )
    # 高马尾（主发束 + 两侧发丝 + 后层）+ 发圈晶饰 / 左右棱晶发夹
    head.blade(
        "hair",
        [
            (0.0, 0.078, 0.262),
            (0.0, 0.118, 0.318),
            (0.0, 0.176, 0.340),
            (0.0, 0.240, 0.318),
            (0.0, 0.292, 0.256),
            (0.0, 0.322, 0.170),
            (0.0, 0.330, 0.084),
        ],
        widths=[0.026, 0.044, 0.056, 0.056, 0.046, 0.032, 0.006],
        thickness=0.018,
        smooth=True,
        flat_axis=(0.0, 1.0, 0.0),
    )
    for sd in (-1.0, 1.0):
        head.blade(
            "hair",
            [
                (sd * 0.020, 0.082, 0.256),
                (sd * 0.046, 0.124, 0.300),
                (sd * 0.066, 0.180, 0.310),
                (sd * 0.074, 0.238, 0.268),
                (sd * 0.068, 0.276, 0.190),
                (sd * 0.056, 0.286, 0.116),
            ],
            widths=[0.016, 0.022, 0.022, 0.018, 0.012, 0.003],
            thickness=0.007,
            smooth=True,
            flat_axis=(0.0, 1.0, 0.0),
        )
    head.blade(
        "hair",
        [
            (0.0, 0.086, 0.250),
            (0.0, 0.136, 0.292),
            (0.0, 0.198, 0.292),
            (0.0, 0.252, 0.236),
            (0.0, 0.278, 0.150),
        ],
        widths=[0.020, 0.028, 0.028, 0.022, 0.004],
        thickness=0.010,
        smooth=True,
        flat_axis=(0.0, 1.0, 0.0),
    )
    # 呆毛
    head.blade(
        "hair",
        [(0.000, -0.020, 0.290), (0.012, 0.016, 0.336), (0.034, 0.060, 0.352), (0.060, 0.090, 0.336)],
        widths=[0.012, 0.011, 0.008, 0.002],
        thickness=0.005,
        smooth=True,
        flat_axis=(0.0, 1.0, 0.0),
    )
    # 发圈晶饰 + 右侧棱晶发夹 + 左侧小发针（前侧强调色）
    head.octa("front", (0.0, 0.080, 0.266), 0.022, 0.020, 0.016)
    head.octa("front", (0.090, -0.048, 0.205), 0.013, 0.010, 0.025, rot=(0.0, 0.0, 0.4))
    head.octa("front", (-0.090, -0.044, 0.212), 0.009, 0.007, 0.016, rot=(0.0, 0.0, -0.35))
    parts.append(head)

    # ================= 上臂（象牙白夹克袖，肩部枢轴）+ 前臂 / 手（肘部枢轴）=================
    for side_name, pivot_x in (("l", -SHOULDER_X), ("r", SHOULDER_X)):
        o = 1.0 if pivot_x > 0 else -1.0
        arm = Part(f"prism_arm_{side_name}", (pivot_x, 0.0, SHOULDER_Z))
        # 夹克衣袖（主色深靛蓝拼袖，v11 塑形：三角肌鼓点 → 肱二头微前鼓 → 肘部收细）
        arm.loft(
            "primary",
            [
                (0.030, 0.012, 0.018, o * 0.001, 0.000),
                (0.016, 0.034, 0.040, o * 0.002, 0.000),
                (-0.004, 0.052, 0.056, o * 0.004, 0.000),
                (-0.045, 0.048, 0.054, o * 0.004, -0.002),
                (-0.110, 0.044, 0.050, o * 0.003, -0.004),
                (-0.185, 0.041, 0.045, o * 0.002, -0.002),
                (-0.255, 0.037, 0.041, o * 0.001, 0.000),
                (-0.290, 0.036, 0.040, o * 0.001, 0.000),
            ],
            sides=18,
            subdiv=2,
            smooth=True,
            power=2.1,
        )
        # 象牙白肩片（副色，扁平贴合肩线，不再像球状护肩）
        arm.sphere("secondary", (o * 0.005, 0.000, 0.006), 0.047, 0.049, 0.025, sides=18, stacks=8)
        # 袖外侧象牙白运动条（副色）+ 细发光滚边（前侧强调色）
        arm.blade(
            "secondary",
            [
                (o * 0.050, 0.002, 0.000),
                (o * 0.052, 0.002, -0.060),
                (o * 0.047, 0.002, -0.150),
                (o * 0.040, 0.002, -0.272),
            ],
            widths=[0.009, 0.011, 0.010, 0.006],
            thickness=0.004,
            smooth=True,
            flat_axis=(1.0, 0.0, 0.0),
        )
        arm.blade(
            "front",
            [
                (o * 0.052, -0.013, -0.006),
                (o * 0.052, -0.013, -0.070),
                (o * 0.047, -0.012, -0.160),
                (o * 0.041, -0.011, -0.266),
            ],
            widths=[0.004, 0.005, 0.005, 0.003],
            thickness=0.003,
            smooth=True,
            flat_axis=(1.0, 0.0, 0.0),
        )
        parts.append(arm)

        forearm = Part(f"prism_forearm_{side_name}", (pivot_x, 0.0, ELBOW_Z))
        # 袖管（主色深靛蓝拼袖）
        forearm.loft(
            "primary",
            [
                (0.038, 0.016, 0.020, o * 0.002, 0.0),
                (0.020, 0.036, 0.040, o * 0.002, 0.0),
                (0.000, 0.041, 0.045, o * 0.003, 0.0),
                (-0.045, 0.045, 0.048, o * 0.003, -0.002),
                (-0.105, 0.044, 0.046, o * 0.003, -0.002),
                (-0.165, 0.037, 0.039, o * 0.002, 0.0),
                (-0.200, 0.034, 0.036, o * 0.002, 0.0),
            ],
            sides=18,
            subdiv=2,
            smooth=True,
            power=2.1,
        )
        # 象牙白罗纹袖口（副色）+ 发光腕环（前侧强调色）
        forearm.loft(
            "secondary",
            [
                (-0.184, 0.035, 0.037, o * 0.002, 0.0),
                (-0.214, 0.039, 0.041, o * 0.002, 0.0),
                (-0.250, 0.032, 0.034, o * 0.002, 0.0),
            ],
            sides=16,
            subdiv=1,
            smooth=True,
            power=2.1,
        )
        forearm.loft(
            "front",
            [
                (-0.248, 0.034, 0.036, o * 0.002, 0.0),
                (-0.260, 0.036, 0.038, o * 0.002, 0.0),
                (-0.272, 0.032, 0.034, o * 0.002, 0.0),
            ],
            sides=16,
            subdiv=1,
            smooth=True,
            power=2.1,
        )
        # 露指手套手背护套（副色象牙白，掌心朝内：薄方向 X、宽方向 Y）
        forearm.loft(
            "secondary",
            [
                (-0.240, 0.024, 0.028, o * 0.002, 0.000),
                (-0.272, 0.022, 0.036, o * 0.002, -0.002),
                (-0.306, 0.020, 0.036, o * 0.002, -0.004),
                (-0.334, 0.017, 0.033, o * 0.002, -0.004),
            ],
            sides=12,
            subdiv=1,
            smooth=True,
            power=2.2,
        )
        # 手背晶标（前侧强调色）
        forearm.octa("front", (o * 0.020, -0.004, -0.298), 0.006, 0.011, 0.015)
        # 手掌（皮肤，掌心朝内，v11 略放大并加腕掌过渡）
        forearm.loft(
            "skin",
            [
                (-0.322, 0.017, 0.031, o * 0.002, -0.002),
                (-0.350, 0.018, 0.035, o * 0.002, -0.004),
                (-0.368, 0.014, 0.033, o * 0.002, -0.004),
            ],
            sides=12,
            subdiv=1,
            smooth=True,
            power=2.2,
        )
        # 四指（皮肤，前后排列、向掌心自然微屈成放松的半握拳；加指节环比例更协调）
        finger_specs = [(-0.024, -0.424), (-0.008, -0.440), (0.008, -0.434), (0.025, -0.412)]
        for dy, tip_z in finger_specs:
            forearm.loft(
                "skin",
                [
                    (-0.362, 0.0068, 0.0084, o * 0.004, dy - 0.004),
                    (-0.380, 0.0072, 0.0088, o * 0.001, dy - 0.004),
                    (-0.400, 0.0064, 0.0078, o * -0.007, dy - 0.004),
                    (tip_z, 0.0038, 0.0046, o * -0.018, dy - 0.004),
                ],
                sides=6,
                subdiv=1,
                smooth=True,
                power=2.0,
            )
        # 拇指（皮肤，位于前缘、微向内扣）
        forearm.loft(
            "skin",
            [
                (-0.292, 0.009, 0.009, o * 0.000, -0.028),
                (-0.320, 0.010, 0.010, o * -0.008, -0.038),
                (-0.344, 0.005, 0.006, o * -0.014, -0.046),
            ],
            sides=6,
            subdiv=1,
            smooth=True,
            power=2.0,
        )
        parts.append(forearm)
    # ================= 大腿 + 小腿（深靛蓝束脚裤）+ 象牙白运动鞋 =================
    for side_name, pivot_x in (("l", -HIP_X), ("r", HIP_X)):
        o = 1.0 if pivot_x > 0 else -1.0
        leg = Part(f"prism_leg_{side_name}", (pivot_x, 0.0, HIP_Z))
        # 长裤大腿（主色，v11 臀腿衔接收窄 + 向膝部收细）
        leg.loft(
            "primary",
            [
                (0.050, 0.058, 0.072, o * 0.002, 0.002),
                (0.020, 0.074, 0.090, o * 0.003, 0.002),
                (-0.020, 0.079, 0.094, o * 0.004, 0.000),
                (-0.110, 0.074, 0.086, o * 0.004, -0.002),
                (-0.200, 0.065, 0.075, o * 0.003, -0.003),
                (-0.290, 0.055, 0.061, o * 0.002, -0.002),
                (-0.365, 0.046, 0.050, o * 0.001, 0.000),
                (-0.420, 0.042, 0.046, o * 0.001, 0.000),
            ],
            sides=18,
            subdiv=2,
            smooth=True,
            power=2.1,
        )
        # 外侧细发光运动线（前侧强调色细条，取代宽象牙白条，避免背面出现浅色大腿块）
        leg.blade(
            "front",
            [
                (o * 0.082, 0.004, 0.024),
                (o * 0.082, 0.004, -0.080),
                (o * 0.069, 0.004, -0.200),
                (o * 0.055, 0.004, -0.320),
                (o * 0.046, 0.004, -0.404),
            ],
            widths=[0.006, 0.008, 0.007, 0.005, 0.002],
            thickness=0.003,
            smooth=True,
            flat_axis=(1.0, 0.0, 0.0),
        )
        parts.append(leg)

        shin = Part(f"prism_shin_{side_name}", (pivot_x, 0.0, KNEE_Z))
        # 长裤小腿（主色，v11：膝部收窄 + 裤褶环 + 小腿肚曲线）
        shin.loft(
            "primary",
            [
                (0.052, 0.036, 0.042, o * 0.002, -0.003),
                (0.030, 0.042, 0.049, o * 0.002, -0.002),
                (0.006, 0.047, 0.055, o * 0.002, 0.000),
                (-0.020, 0.050, 0.060, o * 0.002, 0.005),
                (-0.040, 0.047, 0.057, o * 0.002, 0.003),
                (-0.072, 0.053, 0.067, o * 0.002, 0.010),
                (-0.130, 0.051, 0.066, o * 0.002, 0.012),
                (-0.205, 0.042, 0.051, o * 0.002, 0.006),
                (-0.290, 0.035, 0.041, o * 0.002, 0.002),
                (-0.345, 0.034, 0.038, o * 0.002, 0.000),
            ],
            sides=18,
            subdiv=2,
            smooth=True,
            power=2.1,
        )
        shin.blade(
            "front",
            [
                (o * 0.048, 0.004, -0.020),
                (o * 0.054, 0.008, -0.110),
                (o * 0.043, 0.006, -0.230),
                (o * 0.036, 0.002, -0.340),
            ],
            widths=[0.006, 0.008, 0.007, 0.003],
            thickness=0.003,
            smooth=True,
            flat_axis=(1.0, 0.0, 0.0),
        )
        # 象牙白罗纹束脚裤口（副色）
        shin.loft(
            "secondary",
            [
                (-0.322, 0.036, 0.040, o * 0.002, 0.0),
                (-0.350, 0.040, 0.044, o * 0.002, 0.0),
                (-0.380, 0.038, 0.041, o * 0.002, 0.0),
                (-0.398, 0.034, 0.038, o * 0.002, 0.0),
            ],
            sides=16,
            subdiv=1,
            smooth=True,
            power=2.1,
        )
        parts.append(shin)

        foot = Part(f"prism_foot_{side_name}", (pivot_x, ANKLE_Y, ANKLE_Z))
        # 运动鞋鞋面（象牙白）+ 靛蓝鞋头 / 鞋跟包片 + 鞋底（主色靛蓝橡胶）+ 鞋舌光条 / 鞋侧发光标（前侧强调色）
        foot.loft(
            "secondary",
            [
                (0.026, 0.034, 0.038, o * 0.002, 0.004),
                (-0.004, 0.042, 0.050, o * 0.002, -0.004),
                (-0.044, 0.048, 0.074, o * 0.002, -0.028),
                (-0.080, 0.051, 0.104, o * 0.002, -0.056),
                (-0.108, 0.048, 0.122, o * 0.002, -0.070),
                (-0.124, 0.038, 0.108, o * 0.002, -0.064),
            ],
            sides=18,
            subdiv=2,
            smooth=True,
            power=2.25,
        )
        # 靛蓝鞋头包片
        foot.loft(
            "primary",
            [
                (-0.090, 0.050, 0.094, o * 0.002, -0.068),
                (-0.110, 0.049, 0.112, o * 0.002, -0.072),
                (-0.124, 0.040, 0.098, o * 0.002, -0.064),
            ],
            sides=14,
            subdiv=1,
            smooth=True,
            power=2.25,
        )
        # 靛蓝鞋跟包片
        foot.loft(
            "primary",
            [
                (0.010, 0.036, 0.030, o * 0.002, 0.024),
                (-0.030, 0.040, 0.034, o * 0.002, 0.028),
                (-0.074, 0.036, 0.030, o * 0.002, 0.032),
                (-0.106, 0.028, 0.022, o * 0.002, 0.028),
            ],
            sides=12,
            subdiv=1,
            smooth=True,
            power=2.1,
        )
        # 靛蓝橡胶鞋底
        foot.loft(
            "primary",
            [
                (-0.100, 0.055, 0.128, o * 0.002, -0.062),
                (-0.122, 0.058, 0.132, o * 0.002, -0.062),
                (-0.135, 0.050, 0.120, o * 0.002, -0.056),
            ],
            sides=16,
            subdiv=1,
            smooth=True,
            power=2.3,
        )
        # 靛蓝鞋带横条（2 道）
        for lz, ly, hw in ((-0.042, -0.050, 0.030), (-0.062, -0.070, 0.034)):
            foot.blade(
                "primary",
                [
                    (-hw, ly, lz),
                    (0.0, ly - 0.010, lz - 0.004),
                    (hw, ly, lz),
                ],
                widths=[0.005, 0.006, 0.005],
                thickness=0.003,
                smooth=True,
                flat_axis=(0.0, 1.0, 0.0),
            )
        # 鞋舌光条（前侧强调色）
        foot.blade(
            "front",
            [
                (o * 0.002, -0.030, -0.004),
                (o * 0.002, -0.062, -0.040),
                (o * 0.002, -0.088, -0.072),
            ],
            widths=[0.010, 0.011, 0.005],
            thickness=0.004,
            smooth=True,
            flat_axis=(0.0, 1.0, 0.0),
        )
        # 鞋侧发光标（前侧强调色）
        foot.blade(
            "front",
            [
                (o * 0.053, -0.020, -0.024),
                (o * 0.057, -0.066, -0.056),
                (o * 0.054, -0.104, -0.086),
            ],
            widths=[0.010, 0.012, 0.005],
            thickness=0.004,
            smooth=True,
        )
        parts.append(foot)

    return parts


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for block in list(bpy.data.meshes):
        bpy.data.meshes.remove(block)
    for mat in list(bpy.data.materials):
        bpy.data.materials.remove(mat)


def world_bounds(objects):
    xs, ys, zs = [], [], []
    for obj in objects:
        matrix = obj.matrix_world
        for v in obj.data.vertices:
            w = matrix @ v.co
            xs.append(w.x)
            ys.append(w.y)
            zs.append(w.z)
    return min(xs), max(xs), min(ys), max(ys), min(zs), max(zs)


def build_and_export():
    clear_scene()
    tmp_dir = tempfile.mkdtemp(prefix="prism_tex_")
    objects = []
    try:
        # 1) 程序化生成 4 材质 × 4 张贴图（临时目录 → 打包进 GLB → 清理）
        tex_paths = generate_textures(bpy, tmp_dir)
        for key in MATERIAL_KEYS:
            make_material(key, tex_paths[key])

        # 2) 几何：16 个关节节点（每节点一个多材质网格 + UVMap）
        parts = build_prism()
        objects = [part.build() for part in parts]

        # 3) 水平居中（x / Blender y 包围盒中点归零）+ 脚底贴 z = 0
        bpy.context.view_layer.update()
        min_x, max_x, min_y, max_y, min_z, _max_z = world_bounds(objects)
        center_x = (min_x + max_x) * 0.5
        center_y = (min_y + max_y) * 0.5
        foot_z = min_z
        for obj in objects:
            obj.location.x -= center_x
            obj.location.y -= center_y
            obj.location.z -= foot_z
        bpy.context.view_layer.update()

        # 供 src/assets/ProceduralCharacter.ts 的 PIVOTS 对照（glTF 坐标 = (x, z, -y)）
        print(
            f"centering shift: x {center_x:.4f} y(Blender) {center_y:.4f} z {foot_z:.4f} | "
            f"glTF pivot z offset {center_y:.4f}"
        )
        for obj in objects:
            loc = obj.location
            print(f"  pivot {obj.name}: glTF [{loc.x:.3f}, {loc.z:.3f}, {-loc.y:.3f}]")

        min_x, max_x, min_y, max_y, min_z, max_z = world_bounds(objects)
        tri_total = 0
        for obj in objects:
            obj.data.calc_loop_triangles()
            tri_total += len(obj.data.loop_triangles)
        print(
            f"bounds prism: x[{min_x:.3f},{max_x:.3f}] y[{min_y:.3f},{max_y:.3f}] "
            f"z[{min_z:.3f},{max_z:.3f}] height {max_z - min_z:.3f} nodes {len(objects)} tris {tri_total}"
        )
        for obj in objects:
            print(
                f"  {obj.name}: verts {len(obj.data.vertices)} uv {[l.name for l in obj.data.uv_layers]} "
                f"mats {[m.name for m in obj.data.materials]}"
            )

        bpy.ops.object.select_all(action="DESELECT")
        for obj in objects:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = objects[0]

        os.makedirs(OUT_DIR, exist_ok=True)
        out_path = os.path.join(OUT_DIR, f"{MODEL_ID}.glb")
        bpy.ops.export_scene.gltf(
            filepath=out_path,
            export_format="GLB",
            use_selection=True,
            export_apply=True,
            export_animations=False,
            export_skins=False,
            export_cameras=False,
            export_lights=False,
            export_yup=True,
            export_image_format="AUTO",
        )
        print(f"exported {out_path}")
        return objects
    finally:
        for image in list(bpy.data.images):
            if image.filepath and os.path.abspath(image.filepath).startswith(os.path.abspath(tmp_dir)):
                bpy.data.images.remove(image)
        shutil.rmtree(tmp_dir, ignore_errors=True)


if __name__ == "__main__":
    build_and_export()
    print("ALL_DONE")

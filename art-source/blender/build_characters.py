"""
《折界跑酷 / Dimension Dash》P7 角色外观建模 / 导出脚本（Blender 5.3）。

在 Blender 的脚本编辑器里打开本文件并运行（或通过 Blender MCP 的 execute_blender_code、
或 `blender --background --python art-source/blender/build_characters.py` 执行）。
产物：public/assets/models/prism.glb、anchor.glb、wisp.glb。

约定（与 scripts/check-assets.ts、docs/ASSET_PIPELINE.md 一致）：
- 1 unit = 1 m（Blender 默认单位）；
- 原点在脚底（导出后 glTF 中最低点 y = 0）且水平居中（x / z 包围盒中点 = 0）；
- 面朝 +Z（glTF）：游戏里角色朝跑动方向 +Z 前进、追尾相机在身后（z − 10）朝 +Z 看，
  所以模型的脸朝 glTF 的 +Z（Blender 的 -Y）——相机看到的是角色背面。面部 / 胸甲 / 眼睛放在 Blender -Y。
- 无 root motion（不导出动画 / 骨骼，只有静态网格；动画在游戏里程序化生成）；
- 站姿高度 1.8m（与 CONFIG.player.standHeight 对齐），横向不超过 1.2m。
- 三个外观共用同一套碰撞体（代码胶囊），模型只做视觉。
"""
import math
import os
import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.normpath(os.path.join(HERE, "..", "..", "public", "assets", "models"))
STAND_HEIGHT = 1.8


def hex_to_rgba(hex_color):
    value = hex_color.lstrip("#")
    return (
        int(value[0:2], 16) / 255.0,
        int(value[2:4], 16) / 255.0,
        int(value[4:6], 16) / 255.0,
        1.0,
    )


def make_material(name, hex_color, emission=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    color = hex_to_rgba(hex_color)
    bsdf.inputs["Base Color"].default_value = color
    bsdf.inputs["Roughness"].default_value = 0.45
    bsdf.inputs["Metallic"].default_value = 0.15
    if "Emission Color" in bsdf.inputs and emission > 0:
        bsdf.inputs["Emission Color"].default_value = color
        bsdf.inputs["Emission Strength"].default_value = emission
    return mat


def _finish(obj, name, material, scale=None):
    obj.name = name
    if scale is not None:
        obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(material)
    return obj


def add_box(name, loc, scale, material, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    return _finish(bpy.context.active_object, name, material, scale)


def add_cone(name, loc, radius1, radius2, depth, material, vertices=6, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cone_add(
        vertices=vertices, radius1=radius1, radius2=radius2, depth=depth, location=loc, rotation=rot
    )
    return _finish(bpy.context.active_object, name, material)


def add_torus(name, loc, major, minor, material, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_torus_add(
        major_radius=major, minor_radius=minor, location=loc, rotation=rot, major_segments=12, minor_segments=6
    )
    return _finish(bpy.context.active_object, name, material)


def add_octa(name, loc, scale, material):
    """八面体：上下两个四棱锥（顶点数 4）"""
    sx, _sy, sz = scale
    add_cone(name + "_top", (loc[0], loc[1], loc[2] + sz * 0.25), 0.0, sx * 0.5, sz * 0.5, material, vertices=4)
    add_cone(name + "_bot", (loc[0], loc[1], loc[2] - sz * 0.25), sx * 0.5, 0.0, sz * 0.5, material, vertices=4)


# 前方 = Blender -Y（导出后 = glTF +Z）。所有「前面」都放在 -Y。
# 约定：游戏里角色朝跑动方向（世界 +Z）前进，追尾相机在身后（z − 10）看到的是角色背面 → 模型的脸朝 +Z。
# 材质名里带 front / back 用于朝向校验（docs/ASSET_PIPELINE.md 约定）：
#   *_front_*（面部 / 胸甲 / 眼睛 / 面罩 / 熔核 / 鼻尖）→ 应在 glTF +Z 一侧；
#   *_back_*（尾焰 / 锚环 / 背饰）→ 应在 glTF −Z 一侧。
# ---------------------------------------------------------------------------
# 棱镜 Prism：折面水晶人形（下身六棱柱 / 光核八面体 / 头冠 / 面部折片 / 双臂折棱）
# ---------------------------------------------------------------------------
def build_prism(primary, secondary, accent, emission):
    h = STAND_HEIGHT
    p = make_material("prism_primary", primary, emission)
    s = make_material("prism_secondary", secondary, emission * 0.6)
    a = make_material("prism_front_accent", accent, emission * 1.4)
    # 下身：六棱锥台，上窄下宽、底部贴地
    add_cone("prism_skirt", (0, 0, h * 0.26), 0.34, 0.17, h * 0.52, s, vertices=6)
    # 胸甲光核（前方 -Y）
    add_box("prism_chest", (0, -0.19, h * 0.52), (0.22, 0.08, 0.34), a, rot=(math.radians(12), 0, 0))
    # 头部：八面体 + 头冠 + 面部折片（前方 -Y）
    add_octa("prism_head", (0, 0, h * 0.74), (0.42, 0.42, h * 0.3), p)
    add_cone("prism_crown", (0, 0.02, h * 0.92), 0.2, 0.0, h * 0.2, p, vertices=6)
    add_box("prism_face", (0, -0.2, h * 0.74), (0.16, 0.06, 0.14), a)
    # 双臂折棱
    for side in (-1, 1):
        add_box(
            f"prism_arm_{side}",
            (0.34 * side, 0, h * 0.5),
            (0.09, 0.16, h * 0.34),
            s,
            rot=(0, math.radians(-10 * side), 0),
        )
    # 背饰折片（后方 +Y → -Z）
    add_box(
        "prism_back_fin",
        (0, 0.22, h * 0.42),
        (0.12, 0.06, 0.5),
        make_material("prism_back_accent", accent, emission * 1.4),
        rot=(math.radians(-14), 0, 0),
    )


# ---------------------------------------------------------------------------
# 重锚 Anchor：沉稳矿石机甲（宽腿 / 厚胸甲 / 肩甲 / 锚环背饰 + 前方熔核）
# ---------------------------------------------------------------------------
def build_anchor(primary, secondary, accent, emission):
    h = STAND_HEIGHT
    p = make_material("anchor_primary", primary, emission)
    s = make_material("anchor_secondary", secondary, emission * 0.6)
    a = make_material("anchor_front_accent", accent, emission * 1.4)
    b = make_material("anchor_back_accent", accent, emission * 1.4)
    # 双腿（宽站距）+ 脚
    for side in (-1, 1):
        add_box(f"anchor_leg_{side}", (0.17 * side, 0, h * 0.2), (0.26, 0.32, h * 0.4), s)
        add_box(f"anchor_foot_{side}", (0.17 * side, -0.06, h * 0.04), (0.3, 0.42, h * 0.08), p)
    # 胸甲
    add_box("anchor_torso", (0, 0, h * 0.56), (0.64, 0.46, h * 0.34), p)
    # 肩甲（左右）+ 手臂
    for side in (-1, 1):
        add_box(f"anchor_pauldron_{side}", (0.46 * side, 0, h * 0.7), (0.28, 0.4, h * 0.16), s)
        add_box(f"anchor_arm_{side}", (0.46 * side, 0, h * 0.46), (0.18, 0.24, h * 0.3), s)
    # 头 + 面罩（前方 -Y）
    add_box("anchor_head", (0, 0, h * 0.82), (0.3, 0.3, h * 0.16), p)
    add_box("anchor_visor", (0, -0.15, h * 0.82), (0.2, 0.04, 0.07), a)
    # 胸前熔核（前方 -Y）
    add_box("anchor_core", (0, -0.25, h * 0.58), (0.18, 0.08, 0.18), a)
    # 锚环背饰（背在身后 +Y → -Z，竖直；半径 + 管径钳在站立高度以内）
    add_torus("anchor_back_ring", (0, 0.2, h * 0.7), 0.13, 0.032, b, rot=(math.radians(90), 0, 0))


# ---------------------------------------------------------------------------
# 幽狐 Wisp：半透明狐灵（狐首 / 尖耳 / 收腰狐体 / 三条尾焰）
# ---------------------------------------------------------------------------
def build_wisp(primary, secondary, accent, emission):
    h = STAND_HEIGHT
    p = make_material("wisp_primary", primary, emission)
    s = make_material("wisp_secondary", secondary, emission * 0.8)
    a = make_material("wisp_front_accent", accent, emission * 1.6)
    t = make_material("wisp_back_trail", "#d0a8ff", emission * 2.0)
    # 狐体：上细下宽的收腰锥形（六棱），底部落地
    add_cone("wisp_body", (0, 0, h * 0.32), 0.3, 0.1, h * 0.58, p, vertices=6)
    # 狐首（八面体）+ 尖耳
    add_octa("wisp_head", (0, -0.04, h * 0.7), (0.42, 0.46, 0.44), s)
    for side in (-1, 1):
        add_cone(
            f"wisp_ear_{side}",
            (0.13 * side, 0.02, h * 0.9),
            0.07,
            0.0,
            h * 0.2,
            p,
            vertices=4,
            rot=(0, math.radians(12 * side), 0),
        )
    # 狐眼（前方 -Y）
    add_box("wisp_eye_l", (-0.08, -0.26, h * 0.72), (0.05, 0.05, 0.05), a)
    add_box("wisp_eye_r", (0.08, -0.26, h * 0.72), (0.05, 0.05, 0.05), a)
    # 鼻尖（前方 -Y）
    add_cone("wisp_nose", (0, -0.28, h * 0.64), 0.05, 0.0, 0.12, a, vertices=4, rot=(math.radians(90), 0, 0))
    # 三条尾焰（后方 +Y → -Z，向上卷）
    add_cone("wisp_tail_mid", (0, 0.3, h * 0.46), 0.11, 0.0, h * 0.5, t, vertices=4, rot=(math.radians(60), 0, 0))
    add_cone(
        "wisp_tail_l",
        (-0.18, 0.26, h * 0.42),
        0.09,
        0.0,
        h * 0.44,
        t,
        vertices=4,
        rot=(math.radians(60), 0, math.radians(20)),
    )
    add_cone(
        "wisp_tail_r",
        (0.18, 0.26, h * 0.42),
        0.09,
        0.0,
        h * 0.44,
        t,
        vertices=4,
        rot=(math.radians(60), 0, math.radians(-20)),
    )


CHARACTERS = {
    "prism": (build_prism, "#37f5d4", "#2f7dff", "#e8fffb"),
    "anchor": (build_anchor, "#ffb057", "#c2451e", "#ffe9c7"),
    "wisp": (build_wisp, "#b388ff", "#ff5fa2", "#f3e8ff"),
}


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
        for v in obj.data.vertices:
            w = obj.matrix_world @ v.co
            xs.append(w.x)
            ys.append(w.y)
            zs.append(w.z)
    return min(xs), max(xs), min(ys), max(ys), min(zs), max(zs)


def export_character(char_id):
    builder, primary, secondary, accent = CHARACTERS[char_id]
    clear_scene()
    builder(primary, secondary, accent, emission=0.35)
    objects = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    bpy.context.view_layer.update()

    # 脚底贴地 + 水平居中：先记录包围盒，合并后再整体平移
    min_x, max_x, min_y, max_y, min_z, _max_z = world_bounds(objects)
    cx = (min_x + max_x) * 0.5
    cy = (min_y + max_y) * 0.5
    dz = -min_z

    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    merged = bpy.context.active_object
    merged.name = f"{char_id}_mesh"
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    merged.location.x -= cx
    merged.location.y -= cy
    merged.location.z += dz
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.context.view_layer.update()

    # 打印最终包围盒（供核对：高 / 脚底 / 前凸）
    min_x, max_x, min_y, max_y, min_z, max_z = world_bounds([merged])
    print(
        f"bounds {char_id}: x[{min_x:.3f},{max_x:.3f}] y[{min_y:.3f},{max_y:.3f}] z[{min_z:.3f},{max_z:.3f}]"
    )

    os.makedirs(OUT_DIR, exist_ok=True)
    out_path = os.path.join(OUT_DIR, f"{char_id}.glb")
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
    )
    print(f"exported {out_path}")


for char_id in CHARACTERS:
    export_character(char_id)

print("ALL_DONE")

"""
《折界跑酷 / Dimension Dash》P7 角色外观建模 / 导出脚本（Blender 5.3）。

在 Blender 的脚本编辑器里打开本文件并运行（或通过 MCP for Blender 的 execute_blender_code、
或 `blender --background --python art-source/blender/build_characters.py` 执行）。
产物：public/assets/models/prism.glb（2026-12-18 用户决定：只保留「棱镜 · Prism」，重锚 / 幽狐已删除）。

约定（与 scripts/check-assets.ts、docs/ASSET_PIPELINE.md 一致）：
- 1 unit = 1 m（Blender 默认单位）；
- 原点在脚底（导出后 glTF 中最低点 y = 0）且水平居中（x / z 包围盒中点 = 0）；
- 面朝 +Z（glTF）：游戏里角色朝跑动方向 +Z 前进、追尾相机在身后（z − 10）朝 +Z 看，
  所以模型的脸朝 glTF 的 +Z（Blender 的 -Y）——相机看到的是角色背面。面部 / 胸甲 / 眼睛放在 Blender -Y。
- 无 root motion（不导出动画 / 骨骼，只有静态网格；动画在游戏里程序化生成）；
- 站姿高度约 1.8m（与 CONFIG.player.standHeight 对齐），横向不超过 1.2m。

材质名约定（check-assets.ts 朝向校验用）：
  *_front_*（面部 / 胸甲 / 眼睛 / 面罩 / 熔核 / 鼻尖）→ 在 glTF +Z 一侧；
  *_back_*（背饰 / 浮游棱片）→ 在 glTF −Z 一侧。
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
    bsdf.inputs["Roughness"].default_value = 0.55
    bsdf.inputs["Metallic"].default_value = 0.1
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


def add_cyl(name, loc, radius, depth, material, vertices=8, rot=(0, 0, 0), radius2=None):
    bpy.ops.mesh.primitive_cone_add(
        vertices=vertices,
        radius1=radius,
        radius2=radius if radius2 is None else radius2,
        depth=depth,
        location=loc,
        rotation=rot,
    )
    return _finish(bpy.context.active_object, name, material)


def add_octa(name, loc, scale, material):
    """八面体：上下两个四棱锥（顶点数 4）"""
    sx, sy, sz = scale
    add_cone(name + "_top", (loc[0], loc[1], loc[2] + sz * 0.25), 0.0, sx * 0.5, sz * 0.5, material, vertices=4)
    add_cone(name + "_bot", (loc[0], loc[1], loc[2] - sz * 0.25), sx * 0.5, 0.0, sz * 0.5, material, vertices=4)


# 前方 = Blender -Y（导出后 = glTF +Z）。所有「前面」都放在 -Y。
# ---------------------------------------------------------------------------
# 棱镜 Prism：折面水晶人形（六棱下身 / 腰环 / 倒锥上身 / 胸甲光核 / 八面体头 + 头冠 /
#             肩部折棱 + 双臂 / 背后浮游棱片）
# ---------------------------------------------------------------------------
def build_prism(primary, secondary, accent, emission):
    h = STAND_HEIGHT
    p = make_material("prism_primary", primary, emission)
    s = make_material("prism_secondary", secondary, emission * 0.6)
    a = make_material("prism_front_accent", accent, emission * 1.4)
    b = make_material("prism_back_accent", accent, emission * 1.2)
    # 下身：六棱锥台（上窄下宽，底部贴地）
    add_cone("prism_skirt", (0, 0, h * 0.24), 0.34, 0.16, h * 0.48, s, vertices=6)
    # 腰环
    add_cyl("prism_waist", (0, 0, h * 0.5), 0.19, 0.07, a, vertices=6)
    # 上身：上宽下窄的倒锥台
    add_cone("prism_torso", (0, 0, h * 0.6), 0.17, 0.27, h * 0.17, p, vertices=6)
    # 胸甲光核（前方 -Y）
    add_box("prism_chest", (0, -0.2, h * 0.58), (0.2, 0.07, 0.22), a)
    # 头部：八面体 + 头冠 + 面部折片（前方 -Y）
    add_octa("prism_head", (0, 0, h * 0.77), (0.4, 0.4, h * 0.27), p)
    add_cone("prism_crown", (0, 0.02, h * 0.94), 0.17, 0.0, h * 0.17, p, vertices=4)
    add_box("prism_face", (0, -0.19, h * 0.77), (0.15, 0.05, 0.12), a)
    for side in (-1, 1):
        # 肩部折棱（左右小八面体）
        add_octa(f"prism_shoulder_{side}", (0.34 * side, 0, h * 0.68), (0.24, 0.26, 0.26), s)
        # 双臂：细长四棱柱，略外张
        add_box(
            f"prism_arm_{side}",
            (0.38 * side, 0, h * 0.48),
            (0.08, 0.14, h * 0.3),
            s,
            rot=(0, math.radians(-8 * side), 0),
        )
        # 背后浮游棱片（后方 +Y → -Z）
        add_octa(
            f"prism_back_shard_{side}",
            (0.26 * side, 0.24, h * 0.62),
            (0.16, 0.16, h * 0.34),
            b,
        )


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


def export_character(char_id, builder, primary, secondary, accent):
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


# 2026-12-18 起只导出棱镜（重锚 / 幽狐已按用户要求删除）
export_character("prism", build_prism, "#37f5d4", "#2f7dff", "#e8fffb")

print("ALL_DONE")

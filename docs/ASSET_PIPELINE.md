# 资产管线（ASSET_PIPELINE）

> P7 初稿：Blender / 外部素材从源文件到入包的流程，以及素材来源与许可登记表。
> 阶段定义见 `docs/PHASES.md`，目录结构见 `docs/FILE_STRUCTURE.md`。

---

## 1. 角色外观资产

当前只保留一个外观：**棱镜 Prism**（2026-12-18 用户决定删除重锚 Anchor / 幽狐 Wisp）。
外观**只负责视觉表现**：碰撞体始终是代码里的胶囊（`CONFIG.player.radius = 0.35`、`standHeight = 1.8`、
`slideHeight = 0.9`），速度 / 跳跃 / 二段跳 / 滑铲 / 变道共用同一份 `src/app/config.ts`。
外观配色与模型路径由 `src/gameplay/appearances.json` 数据驱动，不含任何数值属性；
旧存档里的 `anchor` / `wisp` 等未知 id 在读取时安全回退到 `prism`（2026-12-18 单外观后已移除 `entrance` / `silhouette` / `tagline` / `trail` 等仅供已删除外观卡使用的字段，主菜单的「外观选择」入口与界面也已移除）。

| 外观   | id       | 源文件（Blender 脚本生成）          | 运行时模型（`public/`）       | 材质主色                      |
| ------ | -------- | ----------------------------------- | ----------------------------- | ----------------------------- |
| 棱镜   | `prism`  | `art-source/blender/build_characters.py` | `public/assets/models/prism.glb`  | `#37f5d4` / `#2f7dff` / `#e8fffb` |

- `art-source/blender/`：源文件与生成脚本，**不入包**，但需要入库（建模可复现）。
- `public/assets/models/*.glb`：运行时唯一外部资产目录，Vite 原样拷贝进 `dist/assets/models/`，运行时零外链。
- 模型加载走 `src/assets/AssetLoader.ts`（`GLTFLoader` + `SkeletonUtils.clone`）；文件缺失 / 解析失败时
  回退到 `src/assets/ProceduralCharacter.ts` 的棱镜程序化模型（同名 12 节点、同枢轴、4 色纯色兜底材质；GLB 为 7 材质 28 张内嵌贴图），不阻塞界面。
- **当前版本（2026-12-19 v13 / v14 之后）**：`prism.glb` = **12 个网格节点**、7 材质 × 4 = 28 张内嵌贴图、**14292 三角面**、高 1.88m、约 1.74MB（`node scripts/check-assets.ts` 校验通过：高 1.88m / 脚底 y 0 / UV + 28 贴图内嵌）。节点为 `prism_torso / prism_head / prism_arm_l,r / prism_forearm_l,r / prism_leg_l,r / prism_shin_l,r / prism_foot_l,r`（原点在各自关节枢轴，面朝 +Z）；**v13 已移除 4 段披帛 `prism_ribbon_l1,l2,r1,r2`**。以下 v8 → v12 记录中的「16 节点 / 披帛 / 13336 三角面 / 1.73MB」等均为当时版本，现状以本段为准。
- **2026-12-19 建模 v8（人类跑者「棱镜 Prism」美术大升级：象牙白折纸机能外套 + 深靛蓝拼袖 / 束脚裤 + 动漫风五官 + 层次长发；历史记录）**：用户反馈「人物建模外观上还是可以提升 100 倍」，
  `prism.glb` 重做为蓝白撞色的动漫风跑者（脚本统计 13336 三角面 / 高 1.88m / 1.73MB / 7 材质 / 28 张内嵌贴图），当时为 **16 个网格节点**（含 4 段披帛，已于 v13 删除）：
  `prism_torso`（髋部枢轴：深靛蓝内搭 + 前襟 V 形敞开的象牙白短款开襟夹克（`open_loft` 壳面 + 门襟折边 + 低立领 + 颈后垂帽 + 后摆双燕尾）+ 腰带腰扣 + 2 层 × 左右棱晶翼饰）、
  `prism_head`（颈顶枢轴：动漫少年脸型 / 鼻 / 耳 / 腮红 + 杏眼 / 弧眉 / 微笑唇面片 + 深靛蓝层次长发（8 片偏分刘海 / 鬓发 / 羽状层次发束 / 高马尾 / 呆毛）+ 发圈晶饰与发夹）、
  `prism_arm_l / prism_arm_r`（肩部枢轴：象牙白肩育克 + 深靛蓝拼袖 + 袖外侧象牙白运动条与发光滚边）、
  `prism_forearm_l / prism_forearm_r`（肘部枢轴：深靛蓝袖管 + 象牙白罗纹袖口 + 发光腕环 + 象牙白露指手套背与手背晶标 + 皮肤手掌 / 四指 / 拇指）、
  `prism_leg_l / prism_leg_r`（髋部枢轴：深靛蓝束脚长裤大腿 + 外侧象牙白运动条）、
  `prism_shin_l / prism_shin_r`（膝部枢轴：长裤小腿 + 外侧条纹 + 象牙白罗纹束脚裤口）、
  `prism_foot_l / prism_foot_r`（踝部枢轴：象牙白运动鞋面 + 靛蓝鞋头 / 鞋跟包片 / 橡胶鞋底 + 鞋舌光条 / 鞋侧晶标，鞋底 y = 0）、
  `prism_ribbon_l1 / l2 / r1 / r2`（背后 2 段式披帛，第二段 0.50m）。
  材质仍 7 个：`prism_primary`（深靛蓝斜纹机能布：内搭 / 长裤 / 拼袖 / 腰带 / 鞋头鞋跟鞋底 / 手套）/ `prism_secondary`（象牙白折纸机能布：夹克 / 肩育克 / 领 / 帽 / 燕尾 / 袖口裤口 / 手套背 / 鞋面）/
  `prism_front_accent`（拉链 / 徽章 / 腕环 / 手背晶标 / 发饰 / 鞋舌 / 鞋标，+Z 侧）/ `prism_back_accent`（背翼 / 披帛，−Z 侧）/ `prism_skin`（皮肤）/ `prism_hair`（深靛蓝头发）/ `prism_eye`（杏眼 / 弧眉 / 微笑唇 / 腮红 2×2 面部图集），每材质 4 张内嵌贴图。
  ~~2026-12-19 第七批 v7（人类跑者初版：宝蓝夹克 + 墨青内搭束脚裤 / 8720 三角面 / 高 1.87m）已被 v8 取代。~~
- **2026-12-19 建模 v7（人类跑者「棱镜 Prism」：人脸 + 衣服 + 头发 + 程序化贴图）**：用户反馈「角色建模没有人脸、衣服、头发等人类特征」，
  `prism.glb` 重做为人类跑者（脚本统计 8720 三角面 / 高 1.87m / 1.7MB / 7 材质 / 28 张内嵌贴图），仍是 **16 个网格节点**：
  `prism_torso`（髋部枢轴：深墨青内搭 + 宝蓝短款运动夹克（立领 / 垂帽 / 发光拉链 / 胸口棱镜徽章 / 后摆双燕尾 / 左侧垂坠腰饰）+ 腰带腰扣 + 2 层 × 左右棱晶翼饰）、
  `prism_head`（颈顶枢轴：皮肤脸型 / 鼻 / 耳 / 眼眉嘴面片 + 深靛蓝发丝头发（发量 + 7 片刘海 + 鬓发 + 刺猬发束 + 高马尾 + 呆毛）+ 发圈 / 棱晶发夹）、
  `prism_arm_l / prism_arm_r`（肩部枢轴：夹克衣袖 + 袖外侧发光滚条）、
  `prism_forearm_l / prism_forearm_r`（肘部枢轴：袖管 + 露指手套袖口 + 发光腕环 + 手背护套 + 皮肤手掌 / 四指 / 拇指）、
  `prism_leg_l / prism_leg_r`（髋部枢轴：束脚长裤大腿 + 外侧运动条纹）、
  `prism_shin_l / prism_shin_r`（膝部枢轴：长裤小腿 + 外侧条纹 + 罗纹束脚裤口）、
  `prism_foot_l / prism_foot_r`（**踝部枢轴**：宝蓝运动鞋面 + 深色橡胶鞋底 + 鞋侧晶标，鞋底 y = 0）、
  `prism_ribbon_l1 / l2 / r1 / r2`（背后 2 段式披帛）。
  节点原点在各自关节枢轴（静止旋转 / 缩放为 1，只带节点平移），游戏里 `PlayerView` 按节点名重挂层级并驱动步态 / 摆臂；
  材质 7 个：`prism_primary`（内搭 + 长裤深墨青布料）/ `prism_secondary`（夹克 / 手套 / 鞋宝蓝）/ `prism_front_accent`（拉链 / 徽章 / 腕环 / 发饰 / 鞋标，+Z 侧）/
  `prism_back_accent`（背翼 / 披帛，−Z 侧）/ `prism_skin`（皮肤）/ `prism_hair`（深靛蓝头发）/ `prism_eye`（眼睛 / 眉毛 / 嘴面部图集），每个材质带 4 张内嵌贴图（见 §1.2）。
  ~~2026-12-19 第六批 v6（棱角分明折面战甲 + 16 张贴图 / 4600 三角面 / 高 1.88m）已被 v7 取代（保留 UV / 贴图管线）。~~
- **2026-12-19 建模 v6（棱角分明折面造型 + 程序化贴图）**：用户反馈「外观还是不好看，要特征鲜明、棱角分明 + 完成人物贴图」，
  `prism.glb` 全部改为低边数硬折面放样（`smooth=False`、8–12 边超椭圆截面），**16 个网格节点**（脚本统计 4600 三角面 / 高 1.88m / 1.9MB）：
  `prism_torso`（髋部枢轴，硬折面躯干底衣 / 折面胸甲 V 形下探 + Λ 折脊 + 胸前 V 形棱光嵌条 / 立领 + 颈后领翼 / 腰带 / 胸核与领口腰扣晶饰 /
  硬折双燕尾 + 两侧髋甲 + 前开衩垂甲 + 左侧垂坠腰饰 / **背后 6 片扇形棱晶翼**）、
  `prism_head`（颈顶枢轴，多面盔体 / V 形折线双层护目镜（外框 + 发光镜片）/ 额心晶 / 护颊甲 / 后掠耳翼 / 太阳穴短棱 / 三叉风卷头冠）、
  `prism_arm_l / prism_arm_r`（肩部枢轴，硬折面上臂 + 棱甲肩盖 + 双层后掠肩翼 + 肩顶晶刺）、
  `prism_forearm_l / prism_forearm_r`（肘部枢轴，棱面护臂 / 肘后尖刃 / 护腕环 / 连指手掌 + 拇指 / 腕刃）、
  `prism_leg_l / prism_leg_r`（髋部枢轴，硬折面大腿 + 外侧棱甲 + 正面折甲片）、
  `prism_shin_l / prism_shin_r`（膝部枢轴，硬折面小腿 / 菱形膝盾 + 膝晶 / 前胫棱脊护胫 + 小腿后掠鳍 / 踝口护环）、
  `prism_foot_l / prism_foot_r`（**踝部枢轴**，硬折面战靴 + 脚背棱脊 + 深色鞋底，鞋底 y = 0）、
  `prism_ribbon_l1 / l2 / r1 / r2`（背后 2 段式披帛，二级摆动，柔和飘逸与硬甲对比）。
  节点原点在各自关节枢轴（静止旋转 / 缩放为 1，只带节点平移），游戏里 `PlayerView` 按节点名重挂层级并驱动自然步态（步态沿用 v5）；
  材质 4 个：`prism_primary`（机能底衣）/ `prism_secondary`（折纸硬甲）/ `prism_front_accent`（面罩 / 胸核 / 嵌条 / 膝晶，+Z 侧）/ `prism_back_accent`（背棱翼 / 披帛，−Z 侧），
  每个材质带 4 张内嵌贴图（见 §1.2）。
  ~~2026-12-19 第五批 v5（有机流线 16 节点 / 11778 三角面 / 高 1.84m，无贴图）已被 v6 取代；2026-12-18 第四批 6 节点 / 3144 三角面版本已被 v5 取代。~~

### 1.2 程序化贴图（`art-source/blender/prism_textures.py`）

Blender 自带 numpy 在导出前生成 **7 材质 × 4 = 28 张**贴图（v7 新增 `skin` / `hair` / `eye`；临时目录 → 打包进 GLB → 删除临时文件，仓库只留 GLB）：

| 贴图        | 分辨率 / 格式         | 色彩空间 / 用途                                                      | glTF 对应                   |
| ----------- | --------------------- | -------------------------------------------------------------------- | --------------------------- |
| baseColor   | 1024² JPEG            | sRGB，底色 / 图案                                                    | `baseColorTexture`          |
| emissive    | 1024² JPEG            | sRGB，自发光图案（运行时由 `PlayerView` 做呼吸 / 受击闪红）           | `emissiveTexture`（factor = [1,1,1]） |
| ORM         | 512² JPEG             | Non-Color：G = roughness、B = metallic（R 恒 1）                      | `metallicRoughnessTexture`  |
| normal      | 512² JPEG             | Non-Color：切线空间法线（由高度场周期差分生成）                       | `normalTexture`             |

七套图案（v12 纸感画风统一：整体低金属度、高粗糙度、低频假 AO 斑驳、`paper_grain()` 纸纤维颗粒法线、主色与滚边降饱和）：`primary` 灰蓝靛色斜纹机能布 + 拼缝车线 + 弱莫兰迪青 V 形运动纹；`secondary` 象牙白折纸机能布 + 折纸切面明暗 + 灰蓝细折线 + 柔青微滚边；
`front` 冰白冰晶 + 青 / 蓝 / 紫 / 品红 / 金棱镜色散；`back` 深蓝 → 青 → 冰白 → 尾端彩虹光谱 + 星屑（披帛 / 背棱翼共用）；
`skin` 暖肤色 + 细微肤质；`hair` 深靛蓝发丝 + 冰青挑染高光 + 发梢渐亮（低光泽发丝）；`eye` 面部细节图集 2×2（左上杏眼：杏眼开口 + 大青蓝渐变虹膜 / 放射纹理 /
瞳孔 / 双高光 / 粗上睫毛 + 眼线 + 双眼皮褶 + 眼影；右上弧眉；右中微笑唇；右下腮红）。
UV 约定：放样 `u = 环向占比 × u_repeat`、`v = 局部 z × v_scale`（无缝平铺）；棱片 / 头发 / 布片 `u = 菱形截面周长（左→上→右→下）`、`v = 沿脊长度归一化（根 → 尖/尾）`；
面部细节面片 `Part.card()` 按 `uv_rect` 取样图集；披帛 `u = 横向`、`v = 沿长度（根 → 尾）`。
在已打开的 Blender 会话里反复执行脚本时会 `importlib.reload(prism_textures)`，确保修改贴图代码后立即生效。

### 1.1 GLB 入包规范（`scripts/check-assets.ts` 校验）

| 项               | 约定                                                                                              |
| ---------------- | ------------------------------------------------------------------------------------------------- |
| 单位             | **1 unit = 1 m**（Blender 默认单位）；站立高度 1.4–2.3 m（棱镜 1.88 m）                            |
| 原点             | **在脚底**：最低点 `y = 0`（±0.05 m），水平居中（x / z 包围盒中点 ≈ 0，x 左右对称）                  |
| 朝向             | **面朝 +Z**（glTF）：游戏里角色朝跑动方向 +Z 前进、追尾相机在身后（z − 10）朝 +Z 看 → 相机看到背面。面部 / 胸甲 / 眼睛放在 +Z 侧（Blender −Y），用材质名 `*_front_*` / `*_back_*` 标记供校验 |
| root motion      | **无**：不导出 `animations` / `skins`（动画在游戏里按部件节点程序化生成）                             |
| 网格             | **允许分部件**（每部件一个 `PRIMITIVE` 网格节点、平铺在场景根下，节点只有平移 = 关节枢轴，无旋转 / 缩放）；同色零件合并；不导出相机 / 灯光；`export_yup=True` 标准 glTF 朝向 |
| UV               | **所有 primitive 必须带 `TEXCOORD_0`**（无 UV 会被 `check-assets` 判失败）                            |
| 贴图             | **4 个材质各带 4 类内嵌贴图**（baseColor / emissive / metallicRoughness / normal），图片必须打包在 GLB 的 BIN 中（`image.bufferView`，无外部 uri、无运行时外链） |
| 碰撞             | 不从 Blender 导入碰撞网格（FILE_STRUCTURE 硬规则 7）                                               |

校验命令：

```bash
node scripts/check-assets.ts
```

当前结果（2026-12-19 建模 v8 后；Blender 5.3 无头 / MCP 均可复现）：

```text
✓ prism.glb：高 1.88m | 脚底 y 0.000m | x 对称误差 0.000 | 前侧 z 0.060 | 后侧 z -0.228 | 三角面 3247 | UV + 28 贴图内嵌
```

> 「三角面 3247」是 `check-assets.ts` 的既有口径（POSITION accessor 顶点数 / 3）；脚本 `loop_triangles` 统计的实际三角面为 14292（v14 移除燕尾并改细裤线后；当前为 12 节点：`prism_torso / prism_head / prism_arm_l,r / prism_forearm_l,r / prism_leg_l,r / prism_shin_l,r / prism_foot_l,r`）。
> 校验读取每个根节点的平移并加到本地顶点上（分部件导出的枢轴平移已计入）；因此部件节点**只能有平移**，不要带旋转 / 缩放。
> 校验项：`unitMeter` / `originAtFeet` / `facingPlusZ` / `backGeometryOnMinusZ` / `noRootMotion` / `hasMesh` / `uvOnAllPrimitives` / `texturedMaterials` / `texturesEmbedded`。

---

## 2. Blender 建模 / 导出流程

环境：Blender **5.3.0**（`D:\Tools\Blender\blender-5.3.0-windows-x64\blender.exe`）。

1. 修改 `art-source/blender/build_characters.py`（几何 / 材质节点 / 导出）与 `art-source/blender/prism_textures.py`（numpy 程序化贴图）。
2. 重新生成棱镜 GLB：

   ```powershell
   & 'D:\Tools\Blender\blender-5.3.0-windows-x64\blender.exe' --background --python art-source\blender\build_characters.py
   ```

   脚本会：清空场景 → `prism_textures.generate_textures()` 在临时目录生成 28 张贴图（7 材质 × baseColor 1024² JPEG / emissive 1024² JPEG / ORM 512² JPEG / normal 512² JPEG）→
   为 7 材质建 Principled BSDF 节点树（Base Color / Emission Color 贴图，ORM 经 Separate Color 接 Roughness(G) / Metallic(B)，Normal 经 Normal Map 节点）→
   用 bmesh 生成 12 个关节部件（平滑放样 loft / 椭球 sphere / 八面体晶饰 octa / 菱形截面棱片 blade / 面部细节面片 card，全部写入 UVMap；v13 起不再生成披帛 ribbon）→
   每部件一个多材质网格对象（对象原点 = 关节枢轴，顶点为相对枢轴的本地坐标，无旋转 / 缩放）→
   整体水平居中（x / Blender y 包围盒中点归零）并让脚底贴 z = 0 →
   `export_scene.gltf(export_format='GLB', use_selection=True, export_apply=True, export_animations=False,
   export_skins=False, export_cameras=False, export_lights=False, export_yup=True, export_image_format='AUTO')`
   （JPEG 原样打包进 GLB）→ 清理临时目录与图像数据块。
   全流程也可用 Blender MCP（端口 9876）在打开的 Blender 5.3 里执行
   `runpy.run_path(r'art-source/blender/build_characters.py', run_name='__main__')`（`look` 多视角预览 / 核对；脚本会 reload `prism_textures` 以吃到最后修改）。
3. 跑 `node scripts/check-assets.ts` 确认棱镜 GLB 满足入包规范（含 UV / 贴图检查）。
4. 跑 `node scripts/smoke-browser.ts --scenario p7` 看游戏内效果（角色朝向 / 尺寸 / 贴图）；模型与动作可用 Blender MCP 的 `look` 多视角核对（原临时预览页 `char-preview.html` 与可选的 `scripts/preview-assets.ts` 已删除，不入库）。

### 2.1 后续接入更高精度模型（如绑定 / 动画）

- 只需把新 GLB 放到 `public/assets/models/<id>.glb` 并保持上述规范（同尺寸 / 同原点 / 同朝向 / 无 root motion），
  `AssetLoader` 会优先用 GLB，失败回退程序化。
- 若引入骨骼动画：导出 `skins` + 动画片段（非 root motion），在 `PlayerView` 里用 `AnimationMixer` 播放；
  `check-assets.ts` 的 `noRootMotion` 需改为「检查是否存在位移根骨」；`SkeletonUtils.clone` 已就位。
- 何时不满足规范：`unitMeter` / `originAtFeet` / `facingPlusZ` / `backGeometryOnMinusZ` / `noRootMotion` / `hasMesh`
  的任一检查失败都会让 `check-assets` 报错。

### 2.2 MCP for Blender（可选）

- 插件 Add-on **固定 2.2.4**（`%APPDATA%\Blender Foundation\Blender\5.3\scripts\addons\blender_mcp.py`），
  **不要**执行 `uvx mcp-for-blender install-addon` 或升级到 2.5.0（协议版本不匹配）。
- 需用户在 Blender 里点 **Start MCP Server**（端口 9876）后 MCP 工具才可用；本脚本也可脱离 MCP 用
  `blender --background --python` 直接运行（本次导出就是无头执行）。

---

## 3. 素材来源与许可登记表

| 资产                | 来源                                         | 作者 / 版权          | 许可     | 修改说明                                   |
| ------------------- | -------------------------------------------- | -------------------- | -------- | ------------------------------------------ |
| `prism.glb`（含 28 张内嵌贴图） | 本项目自建（`build_characters.py` 程序化几何 + `prism_textures.py` numpy 程序化贴图） | 折界跑酷项目         | 项目自有 | 2026-12-17 由脚本生成；2026-12-18 重导；2026-12-19 v5 → v6（折面战甲）→ v7（人类跑者）→ v8 美术升级 → v12 纸感统一 → **v13 移除 4 段披帛、v14 修正背部观感（当前：12 节点 / 14292 三角面 / 高 1.88m / 约 1.74MB / 7 材质 28 贴图）** |
| 主题 / 障碍 / 赛道   | 全部代码生成（three.js 基础几何 + 程序化贴图） | 折界跑酷项目         | 项目自有 | 无外部素材                                 |
| 音频（BGM + 20 个 SFX） | `public/audio/`（BGM Juhani Junkala《5 Chiptunes (Action)》；SFX SaturaLabs / Joth / Kenney Interface·Impact·Digital·UI / Aeva《Plumber Jump》） | 各原作者（见 `public/audio/CREDITS.txt`） | **CC0 1.0** | 裁短 / 高通 / 升调 / 转 OGG 等，映射与修改说明见 `public/audio/CREDITS.txt` |
| 速度风声 / 恢复音    | 运行时 WebAudio 合成（P8）                    | 折界跑酷项目         | 项目自有 | 白噪声带通滤波 + triangle 振荡器，无外部素材 |
| 字体                | 系统字体栈（不打包字体文件）                  | —                    | —        | —                                          |

当前**没有**任何 CC-BY / NC / ND 外部素材；全部第三方素材为 CC0 1.0（来源与映射登记在 `public/audio/CREDITS.txt`）。若后续引入 CC-BY 素材，必须在此表登记作者、来源、协议与修改说明，并在 `README.md` 的「第三方素材与许可」同步。

---

## 4. 禁止事项

- 不使用版权不明、未授权、NC / ND / SA 素材；CC0 / PD 可直接用，CC-BY 必须登记署名。
- 不导出 root motion、不把碰撞网格放进 GLB。
- 不做运行时网络请求：模型只从 `public/assets/models/` 本地打包加载。

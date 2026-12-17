# 资产管线（ASSET_PIPELINE）

> P7 初稿：Blender / 外部素材从源文件到入包的流程，以及素材来源与许可登记表。
> 阶段定义见 `docs/PHASES.md`，目录结构见 `docs/FILE_STRUCTURE.md`。

---

## 1. 角色外观资产

三个外观（棱镜 Prism / 重锚 Anchor / 幽狐 Wisp）**只负责视觉表现**：碰撞体始终是代码里的胶囊
（`CONFIG.player.radius = 0.35`、`standHeight = 1.8`、`slideHeight = 0.9`），速度 / 跳跃 / 二段跳 / 滑铲 / 变道
三个外观共用同一份 `src/app/config.ts`。外观选择、配色、出场动画由 `src/gameplay/appearances.json` 数据驱动，
不含任何数值属性。

| 外观   | id       | 源文件（Blender 脚本生成）          | 运行时模型（`public/`）       | 材质主色                      |
| ------ | -------- | ----------------------------------- | ----------------------------- | ----------------------------- |
| 棱镜   | `prism`  | `art-source/blender/build_characters.py` | `public/assets/models/prism.glb`  | `#37f5d4` / `#2f7dff` / `#e8fffb` |
| 重锚   | `anchor` | 同上                                | `public/assets/models/anchor.glb` | `#ffb057` / `#c2451e` / `#ffe9c7` |
| 幽狐   | `wisp`   | 同上                                | `public/assets/models/wisp.glb`   | `#b388ff` / `#ff5fa2` / `#f3e8ff` |

- `art-source/blender/`：源文件与生成脚本，**不入包**，但需要入库（建模可复现）。
- `public/assets/models/*.glb`：运行时唯一外部资产目录，Vite 原样拷贝进 `dist/assets/models/`，运行时零外链。
- 模型加载走 `src/assets/AssetLoader.ts`（`GLTFLoader` + `SkeletonUtils.clone`）；文件缺失 / 解析失败时
  回退到 `src/assets/ProceduralCharacter.ts` 的程序化模型（三个外观都有对应造型），不阻塞界面。

### 1.1 GLB 入包规范（`scripts/check-assets.ts` 校验）

| 项               | 约定                                                                                              |
| ---------------- | ------------------------------------------------------------------------------------------------- |
| 单位             | **1 unit = 1 m**（Blender 默认单位）；站立高度 1.4–2.3 m（三个角色 1.62 / 1.74 / 1.84 m）          |
| 原点             | **在脚底**：最低点 `y = 0`（±0.05 m），水平居中（x / z 包围盒中点 ≈ 0，x 左右对称）                  |
| 朝向             | **面朝 +Z**（glTF）：游戏里角色朝跑动方向 +Z 前进、追尾相机在身后（z − 10）朝 +Z 看 → 相机看到背面。面部 / 胸甲 / 眼睛放在 +Z 侧（Blender −Y），用材质名 `*_front_*` / `*_back_*` 标记供校验 |
| root motion      | **无**：不导出 `animations` / `skins`（动画在游戏里程序化生成）                                     |
| 网格             | 单网格、尽量少材质（合并同色零件）；不导出相机 / 灯光；`export_yup=True` 标准 glTF 朝向              |
| 碰撞             | 不从 Blender 导入碰撞网格（FILE_STRUCTURE 硬规则 7）                                               |

校验命令：

```bash
node scripts/check-assets.ts
```

三个 GLB 当前结果（2026-12-17）：

```text
✓ prism.glb：高 1.84m | 脚底 y 0.000m | x 对称误差 0.000 | 前侧 z 0.195 | 后侧 z -0.220 | 三角面 70
✓ anchor.glb：高 1.62m | 脚底 y 0.000m | x 对称误差 0.000 | 前侧 z 0.170 | 后侧 z -0.230 | 三角面 177
✓ wisp.glb：高 1.74m | 脚底 y 0.000m | x 对称误差 0.000 | 前侧 z 0.460 | 后侧 z -0.243 | 三角面 69
```

`scripts/check-assets.ts` 是零依赖脚本（纯 Node 解析 GLB 二进制 + accessor 顶点），只读 `public/assets/models/`。
它同时可被 CI 或本地脚本调用；失败退出码为 1。

---

## 2. Blender 建模 / 导出流程

环境：Blender **5.3.0**（`D:\Tools\Blender\blender-5.3.0-windows-x64\blender.exe`）。

1. 修改 `art-source/blender/build_characters.py`（纯 Python，无额外依赖；只使用 `bpy` 的内置 primitive）。
2. 重新生成三个 GLB：

   ```powershell
   & 'D:\Tools\Blender\blender-5.3.0-windows-x64\blender.exe' --background --python art-source\blender\build_characters.py
   ```

   脚本会：清空场景 → 按外观拼基础几何 → 合并为单网格 → 把包围盒最低点贴到 `z = 0` 并水平居中 →
   `export_scene.gltf(export_format='GLB', use_selection=True, export_apply=True, export_animations=False,
   export_skins=False, export_cameras=False, export_lights=False, export_yup=True)`。
3. 跑 `node scripts/check-assets.ts` 确认三个 GLB 都满足入包规范。
4. 跑 `node scripts/smoke-browser.ts --scenario p7` 看游戏内效果（角色朝向 / 尺寸）。

> 可选：`scripts/preview-assets.ts` 用 Blender 无头模式渲染三视角 PNG 到 `.screenshots/models/`（仅人工核对，
> 不入库；渲染参数对未打灯的纯色材质不友好，仅供参考）。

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
| `prism.glb`         | 本项目自建（`build_characters.py` 程序化几何） | 折界跑酷项目         | 项目自有 | 2026-12-17 由脚本生成；可复现              |
| `anchor.glb`        | 同上                                         | 折界跑酷项目         | 项目自有 | 同上                                       |
| `wisp.glb`          | 同上                                         | 折界跑酷项目         | 项目自有 | 同上                                       |
| 主题 / 障碍 / 赛道   | 全部代码生成（three.js 基础几何 + 程序化贴图） | 折界跑酷项目         | 项目自有 | 无外部素材                                 |
| 字体                | 系统字体栈（不打包字体文件）                  | —                    | —        | —                                          |

当前**没有**任何 CC-BY / 外部第三方素材；若后续引入，必须在此表登记作者、来源、协议与修改说明，
并在 `README.md` 的「第三方素材与许可」同步。

---

## 4. 禁止事项

- 不使用版权不明、未授权、NC / ND / SA 素材；CC0 / PD 可直接用，CC-BY 必须登记署名。
- 不导出 root motion、不把碰撞网格放进 GLB。
- 不做运行时网络请求：模型只从 `public/assets/models/` 本地打包加载。

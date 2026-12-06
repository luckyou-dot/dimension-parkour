# 折界跑酷 / Dimension Dash

无尽跑酷原型：角色始终自动向前奔跑，在「3D 三车道」与「2D 侧视」之间**自动切换**，用跳跃、二段跳、滑铲和变道穿过障碍，收集金币与星星得分。撞上障碍只会短暂掉速，掉出赛道才结束本轮。

> **当前完成度：P2 已完成并通过审查**（自动前进、基础变道、三车道、3D 相机跟随、最小 HUD、速度感反馈、Esc 暂停）；下一阶段 P3（跳跃 / 滑铲 / 变道接入、Stumble 与死亡），尚未开始。
> 阶段划分、进度、已确认的设计决策与交接说明见 [docs/PHASES.md](docs/PHASES.md)（新对话先读该文件的「当前进度与交接」一节），目录规范见 [docs/FILE_STRUCTURE.md](docs/FILE_STRUCTURE.md)，数值依据见 [docs/BALANCE.md](docs/BALANCE.md)。

## 操作

| 按键  | 行为                                       |
| ----- | ------------------------------------------ |
| W     | 跳跃；空中再按一次 = 二段跳                |
| S     | 滑铲（按住保持低姿态，头顶无障碍才能站起） |
| A / D | 3D 模式向左 / 右变道；2D 模式无效          |
| Esc   | 暂停；再次按下继续                         |
| R     | 结算界面重开本轮                           |
| F1    | 调试面板（仅开发构建）                     |

角色自动前进：**没有**前进 / 停止 / 倒退键，也**没有**手动 2D/3D 切换键。

> 当前只完成到 P2：A/D 变道与 Esc 暂停已可用；W/S 已按规范映射为跳跃 / 滑铲、R 为结算重开，动作分别在 P3 / P7 实装。

## 运行

环境：Node.js `v26.14.0` LTS（`^22.12 || ^24 || >=26` 均可）、pnpm `11.x`。

```bash
pnpm install
pnpm dev        # 开发服务器，打开终端提示的地址
pnpm build      # 产出静态文件到 dist/
pnpm preview    # 预览构建产物
```

质量检查：

```bash
pnpm typecheck  # tsc --noEmit（应用代码 + 配置/脚本）
pnpm lint       # eslint（含类型感知规则）
pnpm test       # vitest run
pnpm format     # prettier --write .
```

构建产物是纯静态站点（`base: './'`），可直接部署到云服务器或任意静态托管的任意子路径。

## 开发期验证

浏览器验证用工程内的零依赖脚本（无头 Chrome/Edge + DevTools 协议）：

```bash
pnpm dev                                   # 另开一个终端
node scripts/smoke-browser.ts              # 页面状态 + F1 面板文本 + 控制台 + 截图
node scripts/smoke-throttle.ts --rate 6    # CPU 降速 6×，验证单帧逻辑步 ≤ 6
```

浏览器路径可用环境变量 `CHROME_PATH` 指定。注意无头环境是软件渲染，FPS 不具参考性。

## 目录

完整目录树、模块职责与编码约定见 [docs/FILE_STRUCTURE.md](docs/FILE_STRUCTURE.md)。

## 假设

全局假设与待确认项统一登记在 [docs/PHASES.md](docs/PHASES.md) 附录 A；每阶段的数值调参记录见 [docs/BALANCE.md](docs/BALANCE.md)，P8 定稿时汇总到本节。

## 第三方素材与许可

当前**没有任何外部素材**：几何体、材质、贴图全部由代码程序化生成。

P7 计划用 Blender 制作三个角色外观的 `.glb`（源文件在 `art-source/blender/`，入包文件在 `public/assets/models/`），届时在本节与 [docs/ASSET_PIPELINE.md](docs/ASSET_PIPELINE.md) 登记来源、作者、协议与修改说明。

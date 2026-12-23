# 验收清单（ACCEPTANCE）— 折界跑酷 / Dimension Dash

> P8 交付验收记录（2026-12-28）。每项给出**证据**（命令、测试名、脚本场景、实测数值或截图路径）。
> 环境：Windows / Node v26.14.0 / pnpm 11.20.0 / Chrome（无头 SwiftShader 软件渲染，FPS 不具参考性）。

## 1. 质量门

| 项目 | 结果 | 证据 |
| --- | --- | --- |
| `pnpm typecheck` | 通过 | `tsc --noEmit -p tsconfig.json && tsc --noEmit -p tsconfig.node.json` 无输出 |
| `pnpm lint` | 通过 | `eslint .` 无输出 |
| `pnpm test` | 通过 | **35 文件 / 355 用例全绿**（新增 `tests/unit/render/effects.test.ts`、`tests/sim/run3000m.test.ts`；扩充 `chunkSolver.test.ts` live 入口回归、`chunkView.test.ts` BatchedMesh 2D 批次、`audioAssets.test.ts` 风声 / 恢复音无 window 安全；第三十三批新增 `powerUps.test.ts` 稀有道具防重复、`obstacleDimension.test.ts` 2D 断崖开口回归；第三十四批新增 `chunkView.test.ts` 3D 槽位裁剪 / 起跑前路面补丁回归） |
| `pnpm build` | 通过 | 128 模块，`dist/assets/index-*.js` 约 980 kB（gzip 267 kB，仅体积提示），`dist/index.html` 0.56 kB |
| `pnpm preview` | 待用户实机确认 | 构建产物为纯静态站点（`base: './'`） |

## 2. 浏览器冒烟（无头 Chrome + CDP）

| 场景 | 命令（dev 服务器 `--url http://127.0.0.1:5176/`） | 结果 |
| --- | --- | --- |
| basic | `node scripts/smoke-browser.ts --wait 2500 --out .screenshots/p8-basic` | 页面加载正常、菜单可渲染、**0 异常**；`devSnapshot()` 可读（菜单 low 档 109 draw / 71.4k 三角面） |
| p4（换维全链路） | `--scenario p4 --wait 500 --out .screenshots/p8-p4` | **17 / 17 checks 全 true**（预警 / 转镜 / 保护 / 登场起点 8% / 稳定 2D 31% / 2D 锁中道 / A/D 无效 / 切回 3D 切点 `--` / 稳定 3D 50% / A/D 恢复 / 速度连续） |
| p7（完整界面流程） | `--scenario p7 --wait 1500 --out .screenshots/p8-p7` | **17 / 17 checks 全 true**（含新增 `effectsAppliedFromSettings`：设置页关屏幕震动 + 开减少动态效果后 `devSnapshot().effects` 实时反映；存档恢复 / 重试 / 结算 / 暂停冻结全部通过），0 异常 |
| p8（浏览器实跑 ≥3000m） | `--scenario p8 --wait 1500 --out .screenshots/p8-3000m` | **10 / 10 checks 全 true**：最近两次实跑到达 3015–3077m、到达时存活、自动驾驶 132–139 次规划 0 失败、3D 与 2D 都出现、换维 22 次、HUD 可见、渲染统计中位数在预算内（63–67 次采样：中位 121–128 draw / 74.5–77.5k 三角面，峰值 164–172 draw / 88.8–93.7k 三角面）、无外链资源、0 异常 |
| throttle（CPU 降速 6×） | `node scripts/smoke-throttle.ts --rate 6` | `maxSteps = 6`（≤ 6，单帧固定逻辑步被 delta 上限钳制），无异常 |

截图目录：`.screenshots/p8-basic/`、`.screenshots/p8-p4/`、`.screenshots/p8-p7/`、`.screenshots/p8-3000m/`（均为本地临时产物，不随仓库提交）。

## 3. 连续跑 ≥3000m / 无必死组合 / 无对象堆积

- **无头整局模拟**（`tests/sim/simulateRun.ts`，零渲染，真实玩法系统 + Autopilot，固定 60Hz）：

  | 种子 | 到达距离 | 死亡 | 受击 | 规划失败 | 换维次数 | 得分 | 金币 / 星星 / 宝石 | 活跃 chunk 峰值 | 拾取物峰值 | 飞行物峰值 |
  | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
  | 20261228 | 3000.2m | 无 | 0 | 0 | 21 | 17315 | 716 / 11 / 8 | 11 | 165 | 1 |
  | 20261229 | 3000.2m | 无 | 0 | 0 | 21 | 12992 | — | — | — | — |

  命令：`node scripts/sim-run.ts --seed 20261228 --distance 3000`（输出 JSON，`ok: true` 退出码 0）。
  另外对 12 个连续种子（20261230–20261241）做 ≥3000m 扫描：全部到达、无死亡、无受击、无规划失败。
- **对象数量有界**：飞行物为固定 4 槽对象池（峰值 1）；活跃 chunk 峰值 11（`SLOT_COUNT`）；拾取物峰值 165（随 chunk 回收同步裁剪）；`tests/sim/run3000m.test.ts` 已锁定 `maxActiveChunks ≤ 16`、`maxPickups ≤ 500`、`maxProjectiles ≤ 4`。无头模拟运行期间无持续增长迹象（单进程堆内存增量约 15–26 MB，为 Vite SSR 模块加载与 JIT 波动，非逐帧累积）。
- **浏览器实跑**：`--scenario p8` 最近两次实跑 3015–3077m 存活，22 次换维，0 异常（见 §2）。

## 4. 运行时零外链请求

- `--scenario p8` 用 `performance.getEntriesByType('resource')` 检查：除 `127.0.0.1` 本地资源外**无任何外部来源请求**（`noExternalResources: true`）。
- 字体为系统字体栈；贴图程序化生成；模型 `public/assets/models/prism.glb` 本地打包；音频 `public/audio/` 本地打包。

## 5. 性能

实测方式：无头 Chrome + SwiftShader 软件渲染、1280×720、3D 游玩首段（`?skipMenu=1&god=1&fx=...`，每档重复 3 次取中位数；随机种子不同，三角面有约 ±1 万波动），`Renderer.renderStats` 统计**含阴影与后期 pass 的整帧总计**。

| 画质档 | draw call | 三角面 | 说明 |
| --- | --- | --- | --- |
| low | 115 | 87.1k | 关闭合成器与阴影 |
| medium | 122 | 95.5k | 1024² 隔帧阴影 + 低分辨率后期 |
| high | 124 | 96.8k | 2048² 每帧阴影 + 完整后期（MSAA 2x） |
| 2D 视角（low，2500m 后 33 次采样） | 平均 121 / 峰值 148 | ~55–60k | 2D 正交视野裁剪后场景实例大幅减少 |

- **3000m 全程浏览器实跑（low 档，`--scenario p8`，两次实跑各 63–67 次运行中采样）**：draw call 中位数 **121–128**、三角面中位数 **74.5–77.5k**；峰值 164–172 draw / 88.8–93.7k 三角面（3D 段，飞行物预警在场时约 +16–19 次绘制）；3D 稳态（无飞行物）平均约 140、2D 平均约 121。
- 目标「draw call < 150、三角面 < 100k」：**首段三档与全程中位数均达标**；3000m 后期在飞行物预警的 2–3 秒内出现约 150–172 的瞬态峰值（已如实记录，见 §7 第 6 条）。优化前 high 约 151 / 103k；经 BatchedMesh 路侧 / 近景、合并路面条带、远景合并（每层 1 次绘制）、角色阴影代理、光环晶片实例化、空拾取物不提交、槽位 / 障碍 / 装饰远距裁剪、障碍装饰件 78m 外 LOD 后降至上表数值。
- 像素比上限：high ≤ 2（像素预算钳制）、medium ≤ 1.5、low ≤ 1（`QualityGovernor` 预设不变）。
- **「1080p 中端集显 ≥ 55 FPS」**：无头软件渲染 FPS 不具参考性，无法在此环境给出真实 GPU 帧率；需用户在实机（中端集显 / 1080p）确认。低画质档已在代码上关闭合成器与阴影以保障集显帧率。

## 6. P8 功能验收

| 项 | 状态 | 证据 |
| --- | --- | --- |
| 受击反馈：受击闪红 0.25s、镜头轻震、色差脉冲 | ✅ | `PlayerView.hurtFlash` + `Effects.addShake / pulseChromatic`（受击 0.45 / 护盾破碎 0.55 / 死亡 0.75）；`effects.test.ts` 验证位移 / 滚转与衰减归零；HUD 为极简版无速度条，速度数值随受击下降并在恢复后回升，恢复时播放 `playRecover()` 双音 |
| 程序化动画：跳跃拉伸 / 落地压缩 / 跑动摆动 / 滑铲前倾压低 | ✅ | `PlayerView` 既有实现（拉伸 / 压缩 / 摆动 / 第十四批定稿前倾低姿滑铲 + `playerSlide.test.ts`） |
| 速度感完整化：风线密度 / 长度、动态模糊、速度风声 | ✅ | `SpeedLines` 88 条 / 2.2–5.4m / 脉动；`Renderer` 高速边缘径向拉伸随速度比例；`AudioManager` 循环噪声风声随速度 / 主音量 / 暂停变化；`effects.test.ts` + `audioAssets.test.ts` 锁定 |
| 「减少动态效果」开关 | ✅ | 关闭镜头震动、色差脉冲、动态模糊（速度径向拉伸归零）、风线整体 / 逐条脉动与 2D 速度线脉动（冻结并收短 0.82×）；受击红晕与提示保留；`p7` 的 `effectsAppliedFromSettings` 验证设置实时生效；换维 FOV / 投影过渡属于核心玩法表现，未做收敛（如实记录） |
| 「屏幕震动」开关 | ✅ | 关闭后 `Effects` 不再叠加任何位移 / 滚转并立即清零（`effects.test.ts`） |
| 性能优化与实测 | ✅ | 见 §5；`ChunkView` / `ThemeManager` / `PlayerView` / `ObstacleView` / `PickupView` / `paperKit` 优化项见 `docs/PHASES.md` P8 条目 |
| 完整自测（headless 3000m + 浏览器 ≥3000m） | ✅ | 见 §2 / §3；dev-only `?autopilot=1`、`?turbo=N`、`devSnapshot()` |
| 文档定稿 | ✅ | `README.md`、`docs/GDD.md`（新建）、`docs/ACCEPTANCE.md`（本文，新建）、`docs/TECH_DESIGN.md`、`docs/ASSET_PIPELINE.md`、`docs/CHUNK_FORMAT.md`、`docs/BALANCE.md`、`docs/PHASES.md`、`docs/FILE_STRUCTURE.md` |
| 第三方素材与许可 | ✅ | 全部素材 CC0 1.0（`public/audio/CREDITS.txt`：BGM Juhani Junkala；SFX SaturaLabs / Joth / Kenney / Aeva）；无 CC-BY 素材；角色 GLB 为项目自有程序化生成（`docs/ASSET_PIPELINE.md`） |

## 7. 已知限制与未决项

1. **真实 GPU 帧率**：无头环境为软件渲染，无法实测「1080p 中端集显 ≥ 55 FPS」；请用户实机确认（`pnpm preview` 或 `pnpm dev`）。
2. **自动驾驶（dev-only）**：`Autopilot` 依赖 `ChunkSolver` live 求解 + 下一段前瞻 + 导弹约束；它是自测工具而非玩法功能，发布构建剔除；极端情况下（无解）会退回宽松求解，不保证任意种子 100% 无伤，但 3000m 测试种子与 12 个扫描种子均通过。
3. **「减少动态效果」未收敛换维 FOV / 投影过渡**：换维本身是核心玩法表现（两段式转镜 / 登场），该开关只关闭镜头晃动、色差、动态模糊与风线脉动。
4. **`scripts/smoke-browser.ts` 的 p5 / p6 / p6b / p6c 场景**：P8 已恢复调试文本拼装（读取 `devSnapshot()`），本次验收回归了 basic / p4 / p7 / p8 / throttle；其余场景未在本次逐一重跑。
5. **临时文件已清理（2026-12-23）**：建模临时产物 `art-source/blender/__pycache__/`、`blender-rule/`、`char-preview.html` 及工具目录 `.trae-html-share-packages/` 已删除；`.gitignore` 增加 `__pycache__/` / `*.pyc` / `*.pyo`；`.screenshots/` 仅保留 P8 验收截图（本地临时产物，不入库）。
6. **性能瞬态峰值**：3000m 后期在飞行物预警在场时 draw call 瞬态峰值约 150–172（low 档，飞行物弹体 8 次 + 预警 / 代理 8–11 次绘制）；稳态与全程中位数均 < 150。若要求任意瞬间都 < 150，可继续合并导弹同材质部件与预警代理网格（本次未做，留作后续优化项）。

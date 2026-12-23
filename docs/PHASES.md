# 阶段拆分与验收门禁（PHASES）

> 本文件是《折界跑酷 / Dimension Dash》的**施工计划与验收契约**。
> 阶段划分严格对应需求文档第 12 节的 8 个实现步骤；每个阶段结束都会**停下等待你审查**，审查通过后才进入下一阶段。
> 配套文件：`docs/FILE_STRUCTURE.md`（《项目文件规范》）。

---

## 当前进度与交接（新对话先读这里）

**当前状态：P1–P8 全部完成并提交推送（最新提交 `cfa4d3b` / 主提交 `d2a0010`，2026-12-23，含 P8「屏幕震动 / 减少动态效果、性能优化、完整自测、文档定稿」、第三十三批「稀有道具防重复 + 2D 断崖去掉顶部横条」与「工作区整理」；前一提交 `6c23e24` 为第三十二批「换局随机种子后 ChunkView 槽位重建修复」）。** 第三十四批「3D 绿色草地修复」（槽位身后裁剪阈值 + 起跑前路面补丁）已落码并验证通过，尚未提交。改动清单见下方「2026-12-28 第三十四批」「2026-12-28 P8」「2026-12-28 第三十三批」「2026-12-23 工作区整理」条目；验收数据见 `docs/ACCEPTANCE.md`，设计总览见 `docs/GDD.md`。

**2026-12-28 第三十四批：3D 维度跑着跑着出现绿色草地修复（用户「在 3D 维度下跑着跑着，会出现绿色的草地」+ 菜单截图，已落码未提交）**：
- **根因**：① P8 槽位裁剪把 `anchorZ`（角色 z，失败慢镜头时再加 lead）当成相机位置，3D 身后阈值 `ROAD_BEHIND_3D = 2` → 隐藏 `endZ < 角色 z − 2` 的 chunk；但 3D 追尾相机实际在角色身后 10m，画面下缘能看到角色身后约 4m 的地面（3D→2D 转镜末尾还会更靠后），跨过每个 chunk 边界 2–4m 时旧 chunk 被提前隐藏，露出底层 360m 拼布田野（绿色）；② 赛道从起点 z 开始生成，而相机在起点身后 10m，菜单 / 起跑（以及 `?startDistance=` 起跑）时起点身后的可见地面本来就没有路面。
- **修复（`src/render/ChunkView.ts`）**：① `ROAD_BEHIND_3D` 2 → **20m**（覆盖 3D 稳定 / 登场 / 转镜各阶段的可见身后范围，留出余量）；② 新增 **起跑前直线路面补丁**（`APRON_LENGTH = 40m`）：同步到起点 chunk（index = 0，必为无障碍直线）时按其 `startZ` / `startX` 生成 `[startZ − 40, startZ]` 的完整路面条带（与槽位共用 `createRoadStrips` / `writeRoadStrips`，6 次绘制），仅在起点仍在可见后界内时显示（跑离起点 > 20m 自动隐藏，常态零开销）；新局 / 重开 / `reset` 后按新起点重建；`setView2d` 与槽位一致地隐藏草地 / 路缘；③ 抽出 `RoadStrips` / `StripPath` 接口，槽位与补丁共用条带创建 / 写入逻辑（`updateStrip` / `updatePairedStrip` 接受最小路径）。
- **测试**：`tests/unit/render/chunkView.test.ts` 新增「3D 槽位裁剪不隐藏相机仍能看到的车后路段；起跑前补丁覆盖起点身后」（跨边界 3m 旧槽位仍可见、跑离 25m 后才隐藏、补丁 z ∈ [−40, 0] 且起跑后隐藏）；浏览器实测菜单 / 3D 游玩截图底部均为完整路面，自动跑 1484m 跨 20 次边界零违例。`pnpm test` **35 文件 / 355 用例全绿**；`pnpm typecheck` / `lint` / `build` 干净。未改玩法数值 / 碰撞 / 判定。

**2026-12-28 P8（屏幕震动 / 减少动态效果 / 性能 / 完整自测 / 文档定稿，未提交）**：
- **受击与速度反馈（`src/render/Effects.ts` 新建 + `App` / `Renderer` / `AudioManager` / `SpeedLines` / `SideSpeedLines`）**：① `Effects` 用 trauma² 曲线 + 确定性三角噪声叠加镜头位移（最大 0.11 / 0.08m）与滚转（0.018 rad），每秒衰减 3.4；受击（0.45）/ 护盾破碎（0.55）/ 死亡（0.75）触发，同时 `pulseChromatic` 触发合成着色器色差脉冲（画面边缘红蓝分离，每秒衰减 5.2）；② 设置页「屏幕震动」「减少动态效果」实时生效（`applyRuntimeSettings`，首帧即应用存档设置）：关震动清空震动；减少动态效果关闭镜头震动 / 色差脉冲 / 速度径向拉伸（动态模糊）/ 风线整体与逐条脉动（冻结并收短 0.82×）；受击红晕与 HUD 提示保留；③ `AudioManager` 新增 WebAudio 循环带通噪声速度风声（`setSpeedLevel(0..1)`，随速度比例 / 主音量 / 暂停 / 切后台变化，巡航增益约 0.044）与 `playRecover()` 上升双音恢复音（受击减速恢复时播放，与木质受击声区分），`visibilitychange` 切后台暂停音乐与风声；④ 风线加密 64 → 88 条、长 2.2–5.4m、不透明度 0.09–0.32；2D 侧视速度线加随距离脉动。
- **性能优化（首段三档与全程中位数均达标：draw call < 150、三角面 < 100k）**：① `ChunkView`：路面成对条带合并（近 / 远侧壁、双侧草地、双侧路缘、双侧边轨各 1 次绘制，每槽位 10 → 6 次）；车道虚线 / 速度带 / 边柱改为跨槽位共享的 3 个 InstancedMesh；路侧 17 类 / 近景 7 类改为每类元素一个 `THREE.BatchedMesh`（3D 原色 / 2D 降饱和各一套，同一材质每套 1 次绘制）；`update(time, anchorZ?)` 按可见 z 范围裁剪实例（3D 前方 132m / 2D 前方 30m / 后方 12–16m，每前进 4m 重排）并隐藏视野外障碍；路面槽位整段裁剪（3D 前方 150m / 锚点身后 20m，2D 前方 34m / 后方 20m；第三十四批修正：锚点为角色 z，3D 相机在锚点身后 10m，起点附近另绘 40m 起跑前路面补丁）；② `ThemeManager` 远景每层几何合并为「左右两侧 × 前后两份」共 4 份的 1 个几何，每层 1 个网格（远景 24 → 6 次绘制）；③ `PlayerView` 角色 GLB 不再直接投射实时阴影，改由 layer 1 低面数胶囊代理投射（`SceneBuilder` 阴影相机 `layers.enable(1)`），滑铲时压扁，保留跳跃拉伸 / 落地压缩 / 跑动摆动；光环 5 枚浮游晶片合并为 1 个 InstancedMesh（5 → 1 次绘制）；④ `ObstacleView` 多配色装饰件（`style.paper`）不投影，并在 3D 下距相机锚点 > 78m 时隐藏（远距 LOD，动态控制可见性的崩塌平台装饰 / 相位墙装饰除外）；`PickupView` 金币 Lathe 段数 16 → 10（单币约 432 → 280 三角面）、拾取物不投影、按玩家前后（−16 / +104m）裁剪绘制、空类型 `InstancedMesh` 直接隐藏；`paperKit.ballPart` 半径 ≤ 0.45m 的小球自动降为 detail 0（20 面）；⑤ `Renderer` 恢复每帧统计 `renderStats`（`info.autoReset = false` 手动重置，含阴影 / 后期总计），`setGradeState` 增加 `chromatic`。**实测（无头 Chrome SwiftShader 1280×720，3D 游玩首段三次采样中位数，含阴影 / 后期总计）**：low 115 draw / 87.1k 三角面，medium 122 / 95.5k，high 124 / 96.8k（优化前同条件 high 约 151 / 103k）。**3000m 全程浏览器实跑（low，两次各 63–67 次采样）**：中位数 121–128 draw / 74.5–77.5k 三角面，飞行物预警在场时瞬态峰值 164–172 draw / 88.8–93.7k（稳态 ≤ 150；2D 平均 121 / 峰值 148）。像素比上限仍 ≤ 2；「1080p 中端集显 ≥ 55 FPS」无法在无头软件渲染环境测量，待用户实机确认。
- **完整自测（dev-only，发布构建剔除）**：① `App` 新增 `?autopilot=1`（自动驾驶）与 `?turbo=N`（每帧连跑 N 个 1/60s 真实固定步，上限 48，用于浏览器 3000m 快进）与只读 `devSnapshot()`（state / player / world / dimension / difficulty / quality.renderStats / effects / audio / autopilot）；② `src/app/Autopilot.ts`：用 `ChunkSolver.solveChunk` 的 live 入口从真实玩家状态求解剩余路段，前瞻拼接下一段同维度 chunk（`withLookahead`），把会合点在本段 / 下一段的导弹作为求解约束（±0.62m 窗口、含安全余量阈值）；导弹规避用固定步运动学策略预演生成整段安全动作序列（evasion 队列），结束后按真实状态重规划；求解器新增 `forbidBelowGround`（禁止落坑后空中救回）与 `missile` 约束选项；`ChunkSolver` 修复 live 入口回溯时崩塌平台状态泄漏；`CrumbleObstacle.restore` 修复 `-1` 未触发哨兵被当成触发时间与绝对时间 / 逐帧计时偏差，改为按整步数重放与 `step()` 相同的逐帧累加；③ `tests/sim/simulateRun.ts` + `tests/sim/run3000m.test.ts`：无头整局模拟（真实玩法系统 + Autopilot），种子 20261228 / 20261229 均 ≥3000m 无死亡、无受击、无规划失败、活跃对象有界；`scripts/sim-run.ts` 命令行入口（`node scripts/sim-run.ts --seed N --distance 3000`，输出 JSON 与堆内存增量）；④ `scripts/smoke-browser.ts` 新增 `--scenario p8`（dev-only `?autopilot=1&skipMenu=1&fx=low&turbo=24`，不开启 god，浏览器实跑 ≥3000m：10 项 checks 全 true——到达 3000m、到达时存活、自动驾驶 132–139 次规划 0 失败、3D / 2D 都出现、换维 22 次、HUD 可见、渲染统计中位数在预算内（中位 121–128 draw / 74.5–77.5k 三角面）、无外链资源、无异常）；⑤ 冒烟 / 降速脚本改为轮询 `devSnapshot()` 拼装旧格式调试文本（不再读取 `.debug-panel` / 按 F1）：basic 无异常（菜单 low 109 draw / 71.4k 三角面），p4 17/17，p7 17 项全含新增 `effectsAppliedFromSettings`，throttle rate 6 最大逻辑步 6。
- **文档定稿**：新建 `docs/GDD.md`（游戏设计总览）与 `docs/ACCEPTANCE.md`（验收清单与实测数据）；同步 `README.md`、`docs/PHASES.md`、`docs/FILE_STRUCTURE.md`、`docs/TECH_DESIGN.md`、`docs/BALANCE.md`。
- **质量门**：`pnpm typecheck` / `pnpm lint` 干净；`pnpm test` **35 文件 / 352 用例全绿**（新增 `effects.test.ts`、`tests/sim/run3000m.test.ts`、`chunkSolver` live 入口回归、`audioAssets` 风声 / 恢复音安全）；`pnpm build` 成功（仅体积提示）。未改任何玩法数值 / 碰撞 / 判定 / 相机参数 / 计分 / 存档格式。

**2026-12-23 工作区整理与死代码清理（用户审核通过后要求「重新整理好工作区项目中文件结构，保证整洁、美观；清理死代码、临时文件；更正对应的文档」）**：
- **临时文件清理**：删除 `blender-rule/Untitled.blend`、`char-preview.html`、`art-source/blender/__pycache__/`、`.trae-html-share-packages/`，以及 `.trae/specs/` 下 P4 时期已过期的规划稿（3 份 spec / checklist / tasks，引用的 DebugPanel / DebugTrackView 均已删除）；`.gitignore` 增加 `__pycache__/` / `*.pyc` / `*.pyo`；`.screenshots/` 删除历史截图 / 日志 / 临时脚本（约 580MB），只保留 P8 验收截图 `p8-basic` / `p8-p4` / `p8-p7` / `p8-3000m`（约 9.6MB，仍为本地临时产物不入库）。
- **死代码检查**：`tsc --noEmit --noUnusedLocals --noUnusedParameters` 零告警；`src/` 导出符号与文件引用扫描无未使用导出 / 孤立文件（`replaySolverPlan` 等仅测试使用的导出保留）；`scripts/` 仅保留 `check-assets.ts` / `sim-run.ts` / `smoke-browser.ts` / `smoke-throttle.ts`；`tests/` 仅保留单元测试与 `tests/sim/`。
- **文档校正**：`docs/FILE_STRUCTURE.md` 删除树中不存在的 `scripts/validate-chunks.ts` / `src/core/pool.ts` 占位条目，测试树把 `powerUpView.test.ts` 归入 `render/`、`audioAssets.test.ts` 归入 `audio/`，补充第三十三批 PickupManager / obstacleDimension 说明；`docs/ASSET_PIPELINE.md` 移除已删除的 `char-preview.html` / `scripts/preview-assets.ts` 引用；`docs/ACCEPTANCE.md` 用例数改为 354、临时文件条目标注已清理；`docs/PHASES.md` 更新当前状态与历史说明。
- **质量门**：`pnpm typecheck` / `lint` / `test`（35 文件 / 354 用例）/ `build` 全绿。

**2026-12-28 第三十三批：稀有道具防重复 + 2D 断崖去掉顶部横条（用户「道具分布有些重复了，上一秒捡完一样的，下一秒又可以捡到」/「2D 维度下这个断崖就不用加上一个方块盖着了」，已落码未提交）**：
- **根因**：稀有道具每个 chunk 独立按 `specialChance 0.3` 掷骰，3D 另有「首 chunk 必出 + 连续 3 个 3D chunk 无道具则保底」；相邻 chunk 同时命中时两个道具只相隔 20–40m（约 2–3.6s），且种类独立按权重抽取，连续两次同种概率约 34%（`0.4² + 0.28² + 0.32²`）。
- **修复（`src/app/config.ts` + `src/gameplay/pickups/PickupManager.ts`）**：① 新增 `CONFIG.pickups.specialMinGap = 55`（m）：`PickupManager` 记录上一个稀有道具的种类与 z，生成新 chunk 时若 `chunk.startZ - lastSpecialZ < specialMinGap` 则 `allowSpecial: false` 完全不放道具（按 chunk 起点保守估算，实际 z 间距只会更大）；② 新增 `avoidSpecialKind`：连续两个稀有道具不会同种，`rollSpecialPickup` 在其余两种里按 `specialWeights` 归一化抽取（保底强制出时同样生效）；③ 3D 保底逻辑保留：被间隔挡住的 chunk 仍计入「无道具」计数，最小 chunk 长 20m 时最多连续 3 个 chunk 被挡，仍满足「首个 3D chunk 必出 / 最多连续 3 个 3D chunk 无道具」；`reset()` 清空记录。
- **2D 断崖去掉顶部横条**：`ObstacleView.buildGap` 的 2D 代理删除顶部的 `sectionEdge` 玫红横条（0.06 × 0.16m × 深度，位于地面上沿），断崖直接露出黑色开口；保留地面以下黑色断面（白细描边 + 奶油白厚描边背板）与两侧 0.08m 竖边，3D 真实几何（黑洞 + 开口边缘）与判定不变。`tests/unit/render/obstacleDimension.test.ts` 新增「2D 断崖直接露出开口：没有覆盖顶部的横条方块」（2D 代理包围盒顶部不得高于地面 +0.08m）。
- **测试**：`tests/unit/gameplay/powerUps.test.ts` 新增「相邻稀有道具不同种且至少间隔 specialMinGap（连续跑 3000m 全程检查，三种道具都出现）」；既有 3D 保底 / 独占车道 / 2D 单中道 / 频率 / 高台用例全部保持通过。`pnpm test` **35 文件 / 354 用例全绿**；`pnpm typecheck` / `lint` / `build` 干净。未改核心玩法数值（速度 / 跳跃 / 碰撞 / 计分 / 难度不变）。

**2026-12-28 第三十二批：换局随机种子后跑道 / 镜头错位修复（用户「跑道偏离，还有镜头也不对」，反馈高台 / 障碍异常）**：根因：第三十一批让每局 `from menu / 重开 / 重试` 都换随机种子，`spawner.reset()` 后 chunk 序号从 0 重新开始，但 `ChunkView.sync` 只按 `slot.chunkIndex !== chunk.index` 判断是否重建槽位——新轨道的前几个 chunk 与菜单背景默认种子轨道序号重叠时被误判为同一 chunk，跳过 `assign`，路面 ribbon 顶点 / 障碍仍残留旧种子的坐标与形状，而相机 / 碰撞已按新中心线更新，表现为「跑道偏离、镜头不对」。修复：`ChunkView.sync` 改为 `slot.chunkIndex !== chunk.index || slot.chunk !== chunk` 时重建槽位；新增 `chunkView.test.ts`「换局随机种子后同一 chunk 序号会重建槽位」回归测试。全量 `pnpm test` 33 文件 / 344 用例与 `pnpm build` 通过。未提交。

**2026-12-28 第三十一批：高台与障碍叠放 / 落下被阴修复 + 每局随机种子（用户「车道上有些地方这个高度平台与障碍物放置在一块有些不对劲。有时候从车道上下来会被看不见的轻障碍物给阴到……另外道具似乎都是固定的，难度不是随机种子的吗」）**：
- **根因**：① 2D 随机高台只排除了上带相位墙，可压在 crumble / 高移动块 / 锯片 / 轻障碍上（默认种子 `2d-saw` 平台压着 pillar + low_bar、`2d-crumble` 压着 crumble + guardrail、`2d-moving` 压着 high 移动块、`2d-mix` 压着 1.7m 铁架）；`landingClearance` 只检查落点前后 1.2m，平台末端到落地前 1.7m 细铁架等轻障碍可在下落途中碰到玩家；② 三个 3D 清单高台的落地后 spike / guardrail 落在 1.2m 净空边缘；③ `App` 用 `ChunkSpawner` 默认固定种子 `20261213` 且 `reset()` 不换种子，`generatePickups` 只按 `chunk.index` 播种——每局轨道、道具种类和位置都几乎固定。
- **修复**：① `CONFIG.obstacle.highPlatform.landingClearance` 1.2 → **2.0m**；`maybeAddPlatform3d` 在平台占位无同车道/全宽障碍、落点 ±2m 无障碍基础上，新增「平台末端到落地窗前」按自由落体检查 `obstacleTopHeight(obstacle) <= 当时脚底高度 + 0.02`（`obstacleTopHeight` 覆盖 13 类障碍，含 1.7m 铁架），避免下落途中被高轻障碍阴到；② `maybeAddPlatform2d` 改为长度/位置全候选扫描后选「需清障碍最少」的位置，并**清掉与平台占位 `[start−0.3,end+0.3]` 或下落走廊 `[end−0.3, landing+2]` 重叠的所有障碍**（彻底不叠放、不留落下走廊障碍）；③ 清单 `straight-weave` spike z33→35.5、`straight-slide` spike z34→36.5、`straight-saw` 高台 z13→12.5，让出 2m 落地走廊；④ `core/rng.ts` 新增 `randomSeed()`；`ChunkSpawner.reset(startDistance, seed?)`、`ProjectileSpawner.reset(seed?)`、`PickupManager.reset(seed?)` 支持换种子，`generatePickups(chunk, { forceSpecial, seed })` 把每局种子混入 chunk 序号；`App.beginRun` 每局生成新种子并同步重置三者（从主菜单 / 重开 / 重试都换新轨道）；⑤ 测试：更新 2D 高台断言（占位与走廊内无障碍）、新增 3D 下落路径高度断言、`chunkSpawner` 换种子测试、`pickups` 运行种子测试。`pnpm typecheck` / `lint` / `test` / `build` 全通过；未提交。

**护盾改为常驻（用户「护盾时间应该是一直持续的，除非撞上障碍物」）**：`PlayerController` 用 `shieldActive` 布尔态替代 `shieldRemainingTime` 倒计时，`grantShield()` 不再接受持续时间、`tickTimers` 不再递减，护盾一直持续到挡下致命障碍 / 导弹时 `breakShield()` 破碎（轻障碍仍不触发受击、不消耗护盾）；`shieldRemaining` 对有护盾返回 `Infinity`、无护盾返回 0，`PlayerView` 护盾球保持显示；HUD 护盾值文案改为 `TEXTS.hud.shieldPermanent = '持续'`（不再显示秒数）；移除 `CONFIG.powerUps.shieldDuration`；帮助要点、README、BALANCE、TECH_DESIGN 同步；`powerUps.test.ts` 过期测试改为「15 秒后护盾仍在 + 撞致命障碍才破碎」。

**F1 彻底屏蔽（用户「把按 F1 按键弹出的小窗口给关掉」，用户选定方案：完全禁用调试面板）**：删除 `src/app/DebugPanel.ts` 与对应 CSS、`App` 的 `DebugPanel` 字段 / 创建 / `update` 调用 / `collectDebugStats` 方法（`render` 去掉不再使用的 `logicSteps` 参数）；`Input.handleKeyDown` 最先判断 `event.key === 'F1' || event.code === 'F1'` 时 `preventDefault()` 并直接返回，游戏内按 F1 不触发任何功能，同时阻止浏览器弹出帮助窗口。

**死代码清理（用户「那你顺手清理一些死代码吧」）**：删除已无引用的代码——`Renderer.getStats()` / `RenderStats` / `webgl.info.autoReset = false` / `info.reset()` / `quality` getter（调试统计遗留）；`HighPlatform.ts` 未使用的 `isHighPlatformLength`；`App` 的 `config` / `eventBus` 两个未用 getter；`PlayerController.stateLabel`；`PlayerState.names`；`StateMachine.isPaused / isResults`；`GameLoop.running`；`LaneSystem.targetLaneX`；`UIRoot.hideResults`；`ThemeManager.label`（复查时补充删除）。清理后再次扫描无未使用导出 / 公开方法 / 配置键。

**文档核对与更正（用户「那你检查一遍，同时更正对应的文档」）**：核对所有现行文档与实现，更正过时描述——`README.md` 高台不再写「淡出」；`docs/CHUNK_FORMAT.md` 稀有道具更新为专属车道 + 3D 首块必出 / 连续 3 块保底；`docs/TECH_DESIGN.md` 移除 app 分层 / 渲染管线 / 失败镜头 / HUD 中的 F1 调试面板引用、更新护盾申请「持续」文案与渲染信息统计说明、标注旧 smoke 面板解析失效；`docs/FILE_STRUCTURE.md` 更新 smoke 脚本说明、App（移除 DebugPanel / difficulty）、ChunkSpawner 高台长度 14–18m、PlayerController 护盾常驻、Renderer 调试统计移除；`docs/BALANCE.md` 第二十四批历史护盾标注第三十批已改常驻；`docs/PHASES.md` 新对话约定第 9 条改为「F1 已移除」、验证说明标注旧 smoke 场景待改造。`src` 中残留的「调试面板用」注释同步改为「测试 / 冒烟用」。

**2026-12-28 第二十九批：3D 道具出现率修复（用户「跑了很久都没怎么在 3D 维度下见过道具的出现」）**：根因：第二十五批要求 3D 稀有道具必须放在整条车道零其它拾取物的「空车道」，而 3D chunk 三条车道常被弧线 / 引导线 / 地面直线占满，30% 命中大量被丢弃（默认种子 0–1000m 仅 1 个 3D 道具），且默认种子前段几个 3D chunk 的概率判定本身也未命中。修复：① `PickupManager.placeSpecialPickup` 3D 改为**专属道具车道**——按车道内拾取物数量升序（并列优先中道）选一条无高台的车道，清空该车道本 chunk 的其它拾取物后把道具单独放在这条车道上，保证「独立车道、不与金币混在一起」；2D 单中道逻辑不变；② `PickupManager.sync` 增加 3D 保底：本局**首个 3D chunk 必出**，之后最多连续 3 个 3D chunk 无道具（第 4 个强制出）；`generatePickups(chunk, { forceSpecial })` 可选参数保持直接调用 / 单测可重放，`reset()` 清零状态；③ 更新 `pickups.test` 收集测试（manager 强制首 3D chunk 道具后取金币子集）并新增「3D 保底 / 独占车道 / reset 重放」测试。实测默认种子 2500m 内 3D 道具 12/34 chunk（约 35%），首个 3D chunk 即有专属车道道具；`pnpm typecheck` / `lint` / `test`（33 文件 / 341 用例，原 340 + 新增 1）/ `build` 全通过。未改玩法数值 / 2D 投放；未提交。

**2026-12-28 第二十八批：3D 高台不可见 bug 修复（用户「在 3D 维度上可以跳上高台，但是这个高台在画面中并没有显示」）**：定位到第二十四批为解决 4.2m 追尾相机被台面遮挡而加入的高台淡出逻辑——`ObstacleView.buildHighPlatform` 克隆了透明材质（`transparent: true`），并在玩家位于 `z ∈ [start−1, end+10]` 且 `y < topY−0.2` 时把台面压到 opacity 0.2 + `depthWrite: false`（同时奶油色台面与奶油色车道几乎同色）；玩家贴近 / 起跳 / 穿过台面下方时高台几乎不可见，表现为「能跳上去但画面没显示高台」。修复：① 移除全部淡出逻辑与克隆透明材质，高台恢复与其他障碍一样的共享不透明材质（始终显示、不透明、写深度）；② 移除 `ObstacleView.update / ChunkView.update` 的 `playerZ / playerY` 额外参数与 `App` 透传（恢复 `update(time)` 单参）；③ `obstacleModels.highPlatformGeometries` 顶面甲板由奶油色改为 `shade(p.platform, 1.28)` 浅蓝色，与奶油色车道高对比，蓝身 + 奶油侧条 + 琥珀/奶油箭头一眼可辨。验证：`pnpm typecheck` / `lint` 通过；`highPlatform / obstacleDimension / chunkView` 21 用例全绿；实机 CDP 非 god 模式：接近、跳上（z≈53.2 / y=2.0）、离开全程材质 `transparent:false / opacity:1 / depthWrite:true / visible:true`，暴风截图确认浅蓝高台在接近与站上时都清晰可见；完整 `pnpm test` 33 文件 / 340 用例与 `pnpm build` 通过。未改玩法 / 数值；未提交。

**2026-12-22 第二十七批：跳跃音效替换为 Plumber Jump（CC0，已落码未提交）**：用户反馈第二十六批选的 YoFrankie! `cartoony-jump-and-bounce`「有点滑稽」，改为 Aeva《Plumber Jump》`jump_0.ogg`（OpenGameArt，CC0 1.0）——经典干净的下行扫频跳跃音：`jump.ogg` 截取前 0.42s + 淡出（ffmpeg 实测 0.42s，mean -17.3dB / max -6.6dB）；`double-jump.ogg` 同源升调 1.28× 截 0.30s（0.30s，mean -17.2dB / max -6.1dB）；`AudioManager` 增益保持 jump 0.55 / doubleJump 0.52。`public/audio/CREDITS.txt` / README / BALANCE §15 同步：全部音频素材回到 CC0，移除 YoFrankie! CC-BY 署名。`pnpm typecheck` / `lint` / `build` 干净；`pnpm test` **33 文件 / 340 用例全绿**；未改玩法 / 数值；未提交。

**2026-12-22 第二十六批：音效重选与细化（用户「音效方面还是差劲一些。1.吃金币星星的声音特效要清脆一点。2.吃道具要有单独的声乐。3.跳跃和滑铲这两个声音特效也不对，你再重新找。4.撞上障碍物或者轻障碍物没有特定的声效」）**：
- **金币 / 星星清脆度**：换用 SaturaLabs CC0 Game Jam Sound Pack（`https://www.saturalabs.com/audio-workflow-kits/game-jam-sounds`）的 `pickup-1.wav` / `pickup-2.wav`；ffmpeg 裁短（coin 0.30s / star 0.37s）+ 高通（220Hz / 200Hz）+ 淡出转 OGG；音量与池更新（coin 0.52 / pool 4，star 0.54 / pool 2），明显更清脆短促。
- **道具独立声乐（三件各不相同）**：gem = Joth《7 Assorted Sound Effects (Menu / Level Up)》CC0 的 `Level Up.mp3` 裁剪前 1.10s 淡出；shield = Kenney Interface Sounds CC0 `confirmation_002.ogg`（0.54s 确认和弦）；magnet = 同包 `Ability Learn.mp3` 裁剪前 0.98s 淡出；AudioManager 增益调至 0.44 / 0.46 / 0.46。
- **跳跃 / 滑铲重选**：jump = YoFrankie!（(c) 2008 Blender Foundation，Submitted by qubodup，CC-BY 3.0）`apricotjumpbounce-jump.ogg`（0.46s 卡通跳跃）；double-jump = 同一素材 ffmpeg 升调 1.26× 裁短为 0.36s；slide = SaturaLabs CC0 `long-whoosh.wav` 裁剪 0.60s 淡出（0.60s 滑铲气流）；AudioManager 增益 jump 0.55 / doubleJump 0.52 / slide 0.55。
- **撞击/轻障碍专属声效**：轻障碍受击（`onStumble` → `stumble`）= SaturaLabs CC0 `wood-impact.wav`（+8dB，0.51s 木质闷响，增益 0.70）；致命撞击 / 撞上障碍（`onDeath` → `hit`）= Kenney Impact Sounds CC0 `impactPunch_heavy_000.ogg`（0.65s 重拳，增益 0.75）；护盾破碎 = 同包 `impactGlass_heavy_001.ogg`（0.43s 玻璃碎裂，0.65）；旧版低三音 / space_trash 全部替换。
- **素材与署名**：`public/audio/CREDITS.txt` 重写为分来源清单（YoFrankie! CC-BY 3.0 + SaturaLabs CC0 + Joth CC0 + Kenney Interface/Impact/Digital/UI CC0），README / docs/BALANCE §15 同步更新（注明跳跃音效 CC-BY 3.0 署名）。
- **验证**：`pnpm typecheck` / `lint` / `build` 干净；`pnpm test` **33 文件 / 340 用例全绿**；22 个音频文件 HTTP 200；ffmpeg 实测新文件时长 / 响度（jump 0.46s、double-jump 0.36s、slide 0.60s、coin 0.30s、star 0.37s、gem 1.10s、shield 0.54s、magnet 0.98s、stumble 0.51s、hit 0.65s、shield-break 0.43s）；冒烟 p7 全绿（menuVisible / hudVisible / resultsVisible / noExceptions 均 true）。未改玩法 / 数值；未提交。

**2026-12-22 第二十五批：单跳高台 + 道具独立降频 + 磁铁特效 + 音效配乐（用户 7 条：「1.改为角色跳跃一次即可登上高台 2.道具出现的频率有一点点的高了，降低一点。3.道具最后好的单独出现（不要跟金币混在一起），放在一个独立的车道上。如果是2D维度，你自己来安排 4.高台跑道长度有些短了，建议加长一些 5.磁铁只能吸附金币星星，不能吸取道具 6.磁铁在角色上的动画特效太差了，这个需要区优化。7.折界跑酷没有对应的音效、配乐。这个可以上网去找对应的音频资源」）**：
- **单跳可登 + 加长高台**：`CONFIG.obstacle.highPlatform`：`topY` 3.4→**2.0m**、`thickness` 0.3→**0.2m**（底面 1.8m = 站立身高）、`minLength/maxLength` 8–12→**14–18m**、默认 `obstacle.depth.high_platform` 10→**16m**；首跳脚底最高 2.204m，单跳可落上（约起跳点前 5.5m 落到台面，14–18m 台面小跑约 1.3–1.6s），二段跳同样可落上；`ChunkValidator` 对 `high_platform` 允许 `depth` 上限到 `highPlatform.maxLength`（普通障碍仍 12m）。清单改为 `straight-weave` lane1 z20 d14 stage0、`straight-slide` lane1 z21 d14 stage1、`straight-saw` lane2 z13 d14 stage1（`straight-moving` 的高台移除；solver/校验通过）。3D / 2D 随机投放改为**全区间扫描合法位置再随机取点**（长度与车道随机打乱探索顺序，0.5m 步进；修复长平台在有限空档里随机拒绝采样失败的问题），默认种子 `3d-straight-gap` 在 48–62m 投放 lane1 14m 高台（实测非 god 模式单跳可在 z≈48.6 / y=2.0 落上台面）。相机淡出（低于台面时半透明）保留，HUD 金币 / 支撑逻辑随 topY 自动适配。
- **道具降频 + 独立出现（不混金币）**：`pickups.specialChance` 0.5→**0.3**、`pickups.specialHeight = 1.15`、`specialIsolation = 4`、`specialOtherLaneGap = 1.5`。`generatePickups` 不再替换高台 / 直线金币（基础金币直线保持 5 枚、高台台面全金币）；筛选出基础拾取物后调用 `placeSpecialPickup`：3D **只挑该 chunk 里没有任何其它拾取物的独立车道**（三条车道都有拾取物时本 chunk 不出），避开障碍盒 / 同车道障碍占位（断崖 / 崩塌平台 / 高台 / 弹跳板飞行区）并满足 3D 双车道限制；2D 单中道时在全区间找距其它拾取物 ≥4m 的独立位置；选与最近拾取物距离最大的合法点，同种子可重放。**磁铁只吸附 `coin` / `star`（`attract` 显式跳过 gem / shield / magnet）**。
- **磁铁角色特效优化**：`PlayerView` 把单环改为 `magnet-field` 组：地面脉冲环 + 两个方向相反旋转的倾斜陀螺环（克隆加色材质，随剩余时间渐隐）+ 24 枚小菱形螺旋向心晶片 `InstancedMesh`（按相位由外向内、由低向高卷入，三色相间）+ 柔光 Sprite；`magnet-field` 随 `magnetRemaining` 显隐，`powerUpView.test.ts` 校验 ≥3 个 Torus 环与 InstancedMesh。
- **音效与配乐（联网找 CC0 资源）**：新增 `src/audio/AudioManager.ts`（`HTMLAudioElement` 池；首次 pointerdown / keydown 解锁；`menu` / `game` 双轨 BGM 循环；`setPaused`、`setMusic`、`setMasterVolume`；播放失败静默）。素材全部 CC0：BGM 为 Juhani Junkala《5 Chiptunes (Action)》`title-screen.mp3`（菜单循环，14.7s）与 `level1.mp3`（游戏循环，80.4s / 1.6MB），来自 OpenGameArt；20 个 SFX 来自 Kenney Digital Audio / UI Audio（GitHub 镜像逐个下载 OGG/WAV：jump / double-jump / jump-pad / land / slide / lane / coin / star / gem / shield / shield-break / magnet / stumble / hit / missile-warn / dimension-warn / dimension-switch / click / start / record）；文件置于 `public/audio/`，来源与映射见 `public/audio/CREDITS.txt`。`App` 状态机 `syncAudioForState` 同步 BGM / 暂停；玩家 onJump / onLand / onStumble / onShieldBreak / onDeath、拾取、导弹生成、换维预警 / 转场、按钮点击、开局、新纪录分别触发 SFX；设置页主音量实时生效（`volumeNote` 去掉「P8 生效」）。
- **测试 / 验证**：新增 `tests/unit/audio/audioAssets.test.ts`（映射完整唯一 + 无 window 安全）；`highPlatform.test.ts` 改为单跳落台 / 14–18m 校验 / 双跳也可落上；`powerUps.test.ts` 11 例（30% 频率、3D 独立车道、2D 独立位置、高台不混、磁铁只吸金币星星不吸三种道具）；`powerUpView.test.ts` 校验新磁场；`pickups.test.ts` 无障碍 chunk 允许额外的独立稀有道具；`obstacles/obstacleDimension` 高台 depth 更新。`pnpm typecheck` / `lint` / `build` 干净；`pnpm test` **33 文件 / 340 用例全绿**；冒烟 p6b 7/7、p7 16 项全绿、异常 0；实机 CDP 验证音频解锁 `isUnlocked=true`、`currentTrack=game`、BGM `readyState=4 / paused=false / duration≈80.4s`，22 个音频文件 HTTP 200；截图 `.screenshots/v25-live/`（3d-singlejump-ondeck / 3d-magnet-fx-clean / 3d-platform-singlejump-ondeck 等）、`.screenshots/v25-p6b/`、`.screenshots/v25-p7/`。未改既有障碍 / 导弹 / 相机 / 基础计分数值；未提交。

**2026-12-20 第二十四批：3D 随机高台 + 换维变慢 + 宝石 / 护盾 / 磁铁（用户「我 3D 维度下的高台呢。另外我感觉维度切换有点太快了，变慢些。除此之类再设计一些道具，比如护盾、宝石（得分更高）、磁铁」，已落码未提交）**：
- **3D 高台（为什么之前看不到 / 修复）**：批次 23 的 3D 高台只写在清单 3 个 chunk（`straight-weave` / `straight-slide` / `straight-moving`）且带 stage 门楣（straight-slide/moving 在高阶段才放出），随机轨道前几百米经常只看到 2D 高台。批次 24 在 `ChunkSpawner` 新增 `maybeAddPlatform3d`：与 2D 同款的程序化投放——使用独立随机流 `platform3dRng = createRng((seed ^ 0x51ed270b) >>> 0)`（reset 同步复位，不扰动主干 rng）；**首个可放置的 3D chunk 必定投放（优先中道 lane 1）**，之后每个 3D chunk 按 `CONFIG.obstacle.highPlatform.spawnChance3d = 0.6` 掷骰；每次随机落**某一条车道**（0/1/2，长度整数 8–12m、z 0.5m 步进）；跳过含 `jump_pad` 的 chunk；所选车道的平台占位区间不能压到其它障碍、末端落地点 `end + fallDistance(topY)` 前后 `landingClearance`（1.2m）内无障碍、末端留出 `exitClearance + computeSwitchApproachLength()` 的换维进场余量；最多 32 次尝试；清单已有高台（且 stage 0 会放出）记为已投放直接沿用。默认种子 20261213 的轨道在 40–80m 的 `3d-straight-gap` 就会投放 `lane 1 / depth 11` 高台（约 50–60m 处可二段跳上去）。
- **维度切换变慢**：`CONFIG.dimension.minInterval / maxInterval` 由 60–90m 拉长到 **90–130m**（11 m/s 下每个维度停留约 8.2–11.8s；转镜 / 登场时长与安全窗公式不变，仍由 `switchSafety` 与 `ChunkSpawner` 构造保证）；固定种子首切约 127m。`difficulty.test.ts` 的正式轨道样本延长到 4500m 以覆盖全部障碍类型（新间隔下 3500m 内 `saw` 未抽到）。实测密度更新：4.8 / 7.2 / 8.7 / 9.4 组/100m。
- **新道具（`PickupKind = 'coin' | 'star' | 'gem' | 'shield' | 'magnet'`）**：
  - 生成：`generatePickups` 每个 chunk 按 `CONFIG.pickups.specialChance = 0.5` 掷一次稀有道具，按 `specialWeights`（gem 0.40 / shield 0.28 / magnet 0.32）选一种，**替换高台台面中央或地面直线中央的一枚金币**（高台优先）；沿用既有的碰撞 / 间距 / 双车道安全检查，同种子可重放；2D / 3D 均生效。
  - 宝石 `gem`：`ScoreManager.addGem()` 加 `CONFIG.score.gemScore = 200 × 当前倍率`，单独 `gems` 计数，不增加星星数 / 倍率；HUD 状态行与结算页增加宝石计数。
  - 护盾 `shield`：`PlayerController.grantShield()`（第三十批起常驻无时限，见顶部最新批次；原为 `CONFIG.powerUps.shieldDuration = 8s`）。护盾期间轻障碍不触发受击减速（不消耗护盾）；导弹 / 致命障碍命中或撞上「实体 + hazard」障碍时 `breakShield()` 消费护盾免死，并给予 `shieldBreakInvincible = 1.2s` 无敌穿透（`advanceForward` 跳过实体阻挡、`checkHazards` 跳过全部障碍伤害，让角色脱离障碍；坠落 `checkDeath` 仍会结算）。`onShieldBreak` 回调 → 事件 `player.shieldBreak` + 纸屑。
  - 磁铁 `magnet`：`PickupManager.activateMagnet()`（`magnetDuration = 8s`）；`update(capsule, mode, dt)` 在激活时把半径 `magnetRadius = 7m`（以玩家胶囊中心为球心，3D 距离；2D 目标 x=0 投影）内的未收集拾取物以 `magnetPullSpeed = 24 m/s` 拉向玩家并被收集；`reset()` 清零。
- **3D 高台遮挡修复**：3D 追尾相机高 4.2m > 台面 3.4m，玩家从台面下方通过时台面会挡在相机与玩家之间（截图为证）。`ObstacleView.buildHighPlatform` 改用克隆材质，`update(time, view2d, playerZ, playerY)` 在玩家低于台面且 `z ∈ [start−1, end+10]` 时淡出到 0.2 / 0.24 并关闭 depthWrite，跳上台面或离开后恢复实体；`ChunkView.update(time, playerZ?, playerY?)` 与 `App` 透传玩家位置（旧调用方可选参数，单测不受影响）。
- **表现 / UI**：`PickupView` 扩展为 5 个实例化网格（金币 / 星星 / 宝石（拉长八面体水晶，紫色）/ 护盾（挤出盾牌，蓝色）/ 磁铁（U 形马蹄，玫红））；`ParticleFx` 新增 gem / shield / magnet 纸屑色板；`PlayerView` 新增棱晶护盾球（半透明折面球 + 线框，破碎后的无敌期闪烁残影）与磁铁磁场环（粉红加色圆环），来自 `PlayerViewState` 可选字段 `shieldRemaining / invulnerableRemaining / magnetRemaining`；`Hud` 状态行增加宝石计数，卡片内新增仅在激活时出现的护盾 / 磁铁剩余秒数行（`.hud-buffs`，保持极简无倍率）；`Results` 增加宝石字段；`texts.ts` 帮助要点补充道具说明。
- **测试**：新增 `tests/unit/gameplay/powerUps.test.ts`（9 例：宝石高分与倍率、稀有道具生成分布 / 高台台面奖励、磁铁 3D/跨车道/2D/超时/重置、护盾轻障碍免伤 + 实体 + 导弹 + 超时 + 重置）与 `tests/unit/render/powerUpView.test.ts`；`highPlatform.test.ts` 新增 3D 随机投放（多约束 / 多种子必有 / 重放，共 8 例）；`projectileView.test.ts` 校验 5 种拾取物实例数；`pickups.test.ts` 允许一枚稀有道具替换直线金币；`difficulty.test.ts` 适配新间隔。`pnpm typecheck` / `lint` 干净；`pnpm test` **32 文件 / 336 用例全绿**；`pnpm build` 成功（仅体积提示）。未改既有障碍 / 导弹 / 相机 / 基础计分数值；未提交。

**2026-12-20 第二十三批：高台 `high_platform`（用户「加一个角色可以两段跳的高度平台，可以支持角色小跑一段路。在3D维度中会出现在某一条车道上，在2D维度中会随机出现」，已落码未提交）**：
- **目标复述**：高台高度 3.4m（首跳 2.204m 够不到、首跳顶点接二段跳约 3.805m 可落上），长度 8–12m，可落上台面小跑一段并从末端自然落回地面不致死；3D 下只出现在某一条指定车道上，2D 下随机出现；台面只作单向支撑、不阻挡，下方可直接跑过。
- **核心（类型 / 配置 / 多层支撑面）**：`OBSTACLE_KINDS` 新增 `high_platform`（现 13 类）；`CONFIG.obstacle.highPlatform = { topY: 3.4, thickness: 0.3, minLength: 8, maxLength: 12, spawnChance2d: 0.5, landingClearance: 1.2 }`、`CONFIG.obstacle.depth.high_platform = 10`。新文件 `src/gameplay/chunks/obstacles/HighPlatform.ts`：`laneMode: 'required'`、校验 `depth` 为 8–12（错误文案 `…高台长度必须是 8–12m，当前为 Xm`）、`passAction: () => 'none'`；**单向支撑**——`create` 不推任何实体盒（`boxes: []`），只推 `platformTops` 支撑盒（厚 0.02m、`maxY = topY`）；`ObstacleTypes` 的 `PassAction` 增 `'none'`、`CollisionSink` 增可选 `pushPlatformTop`，`obstacleGeometry.createStaticObstacle` 收集 `platformTops`。`ChunkWorld` 增 `platformTopsList` / `pushPlatformTop`，`groundHeightAt(x, z, feetY?)` 支持多层支撑面：传 `feetY` 时取基础地面与 `maxY ≤ feetY + PLATFORM_FEET_TOLERANCE(0.05)` 的高台顶面中的最高者；不传只返回基础地面。`ChunkSolver.SolverWorld` 同语义 `groundAt(x, z, feetY?)` + `platformTops`。
- **玩家 / 求解器物理**：`PlayerController` 主更新与落地查询传入当前脚底高度；站在台面走到边缘 / 末端（或地面塌陷）导致支撑面低于脚底超过 `STEP_DOWN_TOLERANCE(0.05)` 时进入下落（`vy = 0`、土狼 0.12s、`jumpsUsed = max(1)`、`lastJumpWasDouble = false`）；`ChunkSolver.advance` 做同款 step-down。`ChunkValidator.isRoutePassable` 对 `action === 'none'` 直接跳过（不参与净距配对、不更新 previousFar）。
- **生成**：3D 清单在 `straight-weave`（lane 1, z 21, depth 9, stage 0）、`straight-slide`（lane 1, z 22.5, depth 9, stage 1）、`straight-moving`（lane 2, z 24.5, depth 9, stage 2）各追加一个 `high_platform`。2D 不写进 JSON：`ChunkSpawner.pick` 选中 2D chunk 后调用 `maybeAddPlatform2d`，使用**独立随机流 `platformRng = createRng((seed ^ 0x9e3779b9) >>> 0)`**（reset 同步复位，不扰动主干选池 / 换维序列，难度曲线保持原样）：每 chunk 掷 `spawnChance2d = 0.5`；随机长度整数 8–12、中心 0.5m 步进；跳过含 `jump_pad` 的 chunk；不压上带相位墙（variant upper，顶 3.5m > 3.4m，±0.3m 容差）；末端落地点 `end + fallDistance(topY)` 前后 `landingClearance` 内无障碍；末端不超过 `length − exitClearance − computeSwitchApproachLength() − depth/2`（不侵入 chunk 末端换维进场区）；最多 32 次尝试，失败本次不出现；同种子可重放。`DifficultyDirector.thin` 把高台排除出密度候选 / 历史 / 抽稀，只按 `stage ?? 0 ≤ 当前阶段` 保留（可选地形，不计密度、不被抽稀）。`jumpMetrics.ts` 新增 `fallDistance(height)`。
- **表现 / 拾取物**：`obstaclePalette.ts` 新增 `platform`（2D `0x2f7bff`、3D `0x2a72f2`，与车道色 RGB 距离 > 85）；`obstacleModels.ts` 新增 `highPlatformGeometries`（纸雕浮台：蓝色板体 + 边梁、奶油顶板、琥珀 / 奶油前进箭头、侧条菱形钉、板底纵肋）；`ObstacleView` 新增角色 `platform`（自发光 0.6）与 `buildHighPlatform`（3D 真实几何按车道偏移；2D 代理 = 蓝色高位长条面 + 厚奶油白背板 + 墨黑竖条带 + 贴地细带，带 `LineSegments` 子节点）；`PickupManager` 在高台分支沿台面排一列金币（`y = topY + lineHeight ≈ 4.3m`，`x = laneX`（2D 居中），数量 `max(3, floor((depth − 2.4) / lineSpacing) + 1)`）。
- **测试**：新增 `tests/unit/gameplay/highPlatform.test.ts`（7 例：校验、二段跳落台小跑 + 首跳够不到 + 台下跑过 + 末端落回地面、3D 车道隔离、2D 中道投影与多层支撑、台面金币、3D 清单车道与长度、2D 随机投放概率 / 不压上带相位墙 / 落点净空 / 进场余量 / 同种子重放）；`obstacles.test.ts` 类型表加高台；`obstacleDimension.test.ts` 角色数 12 与平台色 / 车道色距离；`difficulty.test.ts` 类型总数与高台不计密度（3D 平均 stage0 加入高台后 3 + 1/15）。`pnpm typecheck` / `lint` 干净；`pnpm test` **30 文件 / 325 用例全绿**；`pnpm build` 成功（仅体积提示）。未改既有玩法数值 / 判定语义 / 相机 / HUD。

**2026-12-19 第十一批：移除陨石 + 滑铲姿态重做（用户「不要陨石这个阻碍物了；人物建模的滑铲很奇怪，用上 200% 实力重新设计完成」，已落码未提交）**：
- **移除陨石**：删除 `src/gameplay/projectiles/Meteor.ts` 与 `CONFIG.projectiles.meteor` / `clearance.meteor`；`PROJECTILE_KINDS` 只剩 `['missile_low', 'missile_high']`；`Projectile` 去掉 `phase` / `impactRemaining`，`Warning` 去掉 `kind` / `radius`（只保留 laneX / meetZ / height / leadTime / elapsed）；生成器 `collect` 只推 `missileBox`、`advance` 只做直线逼近与回收；`ProjectileView` 删除陨石网格（岩块 / 熔核 / 尾焰）、落点圈、冲击波、2D 落点代理及对应材质，槽位根节点变为 7 个（0 group / 1 strip / 2 proxyBand / 3 proxyRay / 4 proxyDot / 5 dot / 6 proxyFlow）；帮助文案「飞行物有红色预警射线：导弹滑铲或跳跃都能躲」；`projectiles.test.ts` 删除陨石用例并断言配置与生成器不再有 meteor（测试套件 28 文件 312 例）。未改导弹数值 / 判定 / 预瞄。
- **滑铲姿态重做（`PlayerView.ts`「棱镜掠地滑铲」）**：旧版整身只下沉 0.46m、躯干后仰 53° 且头只抬 31°、右臂横在身后像「端盘子 / 仰面跪滑」，3D 追尾镜头会直接看到正脸与胸口，观感像摔倒；重做为低姿掠地：
  - **骨骼姿态**：整身下沉 `SLIDE_DROP` 0.46 → **0.64m**（髋约 0.30m，头顶约 0.95m，仍在低梁 / 激光 1.0m 下沿内；碰撞高 0.9m 不变）；左腿几乎水平前伸（thighL -1.44、kneeL 0.22、footL 0.36 → 累计脚掌 -0.86 rad：脚跟着地、脚尖上翘）；右腿折垫身下（thighR -1.05、kneeR 2.60、footR -1.30 → 小腿累计 +1.55 rad 水平后垫、靴底微压贴地）；大腿外展改为左右不对称（滑铲左 -0.06 / 右 +0.30，膝盖朝右探出）；躯干后仰 -0.85 rad 但只侧拧 `torsoY` 0.30（约 17°，不再把正脸转到追尾镜头前），头 `headX` 0.80 抬起看路（累计俯仰 -0.05 rad）；右臂 `armR` 0.96 / `armRZ` 0.34 拖在右髋旁准备撑地，前臂 -0.16；左臂 0.06 / `armLZ` -0.28 前伸到膝上方、前臂 -0.46 配平；带 11Hz 微呼吸抖动；整身绕 Y 侧转 `SLIDE_ROOT_YAW` -0.48 rad（约 27°）、绕 Z 侧倾 `SLIDE_ROOT_ROLL` 0.12，追尾镜头与前伸腿 / 后折膝错开成斜向掠地轮廓；滑铲混合速率进入 20 / 退出 10。
  - **滑铲特效（纯表现）**：贴地速度光带 `slideStreak`（加色、长 ~2.1m、宽随滑铲权重增加、只在下滑时显示）；`SLIDE_DUST` 池化尾尘 16 粒（八面体小纸屑：2/3 奶油色纸屑 + 1/3 青色棱晶火花，确定性 LCG；入铲瞬间爆尘 7 粒 + 26–46 粒/s 持续发射，世界坐标留在身后自然拖尾，重力 6.2 m/s²、0.26–0.56s 淡出）；接触阴影沿前进方向拉长（scale y 1→1.5）；地面光环略扩（+0.08×滑铲权重）、浮游晶片压低 42% 并绕得更开（轨道半径 +0.16、角速度 ×1.5）。
  - **测试**：新增 `tests/unit/render/playerSlide.test.ts`（假 12 关节模型 + 真 PlayerView：验证下沉 / 侧转 / 各关节滑铲角 / 抬头 / 拖后臂 / 不对称外展，以及光带 / 尾尘 / 阴影出现与起身恢复）。`pnpm typecheck` / `lint` 干净；`pnpm test` **29 文件 / 314 用例全绿**；截图证据 `.screenshots/slide-old-side.png`（旧）、`slide-new-sideleft.png`、`slide-new-chase.png`、`slide-new-front.png`、`slide-new-entry.png`、`slide-new-gamechase-crop.png`。
- **2026-12-19 第十二批：滑铲改为前倾（用户「滑铲不应该是后仰才对，参考天天酷跑中的滑铲样式」）**：上一版「躯干后仰约 49°」方向错误——被用户否决；重做为**前倾低姿掠地滑铲**：`SLIDE_DROP` 0.58m（髋约 0.36m、头顶约 0.91m，仍在 1.0m 下沿内），`torsoX +1.05`（前倾约 60°，正值 = 前倾，绝不后仰）、`torsoY +0.18`、`torsoZ +0.08`、`headX -0.92`（在前倾躯干上抬头，累计约 +0.13 rad 看前方）、`headY -0.14`；左腿前伸（thigh -1.42、knee 0.34、foot 0.48 → 累计脚掌 -0.60 rad：脚跟着地脚尖上翘，膝微屈）；右腿折叠（thigh -0.85、knee 2.75、foot -1.7 → 小腿累计 +1.90 rad 向后上方收起、靴子微离地后踢；`thighRZ +0.32` 外展、`thighLZ -0.06`）；左臂前探（`armL -1.6` / `armLZ -0.24` / `foreL -0.36`，累计前摆约 32° 指向前脚上方地面）、右臂沿体侧后掠成流线（`armR 0.25` / `armRZ 0.32` / `foreR 0.15`）；整身绕 Y 侧转 `SLIDE_ROOT_YAW -0.2`、绕 Z 侧倾 `SLIDE_ROOT_ROLL 0.1`。滑铲特效（光带 / 尾尘 / 阴影拉长 / 光环晶片压低）沿用。`playerSlide.test.ts` 同步改为断言前倾与各关节新角度（`torso.rotation.x > 0.8`、`head` 累计俯仰 ∈ [-0.1, 0.35] 等）；`pnpm typecheck` / `lint` / `build` 干净，`pnpm test` **29 文件 / 314 用例全绿**；截图 `.screenshots/slide-v12-sideleft.png`、`slide-v12-2d.png`（游戏 2D 正交机位）、`slide-v12-chase-crop.png`、`slide-v12-front.png`。
- **2026-12-19 第十三 / 十四批：滑铲精修（用户「滑铲姿势还是有点怪怪的」）**：第十三批先把双臂改为后掠、右腿靴子贴地收起（`SLIDE_ROOT_YAW -0.12`），去掉第十二批「一手撑地前探 + 后腿靴子后踢翘起」的爬行 / 单膝跪地感；截图核对后仍显「双臂平举成翅膀 / 超人飞 + 右膝贴地跪姿」，第十四批最终定为：躯干前倾 `1.12 rad`（约 64°，绝不后仰）、`torsoY 0.12`、`torsoZ 0.06`、`headX -1.02`（抬头累计约 +0.10 rad 看路）、`headY -0.10`、`headZ -0.05`；左腿前伸不变（`thighL -1.42 / kneeL 0.30 / footL 0.44`，累计脚掌 -0.68 rad 脚跟着地脚尖上翘）；右腿折叠收起但**膝盖离地**（`thighR -1.25 / kneeR 2.60 / footR -1.35`，小腿累计 +1.35 rad、靴底平贴 0 rad，`thighRZ 0.26 / thighLZ -0.08`）；双臂顺着前倾躯干向后下方拖曳、肘弯 35–45° 收在髋侧后方（`armL 0.16 / armR 0.28`、`armLZ -0.18 / armRZ 0.20`、`foreL -0.62 / foreR -0.78`）；`SLIDE_DROP 0.58`、`SLIDE_ROOT_YAW -0.12`、`SLIDE_ROOT_ROLL 0.08` 与光带 / 尾尘 / 阴影特效沿用。`playerSlide.test.ts` 2 例同步第十四批断言；`pnpm typecheck / lint / test`（29 文件 314 例）/ `build` 全绿；预览截图 `.screenshots/slide-v14c-sideclose.png`、`slide-v14c-2d.png`、`slide-v14c-chase.png`、`slide-v14c-front.png`、`slide-v14c-entry.png`、`slide-v14c-gamechase.png`（预览页与临时截图脚本已删）。

**2026-12-19 第十五批：HUD 极简重设计 + 维度切换提示强化（用户「游戏中的 UI 重新设计一下，不要多余的元素，最好是简约风，维度切换提示并不醒目」，已落码未提交）**：
- **极简布局（`src/ui/Hud.ts` + `src/ui/styles/hud.css`）**：左上单张纸片卡片 = 总分（大号）+ 细分隔线下的状态行（倍率 / 金币圆点 / 星星菱形）；右上安静读数 = 距离 + 速度（不再重复显示速度）；底部中央 = 3D / 2D **分段式**维度徽章（当前模式实心底色：3D 藏青 / 2D 朱红）+ `下次切换 X.Xs` 倒计时。**删除**车道指示 `.hud-lane`、常驻操作提示 `.hud-hint`、底部重复速度 `.hud-speed-bottom` 与预警小药丸旧样式；继续禁用 `backdrop-filter`。保留 smoke 依赖的 `.hud-pickup-value`×2（金币在前 / 星星在后）、`.hud-score .hud-number`、`.hud-multiplier .hud-number` 与 `.hud` 文本 `总分 / 倍率 / 下次切换`。
- **换维预警（顶部中央高对比横幅）**：提前 1.5s 显示大号横幅 `.hud-dimension-warn`（2D 朱红 / 3D 藏青实心渐变 + 白字 + 脉冲光圈 + 滑入动画），含标题（`即将切换 2D/3D`，避让态 `换维区已自动避让 · …`）、大号剩余秒数与底部反向收缩进度条（按 `secondsToSwitch / warnLeadTime` 每帧更新）；底部徽章同步把即将到达的目标段描边呼吸、倒计时变目标色。**转镜期间**（`dimensionTarget` 已翻转、切点未到，3D→2D 约 0.85s）横幅延续为「正在降维 · 2D 视角 / 正在升维 · 3D 视角」+ 省略号脉冲（由 `(dimensionTarget === '2d') !== (dimensionBlend >= 0.5)` 推导，不改 `HudState` / App 签名）。
- **切点闪光强化**：`.hud-dimension-flash` 改为普通混合的全屏目标色径向光晕（2D 暖金朱红 / 3D 冷青藏青）+ 上下两条水平光带随闪光强度拉开；居中超大号「降 维 / 升 维」（`clamp(46px, 8vw, 104px)`）+ 模式副标题「2D 视角 / 3D 视角」；`texts.ts` 新增 `dimension.switching2d / switching3d`。
- **验证**：`pnpm typecheck` / `lint` 干净；`pnpm test` **29 文件 / 314 用例全绿**；`pnpm build` 成功；冒烟（dev 5174）`p6b` 7/7、`p4` 17/17、`p7` 全绿（`hudVisible` / `hudHasNewFields` 均为 true）、控制台异常 0。截图：HUD 状态预览 `.screenshots/hud-play.png`、`hud-play2d.png`、`hud-warn2d.png`、`hud-warn3d.png`、`hud-warn2d-deferred.png`、`hud-switching2d.png`、`hud-flash2d.png`、`hud-flash3d.png`；实机 `.screenshots/v16-p6b/`、`.screenshots/v16-p4/`、`.screenshots/v16-p7/`（临时预览页与截图脚本已删）。未改任何玩法数值 / 判定 / `HudState` 字段。

**2026-12-19 第十六批：HUD 按截图调整 + 画风全面提升「纸雕童话村」（用户截图要求：换维提醒移到下方、距离/速度并入左上卡片；并「各种画面有待提升，跑道两则的房子、树木等等风景装饰物也要继续优化，把画质画风提升 10 倍」，已落码未提交）**：
- **HUD（`src/ui/Hud.ts` + `hud.css`）**：删除右上卡片，距离 / 速度并入左上单张纸片卡片（总分 → 状态行倍率 / 金币 / 星星 → 距离 / 速度，细分隔线分层）；换维预警横幅 `.hud-dimension-warn` 从顶部中央移到**画面下方中部**（`top: 40%`、`translate(-50%, -50%)`，滑入 keyframes 同步）；切点闪光提前 0.1s 起势时（`dimensionFlash > 0.06`）转镜延续横幅让位隐藏，避免与全屏「降 维 / 升 维」大字重叠。smoke 依赖 `.hud-pickup-value`×2、`.hud-score .hud-number`、`.hud-multiplier .hud-number`、`.hud` 文本 `总分 / 倍率 / 下次切换` 不变；未改 `HudState` / App。
- **天空与远景**：`createPaperSkyTexture` 512² 重绘（多段晴空渐变 + 右上暖阳光晕 / 16 瓣长短放射光芒 / 日轮 + 两层天际卷云带 + 九朵立体层叠剪纸云（冷蓝紫投影 / 上暖白下冷白 / 顶部亮边 / 暖色底缘）+ 五只纸鸟 + 纸纤维颗粒）；`ThemeManager` 新增 3D 纸云（InstancedMesh 10 朵顶点色团云，随相机 0.92 倍速循环于前方 40–270m，压在 `renderOrder 1`）；地板外新增 360m 纸雕拼布田野平面（`createOuterFieldTexture`：4×4 有机田块 + 田垄条纹 + 树篱 / 奶油田埂 + 蜿蜒纸河 + 洋流高光，45m 平铺，2D 隐藏）；远景改为 **6 层**（雪线远山 `alpineRidge` 96 段 68m / 蓝绿山脉 58m / 缓丘 49m / 清晰尖顶树线 120 段 41m / 近丘 34m / 草坡 27m），2D 纵向缩放 `BACKDROP_SCALE_2D = 0.36`。
- **地面**：`createRoadTexture`（256² 可平铺暖奶油纸砖：错缝 4×5 铺装 + 柔和砖缝 + 逐块明暗 + 纸纤维，4m 平铺）；`top` / `verge` 条带补 uv（修复此前缺 uv 导致 `map` 不生效的问题），`surface` 拼贴 overlay 只铺 8m 赛道内、不透明度 0.22；`createMeadowTexture`（512²：内沿深草边 → 向阳嫩草 → 斑驳主草坪 + 修剪条带 → 外侧深草边 + 草丛笔触 + 六色小野花）；修复 `verge` 单面材质导致一侧背面剔除露出路面的旧 bug（`side: DoubleSide`）；`createFloorStrataTexture` 重绘为 128² 草皮压边 + 四道波浪纸层接缝（深线 + 高光）+ 纸纤维 + 周期性石粒。
- **纸雕资产库（`PaperDaylight.ts` 全量重写模型）**：路侧 **17 类** = 拱门 v2 / 圆形纸树（粗干 + 八团树冠 + 果实 + 树顶纸鸟）/ 樱花树（弯干 + 花冠 + 垂枝灯笼）/ 松树（五层针叶塔 + 金顶星）/ 柏树（七节细高塔）/ 枫树（秋色层叠 + 落叶）/ 小屋 v2（石基 + 半木构 + 两坡红瓦顶 + 山墙圆窗 + 烟囱炊烟 + 四向门窗花箱 + 门灯）/ 联排小铺（两层 + 阁楼老虎窗 + 条纹遮阳篷 + 店招 + 阳台 + 四向窗）/ 谷仓 + 筒仓（红墙白边 + X 大门 + 干草捆 + 圆顶筒仓）/ 风车 v2（石座 + 观景木廊 + 八瓣格栅风叶 + 旗）/ 灯塔 v2（礁石 + 双腰带 + 观景台栏杆 + 发光灯室 + 守塔小屋）/ 热气球 v2（条纹大球囊 + 交错环带 + 编织吊篮 + 燃烧器）/ 旗杆 v2 / 彩旗架 v2（花篮 + 四段垂绳 + 九旗 + 纸灯笼）/ 集市箱 v2（四色箱 + 木桶 + 水果箱）/ 水井（石井台 + 辘轳吊桶 + 红瓦顶）/ 花车（木轮 + 条纹花棚 + 满车花）；前景 **7 类** = 花丛（八朵）/ 草丛（九叶 + 狗尾草）/ 栅栏（六尖木条 + 攀爬花藤）/ 蘑菇（五朵）/ 灌木（浆果 + 花）/ 岩石堆（苔藓）/ 向日葵（三株大花盘）。
- **构图与 2D 场景（`ChunkView.ts`）**：3D 路侧更密（每 10m 槽位、留空 12%、offset 10–13.4m、scale 0.8–1.22）；前景（每 6m、留空 20%、offset 6.1–8.7m、scale 0.82–1.28）；`slot.chunk` 使 `setView2d` 切换时重排同一批实例化网格——**2D 下把路侧 / 前景换摆到赛道后方（+x）当纸雕街景**（路侧 2.9m 周期 / 留空 8% / +x 8.6–12.8m / scale 0.56–0.9 面向 -x；前景 2.15m / 12% / +x 5.3–7.1m / 0.72–1.04），容量按 2D 密度重算（roadside 17 / foreground 22）；2D 不再只剩空跑道。
- **光照 / 后期**：`PaperDaylight` 调色 fog `0xf6e7cf` 48–185、hemi `0xe2f0ff` / `0xe0c9a0` 1.08、sun `0xfff0cf` 2.7、fill `0xb8d2ff` 0.52；`Renderer` 泛光 0.46 / 阈值 0.72、饱和度 1.15、暖色 0.052、暗角 0.46、颗粒 0.018、曝光 1.08；`SceneBuilder` 初始灯光同步。
- **验证**：`pnpm typecheck` / `lint` 干净；`pnpm test` **29 文件 / 314 用例全绿**；`pnpm build` 成功（仅 chunk >900kB 体积提示）；冒烟（dev 5174）`p4` 全部 check 为 true（两段式换维 / 2D 场景重排后 warning、warningBeforeSwitchBack、切换全链路正常）、`p6b` 7/7、`p7` 全绿（`hudVisible` / `hudHasNewFields` / `noExceptions` 均 true）、控制台异常 0。截图：3D `.screenshots/v17-3d-c.png`、2D 切点瞬间 `.screenshots/v17-2d-clean.png`、实机 `.screenshots/v17-p4c/`、`.screenshots/v17-p6b/`、`.screenshots/v17-p7/`（临时截图脚本已删）。无头软件渲染下 3D 约 126–176k 三角 / 287–363 draw call，2D 约 177–195k / 324–397；画质档位自适应不变。未改任何玩法数值 / 判定 / 相机参数 / `HudState`。
- **2026-12-19 第十八批：导弹命中即失败死亡（用户「撞到或者碰上导弹都判定为失败死亡」，已落码未提交）**：
  - `ProjectileSpawner.collect` 改走 `pushProjectileLethal`（`CollisionSink` 新增可选方法，缺省退回 `pushLethal`），不再进入普通 `hazard` 列表；`ChunkWorld` 新增 `projectileHazards` 列表（`pushProjectileLethal` 同样走 `place` / 2D 投影）。
  - `CollisionWorld` 新增可选 `projectileHazards`；`PlayerController.checkHazards` 最先扫飞行物致命盒，命中即 `die('hitProjectile')`（无视 `lastHazard` / Stumble / `isStumbling` / `blocked`）；`resultsReady`、失败慢镜头（`advanceDeathCamera`）与 `hitObstacle` 同规则；`PlayerDeathReason` 新增 `'hitProjectile'`。
  - `ResultsReason` 新增 `'hitProjectile'`，`TEXTS.results.reasons.hitProjectile = '被导弹击中'`；帮助文案改为「被导弹碰到会直接失败，滑铲或跳跃都能躲」；导弹滑铲 / 跳跃躲法与生成、数值、判定盒、预警、预瞄均不变。
  - 单测：`projectiles.test.ts` 更新为 19 例（站立命中 0 Stumble + `hitProjectile`；滑铲 / 跳跃仍无伤；2D 投影命中即失败；`world.hazards` 无导弹、`world.projectileHazards` 有导弹；先撞轻障碍进入受击减速再被导弹碰到仍为 `hitProjectile`）。`typecheck` / `lint` 干净；`pnpm test` **29 文件 / 314 用例全绿**；`pnpm build` 成功（仅体积提示）；冒烟 `p6b` 7/7、异常 0。
**2026-12-20 第二十二批：死代码清理 + 文档校正（用户「重新去清理一下一些死代码，更正文档中一些信息」，已落码未提交）**：
- **删除 / 收敛的死代码（纯清理，不改任何行为）**：`render/models/paperKit.ts` 删除无引用的 `mixHex` / `ringPart`，`extrudeGeometry` / `chevronGeometry` 取消 export（仅内部使用）；`core/collision/layers.ts` 删除未使用的 `COLLISION_LAYER_NAMES` 数组与 `CollisionLayerRule` export（`CollisionLayerName` 改为联合类型）；`core/collision/shapes.ts` `segmentAabbDistance2D` 取消 export；`gameplay/chunks/ChunkSolver.ts` `maxDynamicPeriod`、`obstacles/MovingBlock.ts` `MOVING_BLOCK_VARIANTS` / `movingBlockLaneTo`、`obstacles/PhaseWall.ts` `PHASE_WALL_VARIANTS`、`obstacles/Saw.ts` `sawHalfSpan`、`jumpMetrics.ts` `jumpApexHeight`、`PlayerState.ts` `PLAYER_STATE_ORDER`、`ProjectileSpawner.ts` `PROJECTILE_ID_BASE` 均取消 export；`config.ts` 删除无引用的 `renderer.maxPixelRatio`；`texts.ts` 删除无引用的 `hud.lane` / `hud.lanes` / `hud.multiplier` / `hud.hint`；更新 `PlayerView.ts` / `ProceduralCharacter.ts` 中过时的「16 节点 / 披帛」注释。保留：`HudState.lane` / `multiplier`（注释标明兼容 / 调试保留）、`EventBus`（事件总线基础设施）、`ChunkSolver`（测试 / 验证用无头求解器）、`ui-button-primary`（`ui-button-${variant}` 动态类名）。
- **文档校正**：`README.md`（最新提交 `eba092e` 与完成度概述、失败原因补「被导弹击中」、HUD / 计分现状改为左上单卡片且不显示倍率、画质 2.0 改为轻量后期链 + 512² 天空 + 17 类路侧 / 7 类前景 / 6 层远景 + 拼布田野 / 3D 纸云、GLB 统计 12 节点 / 14292 三角面 / 高 1.88m / 约 1.74MB）；`docs/BALANCE.md`（§4 背景填充 / 明度层级 / 2D 速度参照、§13.2 HUD、§14.1 补光 `0xb8d2ff` 0.52 与第十六批后期数值、§14.2 天空 / 雾 / 路面贴图 / 17+7+6 层资产 / 拼布田野 / 3D 纸云、§14.3 12 节点与第十四批滑铲定稿）；`docs/TECH_DESIGN.md`（补光与阴影对象数量、天空 / 调色板 / 贴图 / 资产数量、GLB 12 节点与统计、PlayerView 12 节点与滑铲定稿、界面主题无外观选择、计分 HUD 现状）；`docs/ASSET_PIPELINE.md`（新增「当前版本」段：12 网格节点 / 14292 三角面 / 高 1.88m / 约 1.74MB / 7 材质 28 贴图，v13 删披帛；v8~v12 标注为历史；构建脚本 12 部件无 ribbon）；`docs/FILE_STRUCTURE.md`（prism.glb / build_characters.py / ProceduralCharacter 改 12 节点、删除不存在的 `HazardSystem.ts` 条目、paperKit 去掉 `mixHex`、PlayerView 滑铲定稿 / 去披帛、`Effects.ts` 标注 P8 尚未创建、ProjectileView 补第二十批三种高度）；`docs/PHASES.md`（P5 表与 P6 / P7 历史验收项中过时的 5 层远景 / 16 节点 / 深色填充 / 旧导弹与 HUD 描述补注现状）。
- **验证**：`pnpm typecheck` / `lint` 干净；`pnpm test` **29 文件 / 316 用例全绿**；`pnpm build` 成功（仅体积提示）。无玩法 / 表现行为变化。

**2026-12-20 第二十一批：障碍物配色避开车道色系（用户「障碍物颜色也不要跟车道颜色类似，要有区分度」，已落码未提交）**：
- **车道色系**（`PaperDaylight` 调色板）：纸砖路面暖米白 + 路缘 `0xf6ead2`、路侧地面棕褐 `0xb9a98c`、速度带赭橙 `0xd98f63`、边轨砖红 `0xc2452d`、车道虚线藏青 `0x2f5d8a`；旧障碍色里的橙 `0xe76f51`、琥珀 `0xe9a23b`、牛皮纸棕 `0x8d7b5e` / `0xb08968`（3D）以及 2D 警示明黄 `0xffc233` 都与车道暖色系过近。
- **2D**（`obstaclePalette.ts` `PAPER_2D`）：致命（`lowBar` / `pillar` / `entity` / `wall` / `gapEdge`）= **警示玫红 `0xff2e88`**（叠墨黑条带），`beam` `0xff4ba0`，轻障碍 `slow` = 亮冷青 `0x17b6d9`，`pad` 亮翠绿 `0x2ecf7a`，`crumble` 亮紫 `0x9a6be0`，`frame` `0x2b2233`，`gap` `0x17121f`——全部为高饱和冷色 / 玫红，与暖米色车道和街景都拉开色相。
- **3D**（`PAPER_3D`）：致命统一为 **洋红 `0xd81e86`**，`slow` 亮冷青 `0x16accb`，`frame` 墨紫灰 `0x443858`，`pad` 翠绿 `0x28b477`，`crumble` 亮紫 `0x8460dc`，`gap` 保持 `0x2b2118`。
- **测试**：`obstacleDimension.test.ts` 更新 2D 语义色断言，并新增「障碍语义色（不含中性 `frame` / `gap`）与车道色 `floorSide / curb / band / dash / rail` RGB 距离 > 85」校验（3D / 2D 都查）。typecheck / lint 干净；`pnpm test` 29 文件 / 316 用例全绿；`pnpm build` 成功；冒烟（dev 5175）`p6b` 7/7、`p4` 17/17、`p7` 全绿、异常 0；实机截图 `.screenshots/v22-2d-a/`、`v22-3d-a/`。未改任何玩法数值 / 碰撞 / 判定 / 相机 / HUD。

**2026-12-20 第二十批：导弹三种发射高度（用户按截图指定「导弹在垂直方向上可以在这三个不同高度上发射：1. 滑铲高度 2. 正常奔跑高度 3. 第一次跳跃高度」，已落码未提交）**：
- **判定盒（`src/gameplay/projectiles/Missile.ts` + `CONFIG.projectiles.missile`）**：`MissileKind` 由 `missile_low / missile_high` 改为 `missile_slide / missile_run / missile_jump`，盒宽 0.44m、长 1.6m、高 0.45m 不变，只改竖直位置（与截图三条线对齐，地面 y=0 起算）：① `missile_slide` 滑铲高度 y ∈ **[0.42, 0.87]**（中心 0.645m）——压在滑铲碰撞高度 0.9m 内，站立 / 滑铲都会撞上，只能跳跃越过（首跳脚底高于盒顶约 0.60s）；② `missile_run` 正常奔跑高度 y ∈ **[1.25, 1.70]**（中心 1.475m）——命中站立奔跑，滑铲从下方（余量 0.35m）、跳跃从上方（脚底高于盒顶约 0.37s）都能躲；③ `missile_jump` 第一次跳跃高度 y ∈ **[2.52, 2.97]**（中心 2.745m）——下沿高于站立 1.8m，站立 / 滑铲从下方安全通过；首跳最高点脚底约 2.20m、身体顶约 4.0m，起跳时身体穿过该高度带会被击中（不要起跳）。
- **生成器与净空（`ProjectileSpawner.ts` + `CONFIG.projectiles.clearance`）**：`PROJECTILE_KINDS = ['missile_slide', 'missile_run', 'missile_jump']`（三种高度等概率随机，车道加权 / 弹速 / 预警 1.4s / 生成间隔 / 碰到即失败均不变）；`clearance` 按各自唯一躲法取值：`missile_slide` before 6.5m（低梁滑铲 6.6m 结束后要起身起跳）、`missile_run` 保持 4.3 / 4.7m、`missile_jump` before 9m（断崖首跳 8.43m 必须已落地，避免「必须跳又撞跳跃高度导弹」的必死组合），after 均 4.7m。
- **表现与文案**：`ProjectileView` 的 3D 弹体 / 激光射线 / 会合点准星 / 垂直定位光线与 2D 弹体 / 独立红线 / 流动箭头 / 目标准星本来就取 `projectile.y`（= 判定盒中心），三种高度自动生效，无需按类型分支；`texts.ts` 帮助要点改为「飞行物有红色预警射线：贴着滑铲高度来的要跳过，奔跑高度可滑铲或跳过，跳跃高度的别起跳」。
- **测试**：`projectiles.test.ts` 重写躲法用例为三种高度各自唯一躲法（滑铲高度：站立 / 滑铲 hitProjectile、跳跃安全；奔跑高度：站立 hitProjectile、滑铲 / 跳跃安全；跳跃高度：站立 / 滑铲安全、起跳 hitProjectile），判定盒用例改为校验三个高度带互不重叠且分别对齐滑铲高度 0.9m / 站立 1.8m / 首跳顶点 2.2m；`projectileView.test.ts` 改为遍历三种高度校验 2D 射线 / 准星 / 弹体高度 = 判定盒中心、尾翼高度 = 0.45m、`PROJECTILE_KINDS` 三项。`pnpm typecheck` / `lint` 干净；`pnpm test` **29 文件 / 316 用例全绿**；`pnpm build` 成功；冒烟（dev 5175）`p6b` 7/7（`projectileSeen3d: true`、`noExceptions: true`）、`p4` 17/17、`p7` 全绿、异常 0；实机截图 `.screenshots/v21-p6b/`。未改弹速 / 预警 / 命中即死 / 生成节奏。

**2026-12-20 第十九批：2D 障碍与街景撞色修复（用户「2D 维度下障碍物颜色与周边风景融合，玩家很难看清障碍物出现；给几个方案」，用户选择组合方案 C：背景街镇轻度降饱和 + 薄纸雾 + 障碍专属警示色 / 粗描边 / 贴地警示带，已落码未提交）**：
- **根因**：2D 街景与障碍共用 `y = 0` 地面基线且街景紧贴赛道后方（`ChunkView` 2D 路侧 `+x 8.6–12.8m`、近景 `5.3–7.1m`），屏幕高度完全重叠；街景暖红屋顶 / 绿树 / 木棕与旧 2D 调色板（深红 `0xa4161a` / 深绿 `0x386641` / 棕 `0x6f5e4a` / 深紫 `0x8a1c5c`）撞色；2D 代理只有 1px 白描边（WebGL 线宽上限），障碍融进街景。
- **障碍专属高可见体系（`src/render/themes/obstaclePalette.ts` + `src/render/ObstacleView.ts`）**：`PAPER_2D` 重做为场景街景中不出现的「墨黑 + 警示色」：致命（`lowBar` / `pillar` / `entity` / `wall` / `gapEdge`）= 警示明黄 `0xffc233`（叠加墨黑 `0x17121f` 条带），轻障碍 `slow` = 亮冷青 `0x18a8c8`，`beam` `0xffd24a`，`frame` 墨紫黑 `0x2b2233`，`pad` 亮翠绿 `0x2ecf7a`，`crumble` 亮紫 `0x9a6be0`，`gap` 墨黑 `0x17121f`；`styleOf` 拆出 `proxyPalette = obstaclePaletteFor('2d', theme)`：**所有 2D 代理（无论所属 chunk 是 3D 池还是 2D 池）一律使用 `PAPER_2D`**，3D 真实几何仍用 `PAPER_3D`；代理材质一律不透明（相位墙在 2D 下也挡实背后街景）。（注：本批的「警示明黄 / 明黄」在第二十一批按用户「障碍物颜色不要跟车道颜色类似」统一改为「警示玫红 / 玫红」`0xff2e88`，`slow` 改为 `0x17b6d9`，几何 / 描边 / 条带 / 警示带规则不变。）
- **厚奶油白描边背板（`ObstacleView.ts`）**：`proxyMesh` 重写为返回 Group = 彩色面片（保留 1px 白细线勾内缘）+ 后置外扩 `PROXY_OUTLINE_WIDTH = 0.07m` 的奶油白 `0xfff8ea` 背板（两个网格均 `userData.part = 'proxy'`，都带 `LineSegments` 子节点）；`proxyBand` 在面片前方（`x = PROXY_X − 0.004`）叠墨黑警示条带；`groundBand` 在障碍底部叠语义色贴地警示带（高 0.14m、中心 0.075m、带白框与 0.07m 白背板，位于 `x = PROXY_X − 0.03`）；`sectionHalo` 给断崖 / 崩塌平台断面加白框；`proxyMesh` 新增 `anchorY`（贴地三角形）与 `halo` 开关（锯轴心不加背板）。
- **逐类 2D 外观**：低梁（黄面 + 3 道竖墨条 + 接地黄带）；立柱（黄面 + 短柱 2 / 高柱 4 道墨黑横环 + 接地黄带）；移动块（黄面 + 2 道竖墨条 + 接地黄带）；铁架（两立柱加粗到 0.16m + 顶横梁 + 中横档，整体宽约 0.68m + 接地青带）；护栏（两立柱 0.15m + 横栏 0.78×0.22m + 墨黑警示纹 + 接地青带）；地刺（三根底宽 0.28m 的加宽三角锯齿 + 接地青带）；激光门（墨黑门框 + 明黄光束 + 预亮细线加高到 0.08m + 接地黄带）；摆锤锯（墨黑支点与摆臂 + 3 道明黄警示环 + 冷青锯片 + 明黄轴心 + 加高到 0.12m 的明黄地面带）；崩塌平台（断面白框 + 亮紫板侧影白框 + 加粗到 0.16m 的明黄上沿）；相位墙（2D 实体 = 不透明警示明黄面板 + 墨黑上 / 下 / 中压条，仍只在自身维度显示）；弹跳板（亮翠绿 + 白框）；断崖（断面白框 + 0.16m 明黄上沿 + 0.08m 竖边）。
- **背景街景轻度退后**：① `ChunkView.ts`：2D 视角下路侧 / 近景实例网格换成顶点色「退后」变体 `mutedBackdropGeometry`（饱和度保留 0.72、向暖白 `(0.95, 0.86, 0.72)` 混合 0.16，WeakMap 按原几何缓存；切回 3D 用回原几何）；② `ThemeManager.ts`：2D 视角把雾压近到 `FOG_2D_NEAR 20.4 / FOG_2D_FAR 44`（`updateFog2d` 按 `view2d`（`blend2d`）插值，3D 恢复 48–185）——障碍在距相机约 18m 处完全不受雾影响，近景花草约 5–10%、后排房屋约 20–35% 暖白纸雾；天空背景与远景剪影（`fog: false`）不受影响。
- **测试**：`tests/unit/render/obstacleDimension.test.ts` 新增「2D 专属高可见配色 + 奶油白厚描边背板」（锁定 2D 调色板语义色、每类障碍 2D 代理都有奶油白背板、3D 视图不混入 2D 配件）；`tests/unit/render/chunkView.test.ts` 新增「2D 视角：街景换降饱和变体并把雾压近一档，切回 3D 恢复原样」。`pnpm typecheck` / `lint` 干净；`pnpm test` **29 文件 / 316 用例全绿**；`pnpm build` 成功（仅体积提示）；冒烟（dev 5175）`p4` 17/17、`p6b` 7/7、`p7` 全绿、控制台异常 0。截图：实机 2D `.screenshots/v20-2d-b/`、`v20-2d-d/`、`v20-p6b/`、`v20-p4/`、`v20-p7/`，3D `.screenshots/v20-3d-a/`，障碍代理总览 `.screenshots/v20-preview/p0..p2/`（预览页与临时截图脚本为临时文件已删）。未改任何玩法数值 / 碰撞 / 判定 / 相机参数 / HUD。

- **2026-12-19 第十七批：HUD 移除倍率显示（用户「不要UI右上角的倍率了」，已落码未提交）**：`Hud.ts` 删除 `.hud-multiplier` 区块与 `multiplierValue` 更新（`HudState.multiplier` 字段保留，App 无需改动；结算页「最高倍率」与 F1 调试面板倍率不变），左上卡片状态行只留金币 / 星星；`hud.css` 删除 `.hud-multiplier*` 样式并取消 `.hud-pickups` 的 `margin-left: auto`。冒烟脚本同步：`p6b` 的 `hudMultiplierShown` 改为 `hudMultiplierRemoved`（DOM 无 `.hud-multiplier` 且 `.hud` 文本不含「倍率」），`p7` 的 `hudHasNewFields` 改为要求 `下次切换 / 总分 / 距离` 且不含「倍率」。验证：`typecheck` / `lint` 干净；冒烟 `p6b` 7/7（`hudMultiplierRemoved: true`、`noExceptions: true`）、`p7` 全绿（`hudVisible` / `hudHasNewFields` / `noExceptions` 均 true）、控制台异常 0；截图 `.screenshots/v18-p6b/p6b-coins.png`、`.screenshots/v18-p7/`。未改玩法数值 / 判定 / `HudState`。

**2026-12-19 第十批：导弹预瞄重构（用户「导弹的预瞄还差挺多问题，自行优化迭代」，已落码未提交）**：
- **查出的根因 / 问题**：① 3D 预警带终点写成 `meetZ + STRIP_OVERRUN`（方向反了）→ 射线在会合点**前方 1.5m 就断了**，红点悬在断口与玩家之间（预准差 1.5m），且 `z > stripEnd` 让导弹到达会合点前 1.5m 时整个预警提前消失；② 3D 预警是一条悬在 1.0–1.45m 高处的水平细带（宽 1.24m），追尾相机在 y≈4.2m 俯视 6° → 几乎被压成一条视线，远处只剩导弹附近的一小团，分不清「哪条车道 / 打在哪 / 什么时候到」；③ 红带颜色与红色系障碍（立柱 / 低梁 / 移动块）撞色，闪烁只有透明度变化、没有到位时机提示；④ 2D 只有一条静态红条 + 小方块，没有方向感与预警收紧。
- **二次迭代（用户反馈「有些效果但不足：对准角色的线过粗，3D 预瞄有点怪」）→ 最终形态**：
  - **2D 纤细激光**：`PROXY_RAY_WIDTH` 0.16 → **0.075m**（红线仅 ~4px）、亮芯占细红线 0.42；`PROXY_FLOW_HEIGHT` 0.46 → **0.22m**、`PROXY_FLOW_TILE` 0.95m，箭头贴图笔画收细（奶油 1.5px / 琥珀 5.2px 笔画）；`PROXY_BAND_HEIGHT` 0.18 → 0.12m 光晕；目标准星 2.05m→1.08m、贴图外环收细（0.86–0.93）+ 内菱形更细 + 中心点更小；测试锁定 `ray.scale.y < 0.1` 与流动带总高 ≤ 0.3m。
  - **3D 去杂乱**：删除上一版的「悬空命中高度方框 + 地面警示垫 + 菱形旋转准星 + 上空菱形警示标 + 空中整条人字纹警示纸带」（它们在追尾视角下叠成一团、像浮在路上的障碍/怪符号）；`strip` 改为**几乎不可见的淡红命中走廊薄雾**（透明度 1.5%–6%——沿视线看粗带会变成一条怪红杠）；激光改回**纤细红白激光**：红线（Line）+ 0.07m 宽白金亮芯（`rayBand`）+ 0.13m 宽红色柔光（`laserGlow`，半宽 0.065）；保留**贴地警示车道**（`warnLane`：角色脚下 `playerZ − 0.6m` → 会合点前 `meetZ + 1.15m`，透明底纹理 = 朱红 / 奶油细边界线 + 稀疏人字纹，中间透明不盖洞口；透明度 0.55–0.95 略加强）。
  - **3D 会合点目标组（`warnGate`）**：① `warnTargetOuter` 贴地分段圆环（8 段红 / 奶油弧 + 四向琥珀刻度 + 斜向小菱形，缓慢旋转；近处可读）；② `warnReticleOuter` / `warnReticleInner` **面向相机的锁定准星**（外环半径 = 走廊半宽 0.62m：四段朱红弧 + 伸出奶油十字刻度 + 中心琥珀菱，外环 2.2Hz 轻微呼吸缩放；内环琥珀细环随进度从 0.12 扩张到 1.0 = 与外环重合锁定完成、旋转），解决地面贴花在追尾视角被压成一条线的问题；③ `warnDrop` 垂直定位光线（奶油细线，从地面圆环中心升到空中激光端点高度，显示弹道高度）；④ 红点保留在激光端点 / 准星圆心。
- **贴图（`surfaceTextures.ts`）**：`createGroundLaneTexture`（透明底：细边界线 + 稀疏人字纹，二次迭代加强边界线 & 箭头对比）、`createArrowTapeTexture`（透明底细人字纹，2D 流动箭头，笔画收细）、`createReticleTexture`（128² 透明底纤细目标准星）；上一版的 `createHazardTapeTexture` 已删除（不再使用）。
- **测试**：`tests/unit/render/projectileView.test.ts` 2 例随最终形态更新（3D：警示带越过会合点、细激光亮芯宽 0.07m、`laserGlow` 存在、地面圆环 / 面向相机准星外环在激光端点高度 / 内环随进度扩张收紧 / 垂直定位光线高度 / 贴地车道范围 / 旧 `warnMarker` 已移除；2D：流动箭头 z 覆盖角色→导弹且总高 < 0.3m、细红线 `scale.y < 0.1`、uv 平铺、目标准星收紧、3D 下隐藏）。`pnpm test` **28 文件 / 314 用例全绿**；`typecheck` / `lint` / `build` 干净；冒烟 p6b 7/7、控制台异常 0（最终截图 `.screenshots/v13-p6b/`、`.screenshots/warn4-3d-03.png`、`.screenshots/v13-game-warn-crop.png`；预览页 / 临时脚本已删）。未改任何玩法数值 / 判定。

**2026-12-19 第九批：场景 / 障碍 / 飞行物纸雕建模升级（已落码，未提交）**：
- 用户目标「人物建模大致完成，优化场景建模、障碍物建模、导弹、陨石等等之类的建模」。未改任何玩法数值 / 碰撞盒 / 判定语义 / 测试锁定结构（312 用例全绿）。
- **折纸建模工具箱（新增 `src/render/models/paperKit.ts`）**：四棱台 / 四棱锥折面放样（`taperPart` / `pyramidPart`，带 uv 与硬法线）、硬折面圆柱 / 圆台 / 圆锥（`cylinderPart`）、低面数多面球（`ballPart`）、环面 / 圆环、多边形挤出（`extrudePart`）、菱形 / 三角片 / V 形折纸箭头（`chevronGeometry`，双盒拼合）；`shade` / `mixHex` 调色与 `merge`（复用 `mergeParts`，本次为其补上 uv 合并与缺 uv 补 0）。所有几何按参数缓存，合并成单几何 → 保持低 draw call。
- **纸纹与贴图（`surfaceTextures.ts`）**：新增 `createPaperGrainTexture`（128² 无缝纸纤维灰度图，3D 纸雕材质 map 相乘，避免塑料感）与 `createFloorStrataTexture`（地板侧壁纸层剖面，2D 地面不再是纯色大色块）；`createPaperSkyTexture` 重绘为 512² 五段渐变 + 剪纸同心光晕 / 长短放射光芒暖阳 + 7 朵硬边层叠剪纸云（冷色投影 + 奶油云体 + 顶部高光 + 平底托盘）+ 5 只纸鸟 + 颗粒（修复首版云形 SDF 未限制上方导致整列天空被染白的 bug）。`mergeParts` 现输出 uv，主题 `PAPER_MATERIAL` 与赛道材质叠加纸纹。
- **场景建模（`PaperDaylight.ts` / `ThemeManager.ts` / `ChunkView.ts`）**：10 类路侧与 4 类近景全部重做为多层纸雕（折面 + 切面明暗 + 小装饰）：拱门（花坛 / 折面柱 / 挑檐 / 门匾 / 挂灯）、层叠纸树（折面树冠球 + 枝桠 + 果 / 樱花飘瓣）、纸箱堆（封箱胶带 / 标签 / 翻盖）、纸房子（木构架 / 人字屋顶 / 烟囱炊烟 / 正反门窗花箱）、风车（折面塔 + 四片格栅叶）、旗杆（三折飘旗）、热气球（条纹球囊 / 吊篮 / 吊索 / 小旗）、灯塔（折面塔身 / 红腰带 / 观景台栏杆 / 发光灯室）、彩旗架（垂绳 + 七旗）、前景花丛 / 草丛 / 尖头栅栏 / 三朵蘑菇；远景 `hills` 改为尖峰三角波叠加 + 树线尖顶小树。赛道新增**赛道两侧草地绿坡**（`verge` 材质，3D 可见 2D 隐藏）与**奶油路缘带**（`curb`），边柱改为**纸雕提灯柱**（石座 / 藏青杆 / 朱红灯笼 / 杏黄顶饰，顶点色几何 + 纸纹材质，`createLanternPostGeometry`），速度带改为**双层 V 形折纸箭头**（更醒目的赤陶色），地板侧壁加纸层纹理。
- **障碍物建模（新增 `src/render/models/obstacleModels.ts`，重写 `ObstacleView.ts` 建模部分）**：12 类障碍全部改为纸雕几何 = 主色角色材质（`primary`）+ 中性纸雕顶点色材质（`accent`，警示条纹 / 徽记 / 第二配色），按「样式 × 类型 × 尺寸」缓存合并几何；保留全部 2D 代理 / 白描边 / 第一位可见网格的车道偏移与调色板颜色校验 / 激光 3 on 2 off / 摆臂仍为第一个 Group / 崩塌板仍为 `BoxGeometry scale.y=0.3` 等测试约定。低梁（折边横梁 + 斜面纯白警示带 + 菱形徽记 + 牛皮纸端帽）、立柱（收分折面柱 + 石座 + 奶油腰线 + 徽记 + 朱红尖顶 + 高柱小翼）、细铁架（四角立杆 + 六层横箍 + 斜撑 + 底座 / 警示顶灯）、护栏杆（三层折楞 W 梁 + 木桩 + 红白反光条）、断崖（红白警示齿 + 坑内三层深浅 + 撕裂纸边 + 坑中断板）、地刺（两排交错折纸尖锥 + 底板 + 警示条）、激光门（双发射塔含机匣 / 镜片 / 尖顶 + 奶油横梁挂旗 + 发光光束，自发光提高）、摆锤锯（顶板吊耳转轴 + 警示条纹摆臂 + 12 齿红圈锯片 + 琥珀锯芯 + 轴心 + 地面警示带双箭头，锯片自转）、崩塌平台（四列三行碎纸板 + 裂缝 + 红白警示边，随震动 / 坠落同步）、相位墙（奶油边框 + 护角 + 双面提示箭头：下带向上 = 跳、上带向下 = 滑铲）、弹跳板（双层踏板 + 弹簧片腰 + 顶面双箭头 + 琥珀灯钉）、移动块（纸雕方块 + 双向箭头 + 奶油压条 + 护角钉，高块带吊杆吊环 / 落地块带防滑脚垫）。
- **飞行物建模（`ProjectileView.ts` 重写网格与材质，判定与预警逻辑不变）**：导弹改为折面纸雕火箭——弹体半径取判定半径 0.72（略瘦于判定盒）、琥珀 8 边折面弹体 + 朱红尖锥 / 后掠纵尾翼 / 十字弹翼（纵尾翼高度仍 = 判定盒高度 `band.height`，保持 `missile.children[2]` 下标）+ 奶油 / 墨色环带 + 橙黄双层尾焰（普通混合，避免浅色天空加色泛白）+ 尾喷口；陨石改为 6 块折面岩块团簇 + 熔核与裂隙熔光 + 向上双层火焰尾迹，自转与尾迹抖动分离；落点预警升级为 12 段分段准星 + 四向箭头 + 随进度放大的内圈（保留 `children[1]` 缩放约定）；冲击波改为地面冲击环 / 八芒星 / 低矮爆破锥 / 8 片外翘纸火舌（仍与判定盒同尺寸，scale 不变）；顺带把 3D 会合点红点重新挂到 root（原先未挂入场景）。
- **拾取物补强（`PickupView.ts`）**：金币改为 16 边硬折面纪念币（阶梯外圈 / 内凹币面 / 凸起中心台 + 正反菱形浮雕，硬法线随自转逐面反光），星星保持立体倒角五角星。
- **验证**：`pnpm typecheck` / `pnpm lint` 干净；`pnpm test` **28 文件 / 312 用例全绿**；`pnpm build` 成功；冒烟（dev 5174）`basic` 无异常、`p4` 17/17、`p6` 17/17、`p6b` 7/7、`p6c` 通过，控制台异常 0；实机截图 `.screenshots/v9-game-3d.png`、`.screenshots/v9-game-2d-real.png`、`.screenshots/v9b-p6/`、`.screenshots/v9b-p6b/`，模型特写 `.screenshots/model-*.png`（预览页 / 截图脚本为临时文件已删）。性能：p6 截图 F3 约 5.5 万三角 / 320–375 draw call（此前约 4.9 万 / 262–289，仍远低于集显瓶颈）。未做 git 提交（等审查）。

**2026-12-19 第八批：v8 人物建模美术大升级 + v9 精修（已落码，未提交）**：
- 用户反馈「人物建模外观上还是可以提升 100 倍」，随后反馈「效果可以，但还是存在着继续优化的空间」；保留 16 关节节点 / 7 材质 / 28 张贴图管线，v8 重做造型与全部贴图，v9 针对观感继续精修。
- **v19-v21 跑姿 3D 观感修正（按反馈「3D 维度下跑姿奇怪，摆臂太靠近躯干」）**：`PlayerView.ts` 把跑动时的肩 Z 旋转由**内收**改为**外展**（原 `0.04 ∓ 0.05·cos` 正向=内收，把肘拉向躯干侧面），改为 `armRunLZ = −(0.18 + 0.05·cosArm)` / `armRunRZ = 0.18 − 0.05·cosArm`，即前摆外展约 7.5°、后摆约 13°，双臂在躯干两侧留出明显间隙后再前后钟摆；同时肘部屈曲基准 1.16→1.08（前摆手略放低到胸前，不再贴着胸口横穿），躯干 Y 扭转 0.26→0.20、头部补偿 0.21→0.16 减少肩膀过度内转。`typecheck / lint / test(312) / build` 全绿；预览 `.screenshots/char-v19/`、`v20/`、`v21/`（`run-back`、`run-threeq`、`run-side`、`run-chase`）。
- **v15-v18 跑姿优化（按目标「继续优化人物建模跑步时的姿态」）**：全部在 `src/render/PlayerView.ts`：
  - v15 步态节奏：后蹬髋摆 +0.72、小腿折叠峰值 103°（u=0.5），并把提膝相位后移到 u=0.72（髋 −0.46 / 膝 1.26）形成「膝领先前摆」冲刺腿型；脚掌触地勾脚 −0.26、蹬离压脚背 0.68；腾空抬升 `FLIGHT_LIFT` 0.055→0.07。
  - v18 摆臂：上臂 `0.18 ± 0.62·cos`（前摆世界角约 −25°、后摆约 +63°），肘部 `1.16 ∓ 0.72·cos − 0.06·cosFore`（前摆收约 111° 手抬到胸前 / 下巴，后摆打开到约 22° 手明确甩到臀后外侧约 0.26m）；肩内收随摆臂变化（前摆内收 0.09 / 后摆外展 0.01）。
  - 躯干：前倾 0.28 + 俯仰随步态 0.025，肩髋反向扭转 −0.26·cosArm、侧滚 0.05·sinArm；头部反向补偿 −0.20 / 0.21·cosArm / −0.038·sinArm 稳住视线。
  - 校验：`typecheck / lint / test(312) / build` 全绿；预览 `.screenshots/char-v15/`、`char-v16/`、`char-v17/`、`char-v18/`（`run-side`、`run-threeq`、`run-back`、`run-chase`）。
- **v14 修复 3D 追尾视角背臀观感（按反馈「3D 维度下这个地方看着很怪」）**：移除 `build_characters.py` 中夹克后摆双燕尾（垂在臀部的象牙白布片）与裤腿外侧宽象牙白条，后者改为 `front` 细发光运动线（宽度减半、厚 0.003）；背面衣摆在腰线干净收口，腰下读作整条深靛蓝长裤。12 节点 / 高 1.88m / 居中偏移 0.0885 / 脚本 14292 三角面 / `check-assets.ts` 三角面 3247 / 前侧 z 0.060 / 后侧 z -0.228 / 28 贴图内嵌；`typecheck / lint / test(312) / build` 全绿；预览 `.screenshots/char-v14/`（`model-back`、`run-chase` 对应游戏内视角）。
- **v13 移除背后披帛外部配套（按反馈「有些怪、没有灵动效果，去掉」）**：删除 `prism.glb` 中 4 个披帛节点（`prism_ribbon_l1/l2/r1/r2`）及 `build_characters.py` 的 `Part.ribbon()` / `ribbon_rows()` / RIBBON 常量；同步移除 `PlayerView` 的 ribbon 绑骨字段、`applyRibbonPose()` 与重挂行，及 `ProceduralCharacter` 兜底披帛节点 / `ribbonGeometry` / `ribbonRows` / `StripRow`。节点 16 → **12**（`torso / head / arm_l,r / forearm_l,r / leg_l,r / shin_l,r / foot_l,r`），居中偏移仍 0.0885（PIVOTS 无需改），高 1.88m / 脚本 14380 三角面 / `check-assets.ts` 三角面 3268 / 后侧 z -0.228 / 28 贴图内嵌；背后仅剩双燕尾 + 单层棱晶小翼。`typecheck / lint / test(312) / build` 全绿；预览 `.screenshots/char-v13/`。
- **v12 P2 材质去塑料感与画风统一**：全部材质金属度下调（primary ≤0.06 / secondary ≤0.08 / hair ≤0.04 / front 0.04~0.16 / back 0.03~0.16）、粗糙度提高（布料 0.66~0.86、头发 0.54+、眼睛 0.24）；贴图加入低频**假 AO 斑驳**与 `paper_grain()` 纸纤维颗粒法线；primary / secondary 主色与青色滚边降饱和（灰蓝 / 莫兰迪青）；`PlayerView` 轮廓光整体压低（core 0.42 / wing 0.40 / primary 0.20 / secondary 0.16 / other 0.08）。几何与节点不变（14700 三角面 / 高 1.88m / 3340 check-assets 口径 / 28 贴图）；`typecheck / lint / test(312) / build` 全绿，冒烟 `basic`（`.screenshots/v12-basic/`）；预览 `.screenshots/char-v12/`。
- **v11 P1 身体结构与衣服简化**：上臂三角肌鼓点 → 肱二头微前鼓 → 肘收细、前臂肘窄 → 肌腹微鼓 → 腕收，袖口 / 腕环同步收细，肩片压扁变小贴合肩线；手掌放大、四指加指节环并加长；大腿臀腿衔接收窄并向膝收细，小腿加膝部收窄 + 裤褶环 + 小腿肚曲线，外侧条纹随裤型内收；骨盆底环放宽衔接。夹克前襟白色厚折边改为前侧强调色**细滚边**，立领降低减外翻，移除左侧垂坠腰饰与背翼下层（背后只留 1 层小翼 + 双燕尾 + 披帛）；象牙白底色压到 0.935 / 0.815 并降滚边自发光 0.42 兼顾防过曝与不发灰。结果：高 1.88m / 脚本 14700 三角面 / 居中偏移 0.0885（PIVOTS 同步 0.089 / 0.077 / −0.023 / −0.071）/ `check-assets.ts` 三角面 3340 / 前侧 z 0.063 / 后侧 z -0.114；`typecheck / lint / test(312) / build` 全绿；预览 `.screenshots/char-v11/`、`char-v11b/`。
- **v10 头发 + 脸深度重构（按用户「有些角色建模地方奇怪」建议选定方向）**：头发改为**发片层方案**——`open_loft` 开脸发壳（连续覆盖两侧 / 后脑 / 头顶，发丝纹理沿环向垂落）+ 头顶发量球 + 9 片更宽更薄（0.0055）的偏分刘海（含顶前衔接片）+ 头顶发旋到后脑 10 片薄长束（取代放射状「花冠」尖刺）+ 更薄的鬓发，高马尾 / 呆毛保留；脸部立体化——脸型加颧骨 / 眉弓环并略收中庭，眼片内嵌进脸面（边缘沉入皮肤）并新增**上眼睑 / 眉骨脊**皮肤薄片压住眼片上缘，鼻子改为从眉间延伸的鼻梁（不再是孤立水滴），嘴加宽、唇线加粗，腮红内收，脖子略收细。结果 `prism.glb` 高 1.88m / 脚本 14288 三角面 / `check-assets.ts` 三角面 3304 / 28 贴图内嵌；`typecheck / lint / test(312) / build` 全绿；预览 `.screenshots/char-v10c/`（过程 `char-v10/`、`char-v10b/`）。
- **v9 精修**：`PlayerView` 降低 skin / hair / eye（`other` 角色）的青色轮廓光 0.28 → 0.14（secondary 仍 0.28），肤色与发色不再被染绿；头发贴图再压暗降光泽（更偏蓝紫、发梢冰青减弱）、虹膜纵向略收（iry 0.54）眼神更聚焦；肩育克压扁（rz 0.032）减轻球状肩；头顶发束压低收窄轮廓更利落；运动鞋新增 2 道靛蓝鞋带横条。结果 `prism.glb` 高 1.88m / 脚本 13416 三角面 / `check-assets.ts` 三角面 3141 / 28 贴图内嵌；`typecheck / lint / test(312) / build` 全绿，预览 `.screenshots/char-v9/`。
- **配色与服装重设计**：`secondary` 由宝蓝改为**象牙白折纸机能面料**（折纸切面明暗 + 钴蓝细折线 + 青色微滚边）做**开襟短夹克**（新增 `Part.open_loft()` 前襟 V 形敞开的壳面放样 + 门襟折边 + 低立领 + 颈后垂帽 + 后摆双燕尾）＋肩育克＋罗纹袖口 / 裤口＋手套背＋运动鞋面；`primary` 由墨青改为**深靛蓝斜纹机能布**（弱 V 形运动纹 + 拼缝车线）做内搭 / 束脚长裤 / 拼袖 / 腰带 / 鞋头鞋跟鞋底 / 手套；蓝白撞色在暖色纸雕白昼场景里远近景都更有层次。
- **动漫风人脸**：脸型改尖下颌 + 前突下颌线；`prism_eye` 重绘为 2×2 图集——**杏眼**（杏眼开口 + 大青蓝渐变虹膜 + 放射纹理 + 深色角膜缘 + 竖椭圆瞳孔 + 双高光 + 粗上睫毛 / 眼角上挑 / 下眼线 / 双眼皮褶 / 上眼睑投影 + 眼周桃色眼影）、弧眉、微笑唇（上唇线 + 下唇高光）、**腮红**；眼睛卡片放大到 49×50mm。
- **层次长发**：8 片更宽更薄的交叠偏分刘海（露出眉眼）+ 鬓发 + 平滑羽状头顶 / 后脑层次发束 + 高马尾（主束 + 两侧发丝 + 后层）+ 呆毛 + 发圈晶饰 / 左右棱晶发夹；`hair` 贴图降对比降光泽（发丝频率 18、rough 0.44、metal 0.06、发色更蓝紫 + 冰青发梢），消除「塑料管 / 条纹头盔」感。
- **其它**：夹克拼袖肩头收窄 + 象牙白肩育克消除泡泡肩，袖外侧象牙白条 + 发光滚边；运动鞋重塑（象牙白鞋面 + 靛蓝鞋头 / 鞋跟包片 / 橡胶鞋底 + 鞋舌光条 + 鞋侧发光标）；披帛第二段 0.46 → 0.50m。
- **结果**：`prism.glb` 高 1.88m / 脚本 `loop_triangles` 13336 / 1.73MB / 居中偏移 z = 0.0865 ≈ 0.087（`ProceduralCharacter.PIVOTS` 已同步 0.087 / 0.075 / −0.025 / −0.073）；`check-assets.ts`：`✓ prism.glb：高 1.88m | 脚底 y 0.000m | x 对称误差 0.000 | 前侧 z 0.061 | 后侧 z -0.137 | 三角面 3115 | UV + 28 贴图内嵌`。
- **验证**：`pnpm typecheck` / `pnpm lint` 干净；`pnpm test` 28 文件 / 312 用例全绿；`pnpm build` 成功；冒烟 `basic`（`.screenshots/v8-basic/`）与 `p7`（`.screenshots/v8-p7/`）；角色预览 `.screenshots/char-v8c/`（模型与跑步序列，`.screenshots/char-v8a/`、`char-v8b/` 为迭代过程）。未改任何玩法数值。

**2026-12-19 第七批：v7 人物化重塑 + 跑步摆臂修正（已落码，未提交；造型 / 贴图已被第八批 v8 升级，摆臂修正保留）**：
- 用户反馈「角色建模没有人脸、衣服、头发等人类特征，跑步摆臂姿势也有问题」；重做 `prism.glb` 为**人类跑者「棱镜 Prism」**，并重调 `PlayerView` 跑姿手臂。
- **人脸（`prism_skin` + `prism_eye`）**：皮肤材质做脸型放样（下巴 → 下颌 → 脸颊 → 眼线 → 额头 → 颅顶）+ 鼻梁鼻尖 + 耳朵 + 脖子；`prism_eye` 面部细节图集 + `Part.card()` 弯曲面片贴出眼睛（眼白 / 青蓝虹膜 / 瞳孔 / 高光 / 睫毛）、深靛蓝斜挑眉、肤色底微笑唇线。
- **头发（`prism_hair`，深靛蓝发丝 + 冰青挑染高光 + 发梢渐亮）**：发顶 / 后脑发量 + 7 片交叠尖束刘海 + 鬓发 + 头顶 / 后脑刺猬发束 + 高马尾（发束 + 两侧发丝）+ 呆毛 + 发圈 / 右侧棱晶发夹（front accent）。
- **衣服**：深墨青运动内搭 + 束脚长裤（`primary`，接缝 / 青色滚边 / 棱镜暗纹 + 裤腿外侧白色条纹）与宝蓝短款运动夹克（`secondary`：立领 + 颈后垂帽 + 前襟发光拉链 + 胸口棱镜徽章 + 后摆双燕尾 + 左侧垂坠腰饰 + 夹克长袖 + 露指手套 + 发光腕环 + 运动鞋）；腰带 + 腰扣晶；袖外侧发光条 / 鞋侧晶标；双手为掌心朝内的手掌 + 四指（半握微屈）+ 拇指（皮肤）；背部保留 2 层棱晶翼饰 + 2 段式披帛（`back`）。
- **贴图**：`prism_textures.py` 扩为 **7 材质 × 4 = 28 张内嵌 JPEG**（新增 `skin` / `hair` / `eye`，`_tex_eye` 为 2×2 面部细节图集：眼睛 / 眉毛 / 嘴 / 睫毛深色块）；7 材质都带 baseColor / emissive / ORM / normal，`PlayerView` 材质角色识别兼容（skin / hair / eye → other，仅轮廓光）。
- **关节链**：仍为 16 节点、同名同枢轴约定（仅整体居中后 z 偏移回到 0.074，`ProceduralCharacter.PIVOTS` 已同步）；高 1.87m、脚底 y = 0、脚本 `loop_triangles` 8720（check-assets 口径 2254）。
- **跑步摆臂修正（`PlayerView.ts`）**：
  - 原：上臂摆幅 -0.71…+0.43 rad、肘屈 1.04–1.60 rad 且肩外展 0.11 rad，导致前摆时前臂接近水平伸出、手像「端盘子 / 僵直前伸」，几乎看不到后摆。
  - 新：上臂 `-0.04 ± 0.48·cos`（前摆 -0.52 / 后摆 +0.44，相对前倾躯干 ≈ 前 24° / 后 39°）；肘屈 `1.42 ∓ 0.34·cos`（前摆约 100° 收紧、后摆约 62° 打开，且带 0.05 前臂相位滞后），前摆时前臂上抬约 20° 指向胸前、手到胸高，后摆时前臂接近垂直、手自然落到髋侧；肩内收 `+0.035 − 0.02·cos`（左）/ `-(0.035 + 0.02·cos)`（右），肘尖朝后不朝外；腾空手臂外展 0.26 → 0.12、肘屈同步收敛。手部几何由扁平「手刀」改为掌心朝内、四指半握，侧面轮廓不再像水平伸掌。
- **校验与验证**：`check-assets.ts` 贴图检查改为 7 材质 × 28 张内嵌，结果 `✓ prism.glb：高 1.87m | 脚底 y 0.000m | x 对称误差 0.000 | 前侧 z 0.063 | 后侧 z -0.119 | 三角面 2254 | UV + 28 贴图内嵌`；`pnpm typecheck` / `pnpm lint` 干净；`pnpm test` 28 文件 / 312 用例全绿；`pnpm build` 成功；冒烟 `p7`、`p4`、`basic`（dev 5174，截图 `.screenshots/v7-p7/`、`.screenshots/v7-p4/`、`.screenshots/v7-basic/`）；角色预览 `.screenshots/char-v7c/`（模型）与 `.screenshots/char-v7d/`（跑步序列）；未改任何玩法数值。
- 说明：本次起若 Blender MCP 不可用，可用无头方式重建：`blender --background --python art-source/blender/build_characters.py`（已验证，脚本自动 reload `prism_textures`）。

**2026-12-19 第六批：棱镜 v6 折面造型 + 程序化贴图（已落码，未提交；造型与贴图已被第七批 v7 取代）**：
- 用户反馈「外观还是不好看，这一轮完成人物贴图，目标是特征鲜明、棱角分明」；通过 Blender MCP 在 Blender 5.3 实机迭代 `art-source/blender/build_characters.py`、新增 `art-source/blender/prism_textures.py` 并重新导出 `prism.glb`。
- **造型 v6（棱角分明）**：全身改为低边数硬折面放样（`smooth=False`、8–12 边超椭圆截面）：折面胸甲（V 形下探 + 两道 Λ 折脊 + 胸前 V 形棱光嵌条）、尖瓣立领 + 颈后领翼、棱甲肩盖 + 双层后掠肩翼 + 肩顶晶刺、肘后尖刃 / 腕刃、菱形膝盾 + 膝晶、前胫棱脊护胫 + 小腿后掠鳍、尖头战靴 + 脚背棱脊、多面盔体 + V 形折线双层护目镜（外框 + 发光镜片）+ 额心晶 + 后掠耳翼 + 三叉风卷头冠、背后 6 片扇形棱晶翼（3 层 × 左右）+ 硬折双燕尾 + 左侧垂坠腰饰 + 保留 2 段式披帛（与硬甲形成柔和对比）。16 节点名 / 层级与枢轴约定不变（整体居中后 z 偏移由 0.074 → 0.105，`ProceduralCharacter.PIVOTS` 已同步），高 1.88m、脚底 y = 0、脚本 `loop_triangles` 4600（check-assets 口径 2781）。
- **贴图（UV + 16 张内嵌贴图）**：所有几何体生成 UV（放样：环向 × 纵向；棱片：截面周长 × 沿脊；护目镜 / 披帛：网格 uv）；`prism_textures.py` 用 numpy 程序化生成 4 材质 × 4 张可平铺贴图——baseColor 1024² JPEG（sRGB）、emissive 1024² JPEG（sRGB）、ORM 512² JPEG（Non-Color，G = 粗糙度 / B = 金属度）、normal 512² JPEG（Non-Color，切线空间法线）——写入 Principled BSDF（Base Color / Emission Color / Roughness / Metallic / Normal，Emission Strength = 1.0），JPEG 原样内嵌进 GLB（1.9MB，无外部 uri、无扩展）。四套图案：primary 深青黑机能底衣 + 青色菱形棱镜网格（克制自发光）；secondary 钴蓝折纸甲 + 大块菱形切面明暗 + 冰白镶边 + 刻线；front 冰白冰晶 + 青 / 蓝 / 紫 / 品红 / 金棱镜色散；back 深蓝 → 青 → 冰白 → 尾端彩虹光谱 + 星屑（披帛 / 背棱翼共用）。`PlayerView` 仍按材质名识别核心 / 棱翼做自发光呼吸与受击闪红（emissiveFactor = [1,1,1] 搭配 emissiveTexture），菲涅尔轮廓光注入兼容。脚本在已打开的 Blender 会话里通过 `importlib.reload(prism_textures)` 确保贴图代码每次生效。
- **校验与验证**：`scripts/check-assets.ts` 新增 `uvOnAllPrimitives` / `texturedMaterials`（4 材质 × 4 贴图，16 张图）/ `texturesEmbedded` 三项检查，结果 `✓ prism.glb：高 1.88m | 脚底 y 0.000m | x 对称误差 0.000 | 前侧 z 0.116 | 后侧 z -0.147 | 三角面 2781 | UV + 16 贴图内嵌`；`pnpm typecheck` / `pnpm lint` 干净；`pnpm test` 28 文件 / 312 用例全绿；`pnpm build` 成功；冒烟（dev 5174）`p7`、`p4`、`basic` 通过（截图 `.screenshots/v6-p7/`、`.screenshots/v6-p4/`、`.screenshots/v6-basic/`）；角色预览 `.screenshots/char-v6/`（正面 / 侧面 / 背面 / 四分之三 / 脸部 / 躯干 + 跑动序列，对照 Blender `look` 多视角）。未改任何玩法数值。
- 说明：当时的本地预览页 `char-preview.html`（front / back / side / threeq 等机位）已在 2026-12-23 工作区整理中删除，不入库。

**2026-12-19 第五批：角色建模 / 动作重塑（v5，已落码，未提交；造型与贴图已被第六批 v6 取代，步态 / 动作保留）**：
- 用户反馈「角色建模过于坚硬，动作也不自然」；通过 Blender MCP（端口 9876）在 Blender 5.3 实机迭代 `art-source/blender/build_characters.py` 并重新导出 `prism.glb`。
- **建模 v5（有机流线 + 飘逸层次 + 踝关节）**：去掉人偶感球关节——躯干→骨盆→大腿、肩→上臂→前臂、髋→膝→小腿都是 Catmull-Rom 细分平滑的连续放样（收腰宽肩、三角肌隆起、袖口微喇叭、小腿肚弧度、膝 / 肘衔接不鼓球）；开放式薄壳立领、胸甲 V 形护胸、燕尾短袍下摆（前开衩上提、后摆垂落，遮住髋部过渡）；宽羽片肩饰取代球状肩甲；风卷式层叠头冠羽 + 后掠耳翼；双层弧面护目镜（外框副色 + 发光镜片，镜片凸出 5mm 消除两层曲面相交锯齿）；背后两对棱晶翼 + 左侧垂坠腰带 + 加长披帛。**新增 `prism_foot_l / prism_foot_r` 踝部枢轴节点**，战靴独立于小腿；共 **16 个节点**（torso / head / arm×2 / forearm×2 / leg×2 / shin×2 / foot×2 / ribbon×4），高 1.84m、脚底 y=0、x 对称误差 0、脚本 `loop_triangles` 11778（check-assets 口径 2114），4 材质名不变；`check-assets` 通过（前侧 z 0.090 / 后侧 z -0.109）。
- **`ProceduralCharacter.ts`** 同步为 16 节点（新枢轴 / 踝节点）与同风格近似造型（`?proc=1` 预览可核对）。
- **动作 v5（`PlayerView.ts`）**：单腿周期步态改为**关键帧三次 Hermite 周期采样** `sampleCycle(keys, u)`（u=0 脚跟着地；支撑相 21%：髋 -0.64→+0.62、膝 0.42→0.64→0.18、脚掌世界角 -0.22→0→+0.66；摆动相提膝峰值 1.76、前伸落地；步频 `RUN_CADENCE = 16` ≈ 5.1 步/秒，蹬地行程 ≈ 0.78m / 地面 0.91m，滑步仅约 14%）；**支撑期骨盆高度由支撑腿长度反推** `gaitVerticalOffset(u)`（大腿 0.42 / 小腿 0.39 / 踝高 0.135，鞋底在支撑相始终贴地 y=0；腾空段在蹬离 / 触地两端间平滑缓动 + 0.055m 半正弦抬升）；**脚踝按「世界脚掌角度」做滚动**（再减去大腿 + 小腿累计转角换算成踝相对小腿旋转）；对侧摆臂（摆臂滞后 0.2、前臂滞后 0.55 rad：后摆 +0.44 / 前摆 -0.72，屈肘 -1.04 ~ -1.60）；躯干前倾 0.24 + 肩髋反向扭转 0.19 + 头部反向补偿；重心左右摆动 0.022m（支撑中期压向支撑侧）；腾空（起跳提膝 / 下落伸腿分腿、手臂配平）、落地（屈膝下沉 + 脚踝反向抵消保持脚掌贴地）、滑铲（低姿折腿：前腿前伸脚跟着地、后腿折叠膝贴地、躯干后仰 -0.92、后手撑地、前手配平，视觉高度约 1.05m，整身下沉 0.46m）、待机（自然垂臂微屈肘 + 呼吸 + 重心轻摆 + 缓慢环顾）、变道侧倾 / 受击后仰保留；披帛加长后加大后飘基角（跑动 `0.34 + 0.62·flow·wind`）与波动幅度。
- **验证**：`pnpm typecheck` / `pnpm lint` 干净；`pnpm test` **28 文件 / 312 用例全绿**；`pnpm build` 成功；`node scripts/check-assets.ts` 通过；冒烟（dev 5174）`p7` 16/16、`p4` 17/17、`p6b` 7/7、`p6` 5/5、`p6c` 4/4、`p5` 5/5、`basic` 无异常，控制台异常 0；角色预览截图 `.screenshots/char-v5/`、`.screenshots/char-v5b/`（GLB 模型 / 跑 / 跳 / 滑 / 待机 / 变道）与 `.screenshots/char-v5-proc/`（程序化兜底）。未改任何玩法数值。

**2026-12-18 第四批：角色建模升级 + 自适应画质 / 卡帧修复（角色模型与动画已被第五批 v5 取代，画质 / 卡帧部分保留；已落码，未提交）**：
- **角色建模升级（Blender MCP + `art-source/blender/build_characters.py` 重写）**：~~当时为 6 个部件节点 / 3144 三角面 / 高 1.86m~~ → 见上方第五批 v5（16 节点 / 11778 三角面 / 高 1.84m）。
- **角色动画与建模效果（`PlayerView.ts`）**：材质**菲涅尔轮廓光**（`onBeforeCompile` 在 `<opaque_fragment>` 前把 `rimColor · pow(1 − dot(normal, viewDir), 2.6) · rimStrength` 加进 `outgoingLight`；主体主色、核心 / 棱翼强调色）、核心 / 棱翼自发光呼吸、受击闪红时压暗轮廓光。特效：光环精灵、浮游晶片 3 → **5 枚**（轨道半径 / 高度异相位）、**地面光环**（贴地加色圆环，呼吸 + 随速度 / 滑铲变化）、**速度拖尾**（贴地前宽后窄加色飘带，透明度随移动 / 速度 / 腾空）、**落地冲击环**（固定落点扩散消散）。不参与任何判定。（动作驱动已在第五批重写。）
- **卡帧根因（实测）**：集显（Intel UHD Graphics）+ 高分屏下原默认 **high 档**（全屏 MSAA 2x HalfFloat + UnrealBloomPass 5 级 mip 链 + 2048² 每帧阴影 + 5 采样径向拉伸 + 5 个 HUD `backdrop-filter: blur(4px)`）仅 **24.9 FPS（p50 38ms）**；且 `Renderer.setGradeState` 之前替换 `gradeUniforms` 对象而非 `.value`（ShaderPass 又克隆了一份 uniform），高速径向拉伸 / 受击红晕实际从未生效。
- **自适应画质（新增 `src/render/QualityGovernor.ts`）**：三档预设 `low / medium / high`——high：像素比 ≤2、MSAA 2、1/2 分辨率泛光、2048² 每帧阴影、径向拉伸、像素预算 6M；medium：像素比 ≤1.25、无 MSAA、1/4 分辨率泛光、1024² 隔帧阴影、像素预算 2.1M；low：直接渲染到屏幕（无后期 / 无阴影更新、初始即低档时直接关投影避免空采样）、像素比 ≤1、像素预算 2.4M。`pickInitialTier(gpu)` 按 GPU 渲染器字符串选起点（软件渲染 low；Intel 集显 / Mali / Adreno / PowerVR medium；其余独显 high）；`QualityGovernor` 只降不升（预热 1.5s 后按 0.5s 窗口：平均帧 > 22ms 或 ≥2 帧 > 45ms 记慢窗口，连续 2 个慢窗口降一档；超大帧间隔 > 0.25s 丢弃并清窗；降档后冷却 0.8s），避免 60Hz 下反复升降 + 重建渲染目标造成新的卡顿。dev-only `?fx=high|medium|low|nobloom|nomsaa` 锁定档位 / 单项排查。
- **`Renderer.ts` 重写**：去掉 `EffectComposer / UnrealBloomPass / ShaderPass / OutputPass`，改为手写后期链——场景 → 离屏 HalfFloat 目标（可选 MSAA）→ 亮部提取（4 点下采样 + 软阈值）→ 可分离高斯模糊 H/V（5 采样）→ **一次合成**（泛光叠加 + 纸雕调色 + Neutral 色调映射 + sRGB + 纸颗粒 / 暗角 / 3 采样径向拉伸 / 受击红晕），比原 5 级 mip 泛光链轻得多；`setGradeState` 改为直接写合成材质 uniform（修复失效的 uSpeed / uDamage）；尺寸 / 档位变化一次性重建离屏目标，像素预算兜底 4K / 超宽屏。
- **阴影节奏**：`webgl.shadowMap.autoUpdate = false`，由 App 按档位调用 `requestShadowUpdate()` 触发（high 每帧 / medium 隔帧 / low 停更并将 `sun.shadow.intensity = 0`；初始即 low 时 `castShadow = false` + `shadowMap.enabled = false`）；high 2048²、medium 1024²（切换时释放旧贴图）；无运行时材质重编译。
- **逐帧热点清理**：HUD 去掉 5 处 `backdrop-filter: blur(4px)`（改为更高不透明度纸面底色；WebGL 画布上每帧合成器模糊在集显上很贵）与文案 / 闪光 DOM 只在变化时写入（`Hud.ts`）；`PickupManager.sync(chunks, revision)` 版本未变直接跳过（原来每个逻辑步 `Set + flatMap` 重建列表）；`PickupView` 无拾取物时不重传实例矩阵；`ChunkView.setView2d` 只在切换时遍历槽位（原来每帧对所有障碍设可见性 / 复位动效）；`PickupManager` / `Hud` / `QualityGovernor` 均有对应单测。
- **验证（第四批）**：`pnpm typecheck` / `pnpm lint` 干净；`pnpm test` **28 文件 / 312 用例全绿**（新增 `tests/unit/render/qualityGovernor.test.ts` 9 例）；`pnpm build` 成功；`node scripts/check-assets.ts` 通过（`✓ prism.glb：高 1.86m | 脚底 y 0.000m | x 对称误差 0.000 | 前侧 z 0.152 | 后侧 z -0.177 | 三角面 2242`，三角面为 POSITION accessor 顶点数 / 3 口径，实际 3144）。冒烟（dev 5175）：`p7` 16/16、`p4` 17/17、`p6` 5/5、`p6b` 7/7、`p6c` 4/4、`p5` 5/5、`basic` 无异常、`smoke-throttle --rate 6` maxSteps 6，控制台异常 0；无头软件渲染自动落 `画质 low | 像素比 1`。真机实测（本机 Chrome headed，Intel UHD，1266×626 CSS / DPR 1.5）：改前默认 high **24.9 FPS（p50 38ms、p95 48.8ms）** → 改后 auto（Intel → medium）**80.9 FPS（p50 12.1ms、p95 18.6ms）**，强制 high 45.5 FPS、low **117 FPS**；ego lite（1377×751 / DPR 1.65）默认落到 medium，F1 面板 `画质 medium | 像素比 1.25`。未改任何玩法数值（速度 / 跳跃 / 碰撞 / 密度 / 计分）。
- **已知**：Blender 预览 / 游戏内为实时阴影 + 泛光；`prism.glb` 三角面（v5 为 11778）为脚本 `loop_triangles` 统计，`check-assets` 打印的「三角面」为 POSITION accessor 顶点数 / 3（索引网格口径），两者口径不同。

**2026-12-18 第三批：死代码清理 + 文档校正（已落码，未提交）**：
- 清理 `appearances.json` / `appearanceCatalog.ts` 中仅供已删除外观卡使用的 `entrance` / `silhouette` / `tagline` / `trail` 字段（`APPEARANCE_FIELDS` 收窄为 `id / name / codename / model / palette`，配色 4 色 primary / secondary / accent / shadow）；同步修正 `appearanceParity.test.ts`。
- 删除无引用的工具 / 类型：`Settings.volumePercent`、`core/math.remapClamped` / `isFiniteNumber`、`core/easing.easeOutCubic`、`layers` 的 `COLLISION_LAYERS` / `CollisionMask` / `layerMaskForDimension` / `CollisionLayerBox`、`ProceduralCharacter.Silhouette`、`Pillar.PillarVariant`（`PILLAR_VARIANTS` 改为模块内常量）、`Warning.warningRemaining`。
- 移除 F1 中恒为 1 的「主题过渡进度」（`ThemeManager.blend` / `DebugStats.themeBlend`），主题行只显示 `主题 纸雕白昼`。
- 校正全部文档中残留的三主题 / 三外观 / 外观选择界面 / 旧画质参数描述：`README.md`、`docs/PHASES.md`、`docs/TECH_DESIGN.md`、`docs/BALANCE.md`、`docs/CHUNK_FORMAT.md`、`docs/FILE_STRUCTURE.md`、`docs/ASSET_PIPELINE.md`（历史记录标注「已废弃」或改写为当前实现）。
- 质量门：`pnpm typecheck` / `pnpm lint` 干净；`pnpm test` **27 文件 / 303 用例全绿**；`pnpm build` 成功。

**2026-12-18 第二批：外观只留棱镜 + 画质 2.0（已提交并推送 `094a7a5`，用户已审查）**：
- **外观只保留「棱镜 · Prism」**：删除重锚 Anchor / 幽狐 Wisp —— `public/assets/models/anchor.glb` 与 `wisp.glb` 已删，`src/gameplay/appearances.json` 只剩 prism；`AppearanceId` 收窄为 `'prism'`（原 `AppearanceSilhouette` / `entrance` / `tagline` / `trail` 已在第三批一并删除），`resolveAppearanceId` 把旧存档里的 `anchor` / `wisp` / 中文名 / 未知值一律安全回退到 `prism`；`ProceduralCharacter.ts`、`Appearance.ts`（已删除）、`screens.css` 同步收敛；`build_characters.py` 只导出 prism（Blender 5.3 无头重导：高 1.85m / 126 三角面），`scripts/check-assets.ts` `EXPECTED = ['prism']`；单测 `appearanceParity.test.ts` 重写为单外观约束、`save.test.ts` 改为旧 id 回退断言；冒烟 `p7` 改为 `menuNoAppearanceEntry`（主菜单不含外观选择入口），16 项全过。
- **渲染与后期 2.0**（`Renderer.ts`）：`toneMappingExposure` 1.0 → **1.05**；Bloom `(strength 0.26 / radius 0.62 / threshold 0.78)` → **`(0.30 / 0.68 / 0.74)`**；PaperGradeShader 扩为：饱和度 1.08 / 亮暖暗冷分级 / 暗角 0.58 / 纸纤维静态颗粒 0.022 / **高速边缘径向拉伸**（`uSpeed` 0..1，5 次径向采样，中心保持清晰）/ **受击红色边缘晕影**（`uDamage` 0..1）；新增 `setGradeState({ speed, damage })`，`App.render` 用 `speedRatioAt(cameraSpeed)` 与 `player.hurtFlash > 0` 做指数平滑后每帧下发（仅 playing 生效，重开清零 `damageFx`）。
- **光照与阴影 2.0**（`SceneBuilder.ts`）：太阳阴影贴图 1024² → **2048²**（±26m 正交范围内每纹素约 2.5cm）；新增冷色补光 `fill`（`DirectionalLight 0xaecbff, 0.42`，从左前上方照、不投影）压低阴影面死黑，形成冷暖对比。
- **场景 2.0**（纸雕白昼）：天空重写为 256² 四段竖向渐变（天蓝 → 软青 → 暖米白）+ 12 道放射光芒 + 太阳圆盘 + 5 朵带冷色投影的层叠剪纸云 + 3 只纸鸟（`createPaperSkyTexture`）；路侧 6 → **10 类**（新增樱花纸树 / 纸雕热气球 / 纸灯塔 / 彩旗架）；新增 **近景低矮层 `foreground`** 4 类（花丛 / 草丛 / 矮栅栏 / 蘑菇；`|offset| ∈ [6.2, 8.8]`、每 6m 一槽、32% 留空、缩放 0.78–1.2，随 2D 隐藏）；远景 3 → **5 层**（远山灰蓝 / 青灰山 / 树线剪影 / 中绿山 / 近绿山；offset 62 / 52 / 44 / 36 / 27m，视差 0.14 / 0.30 / 0.48 / 0.68 / 0.85）；速度带由横向条带改为 **V 形纸雕箭头**（`geometry.createChevronGeometry`，周期 6m、横跨赛道 86%、长 1.3m）；调色板更新（雾 `0xf2e7d2` 42–165、hemi 1.02、sun 2.55、band `0xd0b98f`、surface 拼贴贴图加纸纤维噪点与明暗差）。
- **角色与氛围特效 2.0**：`PlayerView` 新增棱镜光环（加色柔光 Sprite 呼吸脉动 + 3 枚绕身浮游八面体晶片，不随身体压缩，颜色随外观 palette）；新增 `src/render/AmbientPaper.ts`（InstancedMesh 48 片小纸瓣，围绕相机锚点 z −10..+38m / x ±14m / y 0.35–6.6m 缓慢飘落、摇曳、自转；重开 / 瞬移自动重铺）。
- **自测**：`pnpm typecheck` / `pnpm lint` 干净；`pnpm test` **27 文件 / 303 用例全绿**；`pnpm build` 成功；`node scripts/check-assets.ts` 1 个 GLB（prism）通过；Blender 无头重导 prism.glb；冒烟 `p7`（16 项）/ `basic` / `p4` / `p5` / `p6` / `p6b` / `p6c` 全过、无异常；截图见 `.screenshots/p7-v4/`、`.screenshots/v2-*`。未改任何玩法数值。
- **追加修复（用户实机反馈「开始界面这个外观选择UI，你忘记去掉了」）**：主菜单移除「外观选择」按钮，只保留 开始跑酷 / 操作说明 / 设置；随之删除 `src/ui/screens/Appearance.ts`、`appearance` 状态与流转、`onOpenAppearance / onSelectAppearance / onCloseAppearance` 动作、`TEXTS.appearance` 与 `TEXTS.menu.appearance`、`screens.css` 全部 `.appearance-*` 样式、`UIRoot` 的 show / update / hideAppearance；`stateMachine.test.ts` 改为无 appearance 流程并断言该状态不再合法；冒烟 `p7` 删除外观页步骤、新增 `menuNoAppearanceEntry`（主菜单文案 / 导航按钮不含「外观选择」），`stateCoverage` 改为 menu / settings / howto / playing / paused / results（16 项 checks 全过）。主菜单摘要仍展示「当前外观 棱镜 · Prism」。

**2026-12-18 第一批：主题收敛 + 画质升级（已提交并推送 `094a7a5`；部分细节已被同日第二批取代，见上）**：
- **主题只保留纸雕白昼**：删除霓虹折纸 / 水墨宣纸（`NeonOrigami.ts` / `InkWash.ts`）、`themeCycle.ts`（→ `themeVariant.ts`，只剩 `applyThemeVariant(definition)`）、`sky2d` 三主题表、`createCreaseTexture` / `createInkWashTexture` / `tintByHeight` / `createSteppedSilhouette`、`p5-theme` 冒烟场景与 `--startDistance` 参数；`CONFIG.theme.variant = { laserPeriod: 3.0, crumbleLength: 7.2 }`；`THEMES = [PAPER_DAYLIGHT]`；`ThemeManager` 简化为单主题静态调色板（无切换 / 无过渡）；`themeCycle.test.ts` → `themeVariant.test.ts`，`obstacleDimension.test.ts` 改为纸雕单主题。
- **渲染与后期**（`Renderer.ts`）：MSAA 2x HalfFloat 合成器 → `RenderPass → UnrealBloomPass(0.26 / 0.62 / 0.78) → 纸雕色调分级 + 暗角 ShaderPass（饱和度 1.06 / 暖冷分级 / 暗角 0.55）→ OutputPass`；`NeutralToneMapping`；dev-only `?fx=low|nobloom|nomsaa|high`。
- **实时阴影**：`PCFShadowMap` 1024² 太阳方向光（正交 ±26m，bias −0.0006 / normalBias 0.04），`App.render` 每帧跟随镜头锚点（光位锚点 +(16,30,−4)、目标锚点 +(0,0,14)）；路面 / 路侧 6 类 / 边柱 / 3D 障碍真实几何 / 角色 / 拾取物接入阴影；BlobShadow 改 64² 径向渐变软边贴图（opacity 0.06–0.30）。
- **场景与材质**（第一批数值；第二批已扩为天空 256² / 路侧 10 类 / 前景 4 类 / 远景 5 层 / 箭头速度带，见上）：天空渐变贴图（天蓝 → 暖米白 + 暖阳光晕 + 4 朵剪纸云）；拼贴路面贴图加纸纤维噪点 / 纸片明暗差 / 加宽接缝；路侧从 3 类升级为 6 类多色纸雕元素（拱门 / 剪纸树 / 纸箱堆 / 纸房子 / 纸风车 / 纸旗杆，顶点色 + 共享 StandardMaterial）；远景 3 层纸山（60 / 46 / 34m，视差 0.18 / 0.42 / 0.68）；拾取物改车削圆边硬币 + 带倒角立体五角星（自发光 + 脉动 + 阴影）；角色 GLB 重建更细（prism 126 / anchor 225 / wisp 80 三角面，高 1.85 / 1.77 / 1.81m；第二批已删除 anchor / wisp）。
- **动态特效**：`PlayerView` 程序化动画（跑动起伏 / 跳跃拉伸 / 落地压缩回弹 / 滑铲前倾 / 变道侧倾）；新增 `render/ParticleFx.ts`（InstancedMesh 池 128，金币 / 星星 / 落地 / 受击四种纸屑爆发）；速度线改暖白普通混合（3D opacity 0.08–0.30、2D 0.10–0.34）。
- **界面主题**：`base.css` / `hud.css` / `screens.css` 全面改纸雕白昼配色（米白纸面 / 墨色字 / 朱红 / 藏青），HUD 粒子改米白半透明纸片 + 墨字，并补全维度倒计时 / 速度行样式；主菜单 / 外观 / 说明 / 设置 / 暂停 / 结算改纸面卡片风。
- **自测**：`pnpm typecheck` / `pnpm lint` 干净；`pnpm test` **27 文件 / 304 用例全绿**；`pnpm build` 成功；`node scripts/check-assets.ts` 三个 GLB 通过；冒烟 `p7`（16 项）/ `p6b`（7 项）/ `p6c` / `p4`（17 项）/ `p6` / `p5` 全通过、无异常。未改任何玩法数值（`docs/BALANCE.md` §14）。

**2026-12-17 P7（已提交 `ce88433`，随 `094a7a5` 推送；用户已确认提交；下方为当时记录，单外观化后的现状见顶部第三批）**：
- **StateMachine**（`src/app/StateMachine.ts`，纯类）：~~`boot → menu → appearance → playing → paused → results`~~ **（2026-12-18 单外观后移除 `appearance` 状态，现为 `boot → menu → howto/settings → playing → paused → results`）** + 覆盖页 `settings` / `howto`（`overlayOrigin` 记来源，返回回到 menu / paused）；非法流转抛 `StateTransitionError`。`App` 的 `paused` / `resultsShown` 布尔收编；`App.onStateChange` 驱动界面显隐与主循环启停（`paused` 时 `loop.stop()`，距离 / 速度 / 计时冻结；非 playing 时 `fixedUpdate` 直接 return）。
- **界面**（全部中文，唯一文案来源 `src/ui/texts.ts`；`src/ui/styles/screens.css`）：加载页 → 主菜单（开始跑酷 / 操作说明 / 设置 + 历史最高分 / 最远距离 / 累计金币 / 当前外观；~~外观选择入口~~ **2026-12-18 已删**）→ ~~外观选择（三张卡：SVG 剪影 + 配色 + 出场动画，无数值条）~~ **2026-12-18 已删** → 操作说明 → 设置（主音量滑块 / 屏幕震动 / 减少动态效果）→ 完整暂停（继续 / 重新开始 / 设置 / 返回主菜单）→ 完整结算（本轮距离、总分、金币、星星、最高倍率 + 历史最高分、历史最远距离，破纪录显示「新纪录」；重试 / 主菜单）。`Enter` 主菜单开始、`R`/`Enter` 结算重试、`Esc` 暂停 / 继续 / 返回。
- **HUD 全字段**：顶部中央总分、左上距离、右上倍率 + 速度、左下金币 / 星星 + 车道指示、底部中央维度徽章 + `下次切换 X.Xs` 倒计时 + 速度、右下操作提示；非 playing 状态隐藏。
- **SaveStore**（`src/app/SaveStore.ts`）：localStorage 键 `dimension-parkour.save.v1`，字段 `version / bestScore / bestDistance / totalCoins / appearance / settings`；损坏 JSON → 重置并写回；无版本（v0）→ 迁移；未知版本 → 安全重置；字段非法逐项回退；存储抛错（隐私模式 / 配额满）→ 忽略不崩溃；`recordRun` 取 max / 累加金币。
- **外观**：`src/gameplay/appearances.json` → `appearanceCatalog.ts`（现只含 palette 4 色 / model；~~entrance / silhouette~~ 已随外观卡删除）；~~棱镜 Prism / 重锚 Anchor / 幽狐 Wisp~~ **2026-12-18 起只保留棱镜 Prism**（共用同一套控制器与碰撞体：`CONFIG.player` 胶囊，`appearanceParity.test.ts` 用 180 步真实控制器轨迹断言逐位一致）；`AssetLoader`（`GLTFLoader` + `SkeletonUtils.clone`）+ `ProceduralCharacter` 程序化兜底（先程序化占位，GLB 加载完替换）；`PlayerView` 改按外观装配（受击闪红 / 滑铲压缩 / 阴影色调保留）。
- **GLB**：`art-source/blender/build_characters.py`（Blender 5.3 无头执行）现只生成 `public/assets/models/prism.glb`（高 1.85m / 126 三角面；~~原另两个尺寸 1.62 / 1.74m 与 anchor / wisp 已删~~），脚底原点，**面朝 +Z**，无 animations / skins；`scripts/check-assets.ts` 零依赖解析校验 `EXPECTED = ['prism']`（朝向按材质名 `*_front_*` 在 +Z 侧、`*_back_*` 在 −Z 侧判定；规范见 `docs/ASSET_PIPELINE.md`）。
- **单测**：新增 `tests/unit/gameplay/save.test.ts`、`tests/unit/gameplay/appearanceParity.test.ts`、`tests/unit/app/stateMachine.test.ts`；当时全量 **27 文件 / 307 用例全绿**（现为 303：`themeCycle.test.ts` 由 `themeVariant.test.ts` 取代并删去三外观相关用例）。
- **冒烟**：新增 `--scenario p7`（当时：加载 → 主菜单 → 外观选择（切重锚）→ 设置（音量 42% / 关震动 / 开减少动态）→ 操作说明 → 开始 → Esc 暂停并等 0.5s 验证冻结 → 暂停内打开设置再返回 → Esc 继续 → dev-only 触发失败 → 结算 7 个字段 + 数据 → R 重试 → Esc → 返回主菜单 → 刷新恢复存档），16 项 checks 全 true、无异常；**2026-12-18 起 p7 已去掉外观选择步骤、新增 `menuNoAppearanceEntry`**；旧场景 `basic` / `p4` / `p6` / `p6b` / `p6c` 全通过（旧场景自动加 dev-only `?skipMenu=1` 直接开局）。
- **dev-only 新增**：`?skipMenu=1`（加载后直接进 playing，旧冒烟用）、`window.__app.uiState`（只读快照）、`window.__app.forceFailForSmoke()`（触发一次正常失败结算路径）；发布构建均剔除。
- **已知问题 / 待办**：① 主音量 / 屏幕震动 / 减少动态效果本阶段只保存与展示，实际生效在 P8（`AudioManager` / `Effects`）；② GLB 为程序化基础几何拼装的占位精度模型，后续可替换更高精度模型（同规范即可）；③ 无头环境模拟 `?god=1` 仍不判定障碍；结算冒烟用 dev-only 强制坠落。
**P1–P5（第一段与第二段）均已提交并推送；P6 分三段交付（用户 2026-12-13 确认）：第一段 10 类固定障碍 + 保留的 2 类轻障碍（已提交 `637e2d8`）→ 第二段 飞行物 + 金币 / 星星 + 计分 + HUD（已提交 `637e2d8`）→ 第三段 难度导演 + 主题变体 + 喘息段 + 删调试轨道 + 文档定稿（已提交，未推送；含 2026-12-16/17 追加调整，用户已审核通过）。**

**2026-12-13 P6 第一段（已提交 `637e2d8`，未推送）**：
- **12 类障碍**（10 类固定 + 用户确认保留的 `iron_frame` / `guardrail`）：每类一个文件 `src/gameplay/chunks/obstacles/`（字段校验 + 判定体 + 行为 + 路线属性），`ObstacleRegistry` 做 type → 实现映射；类型专属参数是 chunk JSON 字段，缺省值在 `CONFIG.obstacle`。
- **判定语义**：`low_bar` 致命；`pillar` / `phase_wall` / `moving_block` 是实体 + hazard，**撞上即失败**（「被甩出画面」，用户 2026-12-13 确认，与 P3 立柱一致）；`iron_frame` / `guardrail` / `spike` / `laser_gate` / `saw` 是轻障碍（Stumble，不阻挡）；`gap` / `crumble` 是地面；`jump_pad` 是触发（固定弹到 4m）。
- **动态障碍**：`laser_gate` 周期点亮、`saw` 摆动（±45°）、`moving_block` 车道间横移、`crumble` 踩上 0.6s 坠落 / 3s 恢复。`ChunkWorld` 每步 `update(dt, probe)` 推进并按当前模式收集盒（2D 投影、相位层过滤）；`PlayerController` 按 `obstacleId` 判「同一障碍只触发一次」，「上一步就已经在里面」改用上一步的盒快照（修复摆锤锯把「刚被扫到」误判成「早就在里面」而漏掉首次命中）。
- **校验**：规则层（参数范围、几何自洽、反应净距、弹跳板落地区）+ 无头求解 `ChunkSolver`（进入车道 × 进入状态（落地 / 跳到一半 / 滑到一半）× 3 个周期相位，深度优先 + 状态记忆；`replayPlan` 交给真实 `PlayerController` 回放作第二重验证）。清单 23 个 chunk（3d 15 / 2d 8）全部通过；求解约 1.5s，只在单测里跑、不在运行时做。
- **外观**：`src/render/ObstacleView.ts` 取代 `ObstacleVisual.ts`：3D 真实几何 + 2D 切片内侧面的扁平代理（所有障碍，白色描边）+ 动态同步；调色板扩到 12 个角色；相位墙只在自身维度显示。
- **摆锤锯摆幅 ±50° → ±45°**（附录 A5 定案）：±50° 时高点下沿 1.793m 只比站立高度低 7mm，等于站立也能过；±45° 时 1.587m。
- **验证**：`pnpm exec tsc --noEmit` 无报错；`pnpm lint` 无输出；`pnpm test` **18 文件 / 214 用例全绿**；`pnpm build` 成功。冒烟 `node scripts/smoke-browser.ts` 的 `p6` / `p5` / `p4` / `p3` / `p3-pillar` / `basic` 全部 checks 为 true、控制台异常 0；`smoke-throttle --rate 6` maxSteps 6。
- **2026-12-14 修复（用户实机反馈：2D 下有障碍看不见却会减速）**：根因是新类型的 2D 代理没有沿用「白色高对比描边」——摆锤锯是深灰摆臂 + 深灰锯片、地刺是很小的青色锥体，压在深蓝远景上等于隐身（碰撞与显示仍一致，所以照样 Stumble）。现在所有 2D 代理一律白色描边：摆锤锯 = 支点吊架 + 描边摆臂 + 轻障碍色锯片（白环 + 红色轴心），地刺 = 三根带描边的三角，激光门发射架加粗，弹跳板加高，断崖 / 崩塌平台断面加描边；支点吊架代理此前的位置 bug（画在地面而不是支点高度）一并修正。`obstacleDimension.test.ts` 新增「每个 2D 代理都有白色描边」。
- **2026-12-14 修复（用户实机反馈：3D 下也有障碍不显形）**：同样是摆锤锯——锯片是法线沿 x 的圆盘，3D 追尾相机在正后方，正好把它看成一条细线（厚 0.16m、摆臂 0.06m）。
  现在锯片厚 **0.5m**（碰撞与外观一致），3D 外观 = 黄面 + 红边 + 红轴心的鼓形锯片 + 0.16m 摆臂 + 支点吊架，地面铺红色警示带（长度 = 摆动占位、宽度 = 锯片厚 + 玩家直径）；2D 侧视不变。
  其余类型在 3D 下逐一截图核对过（相位墙 / 移动块 / 激光门 / 地刺 / 弹跳板 / 断崖）均正常。
- **2026-12-14 调整（用户反馈：3D 里左右移动的柱子还没闯过去就转 2D）**：那根柱子是切点之后 2D 段里的移动块——2D 段在切点前约 190m 就生成好，
  3D 视图里按 3D 车道画（会横移），切到 2D 后却全部投影到中道、横移消失。按用户选择：**切点之后 2D 段的障碍在 3D 视图里一律居中显示**
  （不按车道、移动块不横移），作为「切过去之后的样子」的预告，切到 2D 后与碰撞完全一致；由 `obstacleDimension.test.ts` 锁定。
  切点前 6.6m 进场段与 1.5s 预警保持不变。
- **已知问题 / 待办**：① 换维落地窗会剔除切点后 29.7m 内的障碍，所以每次 3D→2D 后的第一个 2D chunk 只剩末尾约 10m 的障碍；本轮固定种子轨道里 `saw` / `crumble` / `phase_wall` / `jump_pad` 的 2D 样本多落在落地窗内或第一块，实机 2D 主要看到 `mix` / `moving`，第三段难度导演按类型分档后会改变这一点。② 用户的 dev 服务器（5173）在改动期间没有热更新（文件监视漏了改动，浏览器里跑的是旧模块，报「未知障碍类型」），验证用的是另起的 5174；**需要重启 5173 的 dev 服务器**。

**2026-12-14 P6 第二段（已提交 `637e2d8`，未推送）**：
- **3 类飞行物**（`missile_low / missile_high / meteor`，`src/gameplay/projectiles/`）：`ProjectileSpawner` 对象池（4 槽位）、前方 35–50m 生成、弹速 20–24.7 m/s（按 **1.4s** 预警自适应，附录 A4；2026-12-16 由 1.2s 提高）、间隔 5–9s、起跑 60m 内不生成。3D 下导弹是**与弹体同高、沿所在车道固定射向会合点**的红色激光射线（不追角色左右，末端红点；三车道都能出现）、陨石是红色落点圈；2D 下收拢到中道并换成切片内侧面的代理（白色描边）+ 独立红线射到角色身上。数值推导见 `docs/BALANCE.md` §10。
- **只在安全 chunk 内生成**：会合点前 4.3–5.3m、后 4.7m 内同车道不能有固定障碍（2D 下一律算所有车道，弹跳板算到落地点），不落在换维切点到落地安全窗之间，维度过渡中 / 受击恢复中不生成。
- **碰撞**：飞行物作为 `ChunkWorld` 的附加碰撞源（`attach`），只推 `hazard` 盒，2D 投影与「同一障碍只触发一次」与固定障碍一致；命中 Stumble，**恢复期再被命中判「连续受击」失败**（用户 2026-12-14 确认）。**2026-12-19 第十八批改为：飞行物走致命层 `projectileHazards`（`pushProjectileLethal`），任何接触直接 `die('hitProjectile')` → 结算「被导弹击中」，不再触发 Stumble / 连续受击；滑铲 / 跳跃躲法不变。**
- **拾取物**（程序化生成，用户 2026-12-14 选择，不写进 chunk JSON）：`PickupManager` 按每个 chunk 的障碍推导跳越弧线 / 弹跳板弧线（最高点放星星）/ 滑铲引导线 / 变道引导线，再在最长空地放一条直线；2D chunk 一律在中道；剔除落在障碍碰撞盒内、彼此过近或超出 chunk 的。**3D 下不会出现三车道同时有金币**（用户 2026-12-14 要求）：同一位置（前后 2m 内）最多 2 条车道有拾取物，整组取舍，优先级「全宽障碍的引导 > 占道障碍的引导 > 地面直线」。数值见 `docs/BALANCE.md` §11。
- **计分与 HUD**：`ScoreManager` 纯类——距离 1 分/m、金币 10、星星 50，均 × 倍率；每 5 星 +0.5、封顶 5.0×；总分只增不减。HUD 加顶部中央总分、右上倍率、左下金币 / 星星计数。
- **验证**：`pnpm exec tsc --noEmit` 无报错；`pnpm lint` 无输出；`pnpm test` **22 文件 / 262 用例全绿**（新增 `score` 8、`projectiles` 21、`pickups` 12、`projectileView` 6）；`pnpm build` 成功。冒烟 `node scripts/smoke-browser.ts --scenario p6b`：得分 / 金币 / HUD 文本 / 飞行物 3D·2D 定格截图的 checks 全为 true，控制台异常 0。
- **已知问题 / 待办**：① 2D 段很少出飞行物——2D chunk 的障碍投影到中道后间距约 7–9m，容不下会合区，飞行物主要出现在 3D 段和无障碍段；② 冒烟里星星数为 0 是因为 `?god=1` 直行不跳，星星在弧线最高点；③ P6 第一段与第二段已提交（`637e2d8`），尚未推送。

**2026-12-14 P6 第三段（已提交 `94a6bd4`，未推送；含 2026-12-16/17 调整，用户已审核通过）**：
- **第一版被推翻**：最初只做「运行时抽稀 + 类型优先级」（用户 2026-12-14 选定），实测密度 5.0 / 7.0 / 8.0 / 7.4 组/100m 远低于上限 6 / 9 / 12 / 13——抽稀只会删、不会加，500m 之后难度曲线是平的，而且会留下半截 chunk。用户要求重做。
- **重做后的设计（用户 2026-12-14 选定）**：**内容阶梯 + 滑窗兜底**。chunk JSON 里每个障碍标 `stage`（最早出现的阶段，缺省 0），阶段 s 只放出 `stage ≤ s` 的障碍；完整 chunk 是最难的变体，只校验 / 求解一次，子集自动合法。`DifficultyDirector.thin` 另做严格滑窗兜底：超上限时先剔除本阶段新增的障碍，核心阶梯不动。
- **阶梯**（平均每 chunk）：3D 3.00 / 4.87 / 6.87 / 7.87，2D 3.00 / 3.88 / 4.50 / 4.63（用户选「3D 后段每 chunk 7–8 个」）。阶段 0 只简单类型（立柱 / 护栏杆 / 地刺 / 细铁架 / 低梁 / 断崖），阶段 1 放开激光门 / 移动块 / 相位墙 / 弹跳板 / 崩塌平台，阶段 2 放开摆锤锯并出现第一组合（留一格的两道墙），阶段 3 密度几乎不加、换成更多组合。速度全程不变。
- **实测曲线**（固定种子 20261213，0–3500m）：4.2 / 6.7 / 7.7 / 8.7 组/100m（上限 6 / 9 / 12 / 13）；其他种子 4.0–4.6 / 5.7–6.7 / 7.7–8.0 / 8.1–9.2，逐阶段上升、都不超上限。实际密度仍低于上限是结构性的（约一半赛道按构造无障碍：换维净空 + 喘息段），详见 `docs/BALANCE.md` §12.3。
- **喘息段**：35m 无障碍直线，排在 500m 整数倍之后最近的 chunk 边界（500、1000、1500m…），起点段算第 0 段（用户 2026-12-14 选定）。
- **主题变体**（用户 2026-12-14 选定「外观 + 参数都做」；**2026-12-17 主题收敛后只保留纸雕白昼一套**）：~~`themeCycle.ts` 由 `render/themes/` 移到 `src/gameplay/`~~（现为 `themeVariant.ts`），新增 `applyThemeVariant`——周期激光 ~~2.4s（霓虹）/~~ **3.0s（纸雕）** ~~/ 2.0s（水墨）~~，崩塌平台 ~~7.5m /~~ **7.2m** ~~/ 7.8m~~（等比缩放并钳制在 7.2–7.8m），在创建运行时实例前应用；障碍调色板 ~~扩成 3 主题 × 2 维度共 6 套~~ **现只剩纸雕白昼 3D / 2D 两套**（语义色不变，2D 代理仍深色填充 + 白色描边），3D 自发光系数 0.3。
- **删除调试轨道**：`src/app/debugTrack.ts`、`src/render/DebugTrackView.ts`、`?track=debug`、`ChunkSpawner` 空轨模式全部删除；冒烟场景 p3 / p3-pillar / p4-2d 删除，p4 按用户选择保留并改跑正式轨道（`?god=1&startDistance=240`）；新增 `--scenario p6c`（`?god=1&startDistance=440`：难度阶段在 500m 切换 / 喘息段 chunk）。
- **验证**：`pnpm exec tsc --noEmit` 无报错；`pnpm lint` 无输出；`pnpm test` **23 文件 / 278 用例全绿**；`pnpm build` 成功。冒烟 `p6c` / `p4`（17 项）/ `p6` / `p6b` / `p5` / `basic` 全部通过，控制台异常 0；纸雕 / 水墨主题与阶段 2 的障碍外观截图已核对（`.screenshots/p6-paper/`、`.screenshots/p6-ink/`、`.screenshots/p6-stage2/`）。
- **已知问题 / 待办**：① 换维落地窗剔除后，3D→2D 切点后的第一个 2D chunk 只剩末尾一两个障碍；② `basic` 冒烟要等页面加载完（默认 `--wait 3000`），`--wait 500` 下读不到画布；③ 用户的 dev 服务器（5173）需要重启才能看到本轮改动；④ 阶梯里「两道墙」类组合在真实控制器回放里暴露过两次「求解器能过、真实控制器会撞」的紧局面（3d-straight-slide、3d-drift-right），已改内容避开；以后加组合先跑 `chunkSolver.test.ts` 的回放。

**2026-12-16/17 追加调整（已提交 `94a6bd4`，未推送；用户已审核通过）**：
- **ChunkView 槽位复用修复**（用户反馈「导弹袭来会导致一些障碍物消失」）：根因是 `ChunkView.sync()` 每次 `revision` 变化先全槽位 `visible=false` 再恢复、且槽位只有 16 个（`chunk.index % SLOT_COUNT` 冲突）。现在槽位数由配置推导（`ceil((lookAheadDistance + recycleBehindDistance) / minLength) + 2` = 14）、`sync` 改差异更新（只隐藏空出的旧槽位、占用槽位不动）；新增 `tests/unit/render/chunkView.test.ts` 3 个用例。
- **3D→2D 登场缩短**：`entranceDurationTo2d` 1.30 → **0.95s**、`entranceSlowFactor` 0.3 → **0.2**、`entranceSlowRampIn/Out` 0.22/0.28 → **0.16/0.20s**；保护时长 2.30 → **1.95s**，3D→2D 落地窗 29.7 → **21.45m**（2D→3D 仍 1.25s / 18.2m）。
- **导弹预警加强 + 修正**：`warnLeadTime` 1.2 → **1.4s**、`spawnMaxDistance` 45 → **50m**（弹速区间 20–26.5 → 20–24.7 m/s）；预警闪烁 6→18Hz 随进度、透明度 0.55–1.0；3D 预警是**与弹体同高、沿导弹所在车道固定水平射向会合点的红色激光射线**（带面 + 红色中心线 + 金色亮芯，**不追踪角色左右**，末端红点）——不再追着角色变道拐；2D 是切片内侧面同高条带 + **独立红线 + 亮芯 + 红点，一直射到角色身上（`playerZ`）**（之前双层旋转导致亮芯不可见、且只画到画面外的会合点）；导弹三车道都能出（玩家车道权重 2，其余各 1；首选车道被挡时随机回退）。`ProjectileViewContext` 新增 `playerZ`。
- **质量门**：`tsc --noEmit` / `lint` / `test` **24 文件 281 用例** / `build` 全部通过。

**2026-12-13 换维安全 + 速度感一轮（已提交并推送 `6f63431`，已审查通过）**：
- **换维安全由「选点」改为「构造保证」**：`switchSafety.ts` 改为纯函数模块（`switchProtectionDuration` / `computeSwitchSafetyWindowLength` / `computeSwitchApproachLength` / `hasObstacleInRange` / `cullObstaclesInWindow` / `StagedChunk`；`isSwitchLandingSafe` / `switchLandingClearance` 已删除，`SwitchObstacle` 不再有 `lane`）。落地窗仍 = `run.speed × (保护时长 + switchReactionLead 0.4s)`：11 m/s 下 3D→2D ≈ **29.7m**、2D→3D ≈ **18.2m**。`ChunkSpawner.resolveCandidate` 三步：① 边界斜率 ≠ 0 → 补衔接 chunk（`deferred`）；② 切点前 `run.speed × switchApproachLead(0.6s)` = **6.6m** 内有障碍 → 追加等长无障碍直线进场段 `switch-approach`（`curve: null`，运行时构造、不经 `ChunkValidator`，最多推迟一次）；③ 剔除暂存内容里与落地窗 `[切点, 切点 + 窗长]` 相交的障碍（不区分车道；含 gap / low_bar / pillar / iron_frame / guardrail；`half = depth/2 + CONFIG.player.radius`，`(start, end)` 贴边不算）后提交。`SwitchAdjustment` 简化为 `'normal' | 'deferred'`，`dimension.maxSafetyScanDistance` 与扫描状态已删除，**不再有兜底硬切**；HUD 换维预警三态 → **两态**（普通 / 已自动避让），删除「前方复杂」文案与 `is-complex` 样式；同一种子 `reset(startDistance)` 后 chunk 序列与切点完全可复现（无 `Math.random()`）。取舍：换维前后无障碍区 3D→2D 约 6.6 + 29.7 ≈ 36m、2D→3D 约 6.6 + 18.2 ≈ 25m，而间隔仍为 60–90m；同日「障碍密度提高」一轮已加密 chunk 内容并压缩了这三项余量（见下方本轮记录）。
- **2D 视野放宽**：`camera.side.orthoSize` 5.3 → **6.2**（竖向 12.4m，角色屏高约 17% → **14.5%**）、`camera.side.lookAhead` 3.6 → **4.2**（稳定 2D 角色仍在横向约 **31%**，实测 30.95%）、`height` 仍 3.0（地面在底部约 **26%**）；16:9 下稳定 2D 前方可视 13.0m → **15.2m**；3D→2D 登场起点仍由 `entranceScreenX2d = 0.06` 反推（16:9 约 9.7m），登场 6% → 31%；2D→3D 切点 `--` → 50% 不变。
- **速度与速度感**：`run.speed` 10 → **11 m/s**（全程恒定），删除 `run.speedFeelMin` / `run.speedFeelMax`，`speedRatioAt` 参考区间改为 `[CONFIG.stumble.minSpeed, CONFIG.run.speed]`；3D 追尾 FOV 52° → **58°**；`SpeedLines` 44 → **64** 条、长度 1.8–4.2m → **2.4–6.0m**、最大不透明度 0.45 → **0.6**；**新增** `src/render/SideSpeedLines.ts`（2D 侧视速度线，24 条、高度带 y ∈ [6, 8.6]、不挂裁剪平面、不参与判定）；`ChunkView` 车道虚线周期 4 → **3m**、速度带周期 6 → **4m**。玩法规则（跳跃 / 滑铲 / 碰撞 / Stumble / 计分 / 过渡保护语义）不变，障碍间距常量未随提速调整。
- **验证**：`pnpm exec tsc --noEmit` 无报错；`pnpm lint` 无输出；`pnpm test` **16 文件 / 154 用例全绿**；`pnpm build` 成功。冒烟 `node scripts/smoke-browser.ts` 的 `p5` / `p4` / `basic` / `p3` / `p3-pillar` 全部 checks 为 true、控制台 `exceptions: []`（restart 0）；`node scripts/smoke-throttle.ts --rate 6` maxSteps 6、无异常。2D 截图取证：`.screenshots/p5-clear/`（z 126–182 连续 9 张：角色约 31%、地面约 26%、上部有侧视速度线且不遮挡角色 / 障碍、落地窗内无障碍）与 `.screenshots/p5-switch/`。
**2026-12-13 障碍密度提高（已提交并推送 `6f63431`，已审查通过）**：
- **chunk 内容加密**：14 个 chunk 每 chunk 障碍 1–3 个 → **3D 5 个 / 2D 4–5 个**，chunk 长度 24–40m → **36–40m**，全部通过 `ChunkValidator`。3D 用**车道错位**做到 chunk 内相邻障碍间距约 7m（每条车道仍满足 `clearanceAfterJump` 8m / `clearanceAfterSlide` 6.5m）；2D 所有障碍投影到中道、无法错位，按净距规则排到 4–5 个（间距约 8–9m）。折算密度：3D 7.0 → **12.9** 组/100m、2D 6.3 → **10.5** 组/100m。
- **净空压缩**：`chunk.entryClearance` 5 → **3m**、`chunk.exitClearance` 2 → **1.5m**；`dimension.switchApproachLead` 1.0 → **0.6s**（进场段 11m → 6.6m）、`dimension.switchReactionLead` 0.6 → **0.4s**（落地窗 31.9 / 20.4m → **29.7 / 18.2m**）；换维间隔 `minInterval` / `maxInterval` 60–90m **未改**。
- **未改**：`clearanceAfterJump` 8m / `clearanceAfterSlide` 6.5m（11 m/s 下腾空约 8.4m、滑铲约 6.6m，再压会连不上动作）；换维构造保证机制与确定性不变。
- **验证**：`tsc --noEmit` 无报错；`lint` 无输出；`test` 16 文件 / 154 用例全绿；`build` 成功；冒烟 `p5` / `p4` / `basic` / `p3` / `p3-pillar` 全部 checks 为 true、`exceptions: []`；`smoke-throttle --rate 6` 无异常；2D 连续截图 `.screenshots/density-2d/`。
- **P6 第三段已定档**：原 `difficulty.densityStages`（1–2 → 2–3 → 3–5 → 封顶 5 组/100m）已删除，改为用户 2026-12-13 批准的密度上限（0–500m ≤6、500–1500m ≤9、1500–2500m ≤12、2500m 后封顶 13 组/100m），见 `docs/BALANCE.md` §12。

**2026-12-13 用户反馈的 3 项修复（已提交并推送 `6f63431`，已审查通过）**：
- **2D 画面偏暗**：`ThemePalette` 新增必填 `sky2d`（~~霓虹 `0x3350b0` /~~ 纸雕 `0xf3ead8` ~~/ 水墨 `0xe6e1d6`~~），`ThemeManager` 按 2D 程度把背景从 3D 背景色 lerp 到 `sky2d`，远景层纵向缩放 `BACKDROP_SCALE_2D = 0.3`；~~`themeCycle.test.ts`~~（现为 `themeVariant.test.ts`）锁定「2D 天空色不比 3D 背景暗」。（2026-12-17 单主题后背景恒为天空贴图，`sky2d` 仅保留给该亮度约束测试）。
- **路侧贴脸**：`ChunkView` 路侧偏移从 5.2–12m 改为 **10–13m**（缩放 0.8–1.25），3D 下不再贴着镜头。
- **2D 下没显示的障碍却撞上**：根因是 `CameraRig` 裁剪平面**保留侧写反**（three.js localClipping 保留 `normal·p + constant >= 0` 一侧、两平面取交集），2D 下保留了切片外、裁掉了切片内 → `low_bar` 代理、侧车道 `pillar` 代理、中道 `pillar` 真实盒都被裁掉，而近侧边柱反而可见。已把法线改为 `clipKeepMaxX = Plane((-1,0,0), centerX + limit)` / `clipKeepMinX = Plane((1,0,0), limit - centerX)`（只保留 `x ∈ [centerX − limit, centerX + limit]`），`cameraRig.test.ts` 断言同步并补保留侧语义用例。连带修复：轻障碍代理填充材质 `slowFill` 去掉 `depthWrite: false`（远景层 `transparent` 最后绘制会覆盖不写深度的面片，之前只剩白色描边）。修正后边柱在 2D 被裁掉（符合「只保留中央切片」的设计），2D 速度参照改为地面线上的车道虚线。
**历史沿革（旧方案已并入现行设计，过期细节已清理）**：
- **P3 失败规则（2026-12-06～12-07 多次迭代）**：障碍由「实体阻挡」改为**撞上即失败**——横梁结算「撞上障碍」、立柱结算「被甩出画面」，两者共用 `advanceDeathCamera`（按 Stumble 减速曲线 35% / 下限 3 m/s / 保持 0.4s / 恢复 2.0s）推进镜头；跳跃中撞低梁同样失败；无无敌窗口，速度未恢复时再撞另一轻障碍判「连续受击」。被立柱贴住时的逐帧重复触发由 `PlayerController.checkHazards` 的 `lastHazard` + `expandAabb(..., 0.02)` 修复。
- **P4 换维方案（2026-12-09～12-10 迭代，已定型）**：机位取**方案 A**（追尾 3D ↔ 正交侧视 2D，相差约 90°），角色每 60–90m 自动交替（吸附 20m 边界）。过渡由单段 blend 演进为**两段式 `rotate`（转镜）→ `entrance`（目标模式内登场，切点 = 转镜结束帧）**；转镜沿绕角色圆弧、投影同步由透视压到正交并做归一化缩放（角色屏幕 x 连续左移、脚底 / 屏高不上下跳），登场以当前速度 30% 缓拍、角色从画面左边缘约 6% 落到左侧约 32%（2026-12-13 起为 **31%**；2D→3D 切点相机在角色身后 2.5m、角色从画面下缘进入居中）。
- **2026-12-12 柔和化**：因用户反馈 3D→2D 转镜 / 登场偏快，时长拉长为 **0.85/1.30s**（保护 2.30s）；同期恒定速度 10 m/s、切换间隔 60–90m、新增安全预警切换（自动探测，落地安全窗内不切）。**其中「10 m/s」与「安全预警切换（扫描选点）」已于 2026-12-13 废弃**，现为 11 m/s 与构造保证。
- **P5 第一段（2026-12-13）**：换维排期与安全扫描并入 `ChunkSpawner`（`DimensionDirector` 删除），切点吸附真实 chunk 边界且必须落在出口斜率为 0 的直线边界；场景由 `ChunkView` + `ObstacleVisual` 驱动（`TrackView` / `CorridorView` 删除），相机 / 裁剪 / 风线 / 渲染统一走 `centerlineX(z)`；调度视距改为约 190m（5–9 个 chunk）。**其中「安全扫描」已于同日改为构造保证**（见上文本轮变更）。

### 环境事实（2026-12-06 已核实）

| 项              | 值                                                                                                                                                                    |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node            | `v26.14.0`（`D:\Develop\Tools\Node.js\node.exe`）                                                                                                                     |
| pnpm            | `11.20.0`                                                                                                                                                             |
| 浏览器          | Chrome `C:\Program Files\Google\Chrome\Application\chrome.exe`、Edge                                                                                                  |
| Blender         | `5.3.0`，绿色目录 `D:\Tools\Blender\blender-5.3.0-windows-x64\blender.exe`                                                                                            |
| uv / uvx        | **0.13.13**，`D:\Develop\Tools\uv\`（已写入用户 PATH；旧 0.12.9 副本已于 2026-12-06 清理；Trae 自带 uvx 见 §1.2）                                                     |
| MCP for Blender | Add-on 已写入 `%APPDATA%\Blender Foundation\Blender\5.3\scripts\addons\blender_mcp.py`；**必须由用户在 Blender 里点 Start MCP Server（端口 9876）后，MCP 工具才可用** |

### 新对话必须知道的约定

1. **门禁与流程**：见 §0。每阶段结束必须**停下等用户审查**；git commit 必须先征得用户明确同意。
2. **依赖版本**：见附录 C。两个硬约束——**TypeScript 固定 `~6.0.3`**（TS 7 不再暴露编译器 JS API，typescript-eslint 8.74 要求 `<6.1.0`）；**vitest 用 5.1.2**（engines 排除 Node 25，本机已升到 Node 26）。
3. **已确认的设计决策**（附录 A 中标「已确认」）：A3 相位墙下带/上带、A4 飞行物预警先行 + 弹速自适应、A5 saw 改为**沿前进方向 Z-Y 平面摆动** + 锯片半径 0.35 + `moving_block_high` 作为 variant（**摆幅 2026-12-13 定为 ±45°**）、A8 外观全部默认解锁、A9 Vite 静态站点交付（部署到用户自己的云服务器，不做单 HTML）、A10 `game-asset-forge` 是其他工作区的 skill，本项目不使用、A11 依赖版本。P6 第一段新增确认：**实体类障碍（相位墙 / 移动块）撞上即失败**；`iron_frame` / `guardrail` 保留为正式轻障碍；P6 分三段交付；主题变体 = 外观 + 少量参数（激光周期 / 崩塌平台长度）；难度密度按已批准密度重新定档（0–500m ≤6、500–1500m ≤9、1500–2500m ≤12、2500m 后封顶 13 组/100m，第三段实现）。P6 第三段新增确认（2026-12-14）：第一版「运行时抽稀 + 类型优先级」实测后段密度远低于上限、难度曲线是平的，被用户要求重做；重做方案 = **内容阶梯（chunk JSON 每个障碍标 `stage`）+ 滑窗兜底**，**3D 后段每 chunk 7–8 个**，**喘息段排在 500m 整数倍之后（起点段算第 0 段）**；主题变体 = **外观 + 参数都做**（激光周期 2.4 / 3.0 / 2.0s，崩塌平台 7.5 / 7.2 / 7.8m）；删调试轨道后**保留 p4 冒烟场景并改跑正式轨道**。
4. **未决项**：A13（2D 正交视野，P4 取值、2026-12-13 放宽后已审查通过）；其余 A1/A2/A6/A7/A12/A14–A18 仍为默认值。
5. **浏览器验证方式**：`browser_use` 子代理在本机**不可用**（桥接端口 ConnectionRefused）。改用工程内零依赖脚本（无头 Chrome + DevTools 协议）：
   ```bash
   pnpm dev                                   # 另开一个终端
   node scripts/smoke-browser.ts              # 页面状态 + 控制台 + 截图（默认 --wait 3000）
   node scripts/smoke-browser.ts --scenario p4 --wait 500 --out .screenshots/p4
   node scripts/smoke-browser.ts --scenario p5 --wait 500 --out .screenshots/p5
   node scripts/smoke-browser.ts --scenario p6 --wait 500 --out .screenshots/p6   # P6 第一段：每进入一个新 chunk 截图
   node scripts/smoke-browser.ts --scenario p6b --wait 500 --out .screenshots/p6b # P6 第二段：计分 / 金币 / HUD 文本 + 飞行物定格截图
   node scripts/smoke-browser.ts --scenario p6c --wait 500 --out .screenshots/p6c # P6 第三段：难度阶段在 500m 切换 / 喘息段 chunk
   node scripts/smoke-throttle.ts --rate 6    # CPU 降速 6×，验证单帧逻辑步 ≤ 6
   ```
   注意：无头环境是软件渲染（SwiftShader），**FPS 不具参考性**，真实性能到 P8 实机测。
   **dev 服务器要确认是新的**：Vite 8 的文件监视在批量改动时可能漏事件，浏览器里会跑旧模块（表现为 `chunk 校验失败…未知障碍类型`）；
   已有 dev 进程时 `pnpm dev` 会被命令锁拦下，可另起 `pnpm exec vite --port 5174 --strictPort --bypass-lock` 并用 `--url http://127.0.0.1:5174/` 跑冒烟。
   除 `basic` 外所有场景都自动加 dev-only `?god=1`（不判定障碍）。`p5` 校验 chunk 标识随前进变化、碰撞体存在、弯道让 3D 相机 yaw 摆动、能触发 3D→2D 切换、无控制台异常（软件渲染下游戏时间约为实时的 0.4–0.7 倍，首个弯道 chunk 在 600m 之后，时限 200s）。
   `p6b`：角色直行收集拾取物，校验得分 / 金币 / HUD 文本；飞行物在场时按 Esc 定格再截图（软件渲染下截图约 1s，而飞行物 1.2s 就到），截图时临时藏起暂停遮罩。
   `p6c` 自动加 `?startDistance=440`：校验难度阶段 `阶段 0 | 上限 6 组` → `阶段 1 | 上限 9 组`、出现 `chunk breather`、无控制台异常（P8 起调试文本由 `devSnapshot()` 拼装，已恢复可用）。
   `p5-theme` 已于 2026-12-17 随主题收敛删除（只剩纸雕白昼，无主题切换；`--startDistance` 参数一并移除）。
   `p4` 自动加 `?startDistance=240`（仅 dev），在正式 chunk 轨道上等真实的下一次切换（90–130m 排期）：预警 → `换维 转镜 → 登场 → 无`（3D→2D 转镜 0.85s + 登场 0.95s）→ 2D 锁中道 / A/D 无效 → 切回 3D（无转镜 + 登场 1.10s）/ A/D 恢复；登场屏位由 `devSnapshot().dimension.screenX` 校验（3D→2D 6% → 31%，2D→3D 切点 `--` → 50%）。注意：软件渲染下 canvas 与 DOM HUD 可能不是同一帧，截图里 HUD 徽章可能领先 canvas；正常 GPU 下两者同一帧更新。
   `p8`（P8 浏览器实跑 ≥3000m）：`node scripts/smoke-browser.ts --url http://127.0.0.1:5176/ --scenario p8 --wait 1500 --out .screenshots/p8-3000m` —— 脚本自动加 dev-only `?autopilot=1&skipMenu=1&fx=low&turbo=24`（不开启 god，不跳过障碍判定，每帧连跑 24 个真实固定步快进）；校验到达 3000m、到达时存活、自动驾驶 0 规划失败、3D / 2D 都出现、换维 ≥15 次、HUD 可见、渲染统计在预算内（calls < 190 且 triangles < 115000）、无外链资源、无异常（10 项 checks）。
   P8 另新增命令行无头模拟 `node scripts/sim-run.ts --seed 20261228 --distance 3000`（零渲染、真实玩法系统 + Autopilot，输出 JSON 与堆内存增量）。
   `p7`（P7 完整界面流程，**不加 `?god=1`、不跳过主菜单**）：`node scripts/smoke-browser.ts --scenario p7 --wait 1500 --out .screenshots/p7` —— 校验加载 → 主菜单（`menuNoAppearanceEntry`：不含外观选择入口）→ 设置（音量 42% / 关震动 / 开减少动态）→ 操作说明 → 开始 → Esc 暂停并等 0.5s 验证距离冻结 → 暂停内设置返回 → 继续 → dev-only 触发失败 → 结算 7 个字段 → R 重试 → 暂停 → 返回主菜单 → 刷新后存档恢复（16 项 checks；2026-12-18 单外观后已删除外观选择页步骤）。旧场景（p4/p5/p6/p6b/p6c）由脚本自动加 dev-only `?skipMenu=1` 直接从开局起跑。
6. **Blender MCP**：Add-on 2.2.4（固定，不要升级 2.5.0）；P7 角色 GLB 已由 `art-source/blender/build_characters.py` 无头执行 Blender 5.3 生成（不依赖 MCP 常驻）；`scripts/check-assets.ts` 零依赖校验 `public/assets/models/*.glb`；规范见 `docs/ASSET_PIPELINE.md`。
7. **坐标与车道**：`laneCenters` 按屏幕左→右为 `[+2.5, 0, -2.5]`，A = 屏幕左（x 增大）、D = 屏幕右（x 减小）。P2 浏览器实测发现原顺序会让 A 视觉上向右，已修正并由 `tests/unit/gameplay/laneSystem.test.ts` 锁定。P4 的 3D 追尾相机沿 +Z 看、屏幕右 = -X，因此该映射在 3D 继续成立；2D 正侧视下 A/D 锁定中道，不使用该映射。
8. **P3 操作与失败镜头实现**：`RunManager` 维护速度钟（速度曲线）；`PlayerController` 推进玩家 z。**撞上横梁（`lethalHazards`）或立柱（同时是 world 实体 + hazard）立即失败**：横梁结算「撞上障碍」，立柱结算「被甩出画面」；失败后 `advanceDeathCamera` 让 `cameraLead` 按 Stumble 的减速曲线继续前移（35% / 下限 3 m/s / 保持 0.4s / 恢复 2.0s），走满 `death.maxLead = 7.5m` 后再停留 `resultsDelay` 才显示结算。跳跃：`y += v·dt − ½g·dt²`、土狼 0.12s、缓冲 0.15s；滑铲：一次性 0.6s、到时间自动站起、松开再按才会触发下一次、按住不延长；轻障碍受击由 `RunManager.applyStumble` 处理（同上曲线），**无无敌窗口**；同一个轻障碍只在进入时触发一次，速度未恢复时再次进入另一个轻障碍直接判「连续受击」失败。碰撞层与矩阵在 `src/core/collision/layers.ts`，扫掠检测在 `shapes.ts`。**P3 临时调试轨道（`debugTrack.ts` + `DebugTrackView.ts` + `?track=debug`）已在 P6 第三段删除**，正式内容一律走 chunk JSON。
9. **F1 调试面板（第三十批已整体移除）与 P8 dev 快照**：原 P3–P7 的 F1 调试面板（`src/app/DebugPanel.ts`、`.debug-panel` 文本字段、`collectDebugStats`）已删除，`Input` 对 F1 做 `preventDefault()` 拦截，游戏内按 F1 无任何反应且不弹浏览器帮助。P8 起保留 `window.__app.uiState` 只读快照与 `forceFailForSmoke()`，并新增只读 `window.__app.devSnapshot()`（仅 dev：frame / app / player / world / dimension / difficulty / quality（含 renderStats）/ effects / audio / autopilot）；`scripts/smoke-browser.ts` 与 `smoke-throttle.ts` 已改为轮询 `devSnapshot()` 拼装旧格式调试文本（不再读取 `.debug-panel` / 按 F1）。dev-only 入口新增 `?autopilot=1`（自动驾驶）与 `?turbo=N`（每帧连跑 N 个固定步，上限 48），发布构建均剔除。
10. **相机 / 速度感 / 暂停 / 键位实装顺序**：P4 起只有一台 **PerspectiveCamera**（projectionMatrix 在透视 ↔ 正交之间渐变）；3D 是角色后方 10m、高 4.2m 的追尾相机（FOV 58°，看前方 18m），2D 是 -X 方向、正交半高 6.2、角色约 31% 的侧视。换维分两段：`rotate` 转镜（3D→2D 0.85s / 2D→3D 无转镜，相机沿绕角色的圆弧转到目标姿态，投影同步过渡到终点；2D→3D 瞬时切机位，由切点闪光遮盖）+ `entrance` 登场（3D→2D 0.95s / 2D→3D 1.10s，投影已固定，只调整目标构图）。切片裁剪、3D 网格 / 2D 代理可见性与 HUD 徽章在切点原子切换（3D 关闭裁剪 ↔ 2m，裁剪中心跟随中心线），切点闪光前后 0.10s / 0.15s；风线在转镜内淡出。2D 切片用材质级 localClipping，只裁边柱与障碍（保留 `normal·p + constant >= 0` 一侧、两平面取交集）；路面顶面 / 地板侧壁 / 虚线 / 速度带 / 边轨不裁。相机不追角色横移、不做第三人称自由环绕。3D 近景风线 64 条随速度比例变化（2026-12-13 由 44 条加密；P2 最小版，P8 完整化），2D 侧视速度线 24 条（`SideSpeedLines`，随 2D 混合度淡入 / 淡出）。Esc 是最小暂停（停主循环、显示提示），P7 换成完整暂停菜单（继续 / 重新开始 / 设置 / 返回主菜单，由 StateMachine 接管）。W/S 跳跃 / 滑铲已在 P3 实装，R 在 P3 临时结算中可用（P7 换成完整结算重开）。

---

## 0. 门禁规则（每个阶段都必须满足）

1. **可运行**：阶段结束时 `pnpm install && pnpm dev` 能直接进入当前阶段应有的画面，控制台无 error。
2. **质量门**：`pnpm typecheck`、`pnpm lint`、`pnpm test` 全部通过（`pnpm test` 从 P1 起就必须有测试）。
3. **阶段报告**：我输出「改动清单 / 自测结果 / 已知问题 / 下一阶段计划」，然后**停止**，等待你审查。
4. **不越界**：只做本阶段「做」清单里的内容；「不做」清单里的东西一律不提前实现，避免范围爆炸。
5. **可回滚**：每阶段结束我会**询问你是否提交 git commit**（如 `P1: 脚手架与规范落盘`），经你明确同意后才提交，方便你按阶段 diff 审查。
6. **文档同步**：涉及数值/结构变更时，同步更新 `docs/BALANCE.md`、`docs/TECH_DESIGN.md`、`docs/CHUNK_FORMAT.md`（初稿在对应阶段创建）。

统一自测命令：

```bash
pnpm install
pnpm typecheck      # tsc --noEmit
pnpm lint           # eslint .
pnpm test           # vitest run
pnpm build          # vite build → dist/
pnpm preview        # 预览构建产物
```

---

## 1. 环境前置（需要你操作）

### 1.1 Node 升级到 v26.14.0 LTS（已完成）

**当前状态（已核实）**：`node v26.14.0`，路径 `D:\Develop\Tools\Node.js\node.exe`（PATH 排第一）；`pnpm 11.20.0`。

| 位置                                                                          | 版本         | 说明                                          |
| ----------------------------------------------------------------------------- | ------------ | --------------------------------------------- |
| `D:\Develop\Tools\Node.js\node.exe`                                           | **v26.14.0** | 当前 `node` / `pnpm` 实际使用；LTS（Lithium） |
| `C:\Users\luck\AppData\Local\Programs\nodejs-portable\node-v24.19.0-win-x64\` | v24.19.0     | 旧的 portable LTS，仍在 PATH 后面，未使用     |

**为什么必须升**：已选定「全最新依赖」路线，vitest 5.1.2 的 engines 是 `^22.12.0 || ^24.0.0 || >=26.0.0`，**升级前的 Node v25.9.0 正好被排除**；官方当前 LTS 为 v26.14.0（2026-11-30 发布）。

**升级方式（已执行：直接覆盖）**：把 `node-v26.14.0-win-x64.zip` 解压覆盖到 `D:\Develop\Tools\Node.js`（绿色目录结构，可直接覆盖）。全局 npm 包（pnpm、codex、claude-code 等）安装在 `C:\Users\luck\AppData\Roaming\npm`，不在 Node 目录内，升级未受影响。

验证命令（已通过）：

```powershell
node -v        # v26.14.0
node -p "process.execPath"
pnpm -v        # 11.20.0（最新为 12.26.0，可选升级）
```

### 1.2 Blender / uv / MCP for Blender（安装已完成，只差启动服务）

**当前状态（已核实）**

| 组件       | 版本        | 位置                                                                     |
| ---------- | ----------- | ------------------------------------------------------------------------ |
| Blender    | 5.3.0       | `D:\Tools\Blender\blender-5.3.0-windows-x64\blender.exe`（绿色目录）     |
| uv / uvx   | **0.13.13** | `D:\Develop\Tools\uv\uv.exe`、`D:\Develop\Tools\uv\uvx.exe`              |
| MCP Add-on | 2.2.4       | `%APPDATA%\Blender Foundation\Blender\5.3\scripts\addons\blender_mcp.py` |

> ✅ 旧 uv 0.12.9（`C:\Users\luck\.local\bin\uv.exe` / `uvx.exe` / `uvw.exe`）已于 2026-12-06 清理，本机只保留 `D:\Develop\Tools\uv` 的 0.13.13（已写入用户 PATH，新开终端生效）。Trae 启动 Blender MCP 用的是它自带的 uvx（`C:\Users\luck\.trae-cn\tools\uv\latest`，0.7.13），手动执行 `uv` / `uvx` 时以 0.13.13 为准。

**待你操作（仅此一步）**：打开 Blender → 3D 视图按 `N` → **MCP for Blender** 面板 → 点 **Start MCP Server**（端口 9876）。之后我才能通过 MCP 驱动 Blender 建模；当前调用 MCP 工具会返回 `Could not connect to Blender`。

你选择了「装 Blender 做角色 GLB」。若到 P7 仍未就绪，角色先用程序化兜底，GLB 到位后由 `AssetLoader` 无缝替换，不影响任何验收项。

**版本策略（已核实）**

| 组件              | 版本                       | 说明                                                                                                                                                                                      |
| ----------------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Blender           | **最新版 5.3.0**（已装）   | 需求只要求「4.2 LTS+」，5.3.0 满足                                                                                                                                                        |
| uv                | **最新版 0.13.13**（已装） | 只是 `uvx` 运行器                                                                                                                                                                         |
| `mcp-for-blender` | **必须固定 2.2.4**         | Trae 插件的 `.mcp.json` 写死 `uvx mcp-for-blender==2.2.4`，且 Add-on 与 MCP 服务必须同版本（协议版本校验 `ADDON_PROTOCOL_VERSION = 15`）。PyPI 上最新是 2.5.0，**不要装 2.5.0 的 Add-on** |

兼容性依据：2.2.4 的 Add-on `bl_info` 声明 `"blender": (3, 0, 0)`（无上限），安装逻辑同时支持旧版 `scripts/addons` 与 4.2+ 的 `extensions/user_default` 目录。**兜底**：若 Add-on 在 5.3.0 上启用失败或面板不出现，退回 **Blender 4.5 LTS**（或 4.2 LTS），其余步骤不变。

**安装步骤（1–4 已完成，5–6 待执行）**

1. ✅ 安装 Blender 5.3.0。
2. ✅ 安装 uv 0.13.13（`D:\Develop\Tools\uv`）。
3. ✅ 安装 Add-on：`uvx mcp-for-blender==2.2.4 install-addon`（**版本号不要改**）。
4. ✅ Blender → `Edit → Preferences → Add-ons` → 启用 **Interface: MCP for Blender**。
5. ⬜ 3D 视图按 `N` → **MCP for Blender** 面板 → 点 **Start MCP Server**（保持 Blender 运行，端口 9876）。
6. ⬜ 告诉我「Blender 已就绪」，我用 `blender_get_scene_info` 验证连通。

排障提示：若启用 Add-on 时报缺少 `requests` 模块，用 Blender 自带 Python 执行 `pip install requests` 后重启 Blender。

---

## 2. 阶段总览

| 阶段 | 状态                    | 主题                                                                                                 | 结束时能看到的画面                                                                                             | 主要单测                                                         |
| ---- | ----------------------- | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| P1   | ✅ 已完成（已通过审查） | 脚手架、渲染循环、调试面板、空场景                                                                   | 空场景 + 静止占位角色 + F1 调试面板                                                                            | 固定步长累加器、delta 钳制                                       |
| P2   | ✅ 已完成（已通过审查） | 自动前进、三车道、相机跟随、基础变道、Esc 暂停                                                       | 角色自动奔跑，三车道清晰，相机跟随，速度感反馈，Esc 暂停                                                       | 速度曲线、变道、相机                                             |
| P3   | ✅ 已完成（已通过审查） | 跳跃/二段跳/一次性滑铲、低梁与立柱致命、失败慢镜头、轻障碍减速、连续受击、坠落/被甩出画面/撞障碍失败 | 能跳、滑、变道；撞低梁 / 立柱直接失败并慢镜头甩出画面、撞轻障碍掉速；掉下地面结算                              | 跳跃/二段跳、受击曲线、低梁/立柱致命、失败慢镜头、连续受击、失败 |
| P4   | ✅ 已完成（已通过审查） | 自动维度切换、追尾 3D ↔ 正交侧视 2D、两段式换维、2D 锁中道、体素房间构图                            | 3D 追尾与 2D 正交侧视之间两段式换维（转镜 → 登场）+ 3D→2D 左边缘登场 / 2D→3D 下缘追上；体素墙 / 棋盘地板填满画面 | 维度导演、输入约束、速度连续、两段式换维阶段 / 相机         |
| P5   | ✅ 已完成（已通过审查） | Chunk 系统、回收、直线/缓弯赛道、纸雕白昼场景（原三主题已删）                                        | 无尽赛道（直线+缓弯）+ 纸雕白昼 17 类路侧 / 7 类前景 / 6 层远景                                                                  | chunk 校验、拼接、曲线连续性、回收                               |
| P6   | ✅ 已完成（已提交并推送） | 障碍、飞行物、金币、星星、计分、难度导演                                                             | 完整玩法循环                                                                                                   | 计分、飞行物预警、难度、障碍行为                                 |
| P7   | ✅ 已完成并推送（`ce88433`，随 `094a7a5` 推送） | 主菜单、HUD、结算、设置、暂停、存档、唯一外观棱镜（原外观选择已移除）                              | 完整游戏流程与界面                                                                                             | 存档读写/迁移、状态机、外观参数一致性                            |
| P8   | ⬜ 未开始               | 音效、视觉润色、性能、完整自测与文档                                                                 | 可交付版本 + 全套文档                                                                                          | headless 3000m 模拟、性能断言                                    |

---

## 3. 阶段详情

### P1 脚手架、渲染循环、调试面板、空场景

**目标**：工程可运行、循环稳定、规范落盘。

**做**

- `package.json`（name `dimension-parkour`；scripts：`dev / build / preview / typecheck / lint / lint:fix / format / test / test:watch`）。
- TypeScript 严格模式（`strict` + `noUncheckedIndexedAccess` + `verbatimModuleSyntax` + `noUnusedLocals/Parameters`）。
- `vite.config.ts`（`base: './'`，静态部署到任意路径）、`vitest.config.ts`、`eslint.config.js`（flat config）、Prettier、`.gitignore`、`.editorconfig`。
- `GameLoop`：`requestAnimationFrame` + 固定步长 `1/60s` 累加器 + 渲染插值 alpha + 单帧 delta 上限 `0.1s`。
- `Renderer`：WebGL2 检测（不支持 → 中文提示页）、像素比上限 2、**不开启实时阴影**、resize 处理。
- 空场景：地面条 + 占位角色（胶囊）+ 半球光/方向光 + blob 阴影。
- `DebugPanel`：F1 显示 FPS、帧时间、draw call、三角面（发布构建剔除）。（第三十批已整体移除，F1 完全屏蔽）
- `docs/PHASES.md`、`docs/FILE_STRUCTURE.md`（本阶段交付）、`README.md` 骨架（含「假设」与「第三方素材与许可」占位）。
- `git init`（已完成）；首次提交需用户明确同意后执行（见 §0 门禁规则 5）。

**不做**：任何玩法逻辑、任何障碍、任何 UI 界面（只有加载页占位）。

**验收（自测）——P1 已全部通过（2026-12-06），并已通过用户审查（2026-12-06）**

- [x] `pnpm install && pnpm dev` 打开即见空场景，控制台无 error / warning。（无异常；warning 均为无头软件渲染产生：Chrome `GPU stall due to ReadPixels`，以及生产预览下 SwiftShader 的 `glBlitFramebuffer` `GL_INVALID_OPERATION`，均非工程代码；真实 GPU 表现到 P8 复核）
- [x] F1 面板显示 FPS、帧时间、draw call、三角面；发布构建中不出现。（实测 `绘制调用 3 | 三角面 570`；`pnpm preview` 下 `debugExists: false`）
- [x] DevTools CPU 降速 6× 时逻辑不爆炸（delta 被钳制在 0.1s）。（`node scripts/smoke-throttle.ts --rate 6` 实测单帧逻辑步 ≤ 6，最大值 6（钳制上限生效），无异常）
- [x] `?forceNoWebGL2=1`（dev-only）能显示 WebGL2 不支持提示页。（发布构建中该参数被忽略）
- [x] `pnpm typecheck / lint / test / build` 全部通过，`pnpm preview` 可打开。（test 8/8；build 产物 `dist/` 539.87 kB JS / gzip 134.71 kB）
- [x] 依赖清单只含允许项（运行时仅 `three`）。

**审查要点**：目录结构与 `docs/FILE_STRUCTURE.md` 是否一致；脚本命令是否顺手；依赖是否干净。

---

### P2 自动前进、三车道、3D 相机跟随

**目标**：跑起来，并且看起来像三车道跑酷。

**做**

- `RunManager`：`player.z += currentSpeed * dt`，速度曲线全部来自 `src/app/config.ts`。
- `LaneSystem`：车道中心按**屏幕从左到右**为 `x = +2.5 / 0 / -2.5`（相机朝 +Z 时屏幕右 = 世界 -X），宽 2.5m，总宽约 8m。
- `CameraRig`（3D 模式）：FOV 60°（起步）→ 64°（满速 14 m/s，速度感），位置目标 `(player.x*0.5, 3.6, player.z-6.5)`（x 指数平滑），看向 `(cameraX, 1.2, player.z+3)`（cameraX 为平滑后的相机 x，稳定后 = `player.x*0.5`；**变道时只平移不偏航**，避免二次摆动），不提供鼠标自由视角。
- **速度感最小版**：`SpeedLines` 近景风线（亮度 / 长度随速度比例变化）+ FOV 拉宽；**不改变速度曲线与验收数值**，完整效果（动态模糊 / 音效等）留到 P8。
- `Input`：只映射 `W / S / A / D / Esc / R`——W = 跳跃、S = 滑铲（均为 P3 实装），A/D = 变道，Esc = 暂停，R = 结算重开（P7 实装）；**不存在前进/停止/倒退键**。
- **最小暂停**：Esc 切换暂停 / 继续；暂停时主循环停止（距离、速度、计时一起冻结），显示「已暂停 / 按 Esc 继续」。P7 接入 StateMachine 后换成完整暂停菜单（继续 / 重开 / 设置 / 返回主菜单）。
- 临时无限地面（随玩家推进循环）+ 车道分隔线 + 横向速度带 + 边轨 / 边柱。
- HUD 最小版：距离、速度、当前车道。
- `docs/BALANCE.md` 初稿：速度曲线关键帧、`g = 30 m/s²` 的推导（附录 A1）；后续阶段的调参记录都追加到这里。

> 说明：为满足「变道时相机 x 跟随」这条验收，P2 已实现**基础变道**（A/D + 0.16s ease-in-out；从外侧车道连按两次可跨两道）；P3 把它接入 `PlayerState`（变道中可跳 / 滑）并补维度约束，不重复实现插值。

> 视觉范围：P2 的临时赛道**刻意保持极简**（纯色地面 + 车道线 + 速度带 + 边轨 / 边柱），路侧场景、远景层与主题化路面统一在 **P5** 实现，避免现在做一次性美术、随后被 chunk / 主题系统替换。

> 赛道形态：P2 全程**直线**；道路中心线与「直线 / 缓和弯交替」在 **P5** 与 chunk 系统一起引入——P2 的沿 `z` 前进 + 车道偏移就是中心线为 0 的退化特例。

**不做**：跳跃、滑铲、障碍、维度切换、计分。

**验收（自测）——P2 已全部通过（2026-12-06），并已通过用户审查（2026-12-06）**

- [x] 不按任何键角色持续向 +Z 奔跑；没有前进 / 停止 / 倒退键（Esc 只负责暂停）。（`RunManager` 只有正向推进，没有负速度入口）
- [x] 速度：0m 8.5 → 500m 10 → 1500m 12.5 → 2500m 14，之后固定 14。（单测 12 例；F1 长跑采样：504.8m→10.01、1495.2m→12.49、2505.8m→14.00、2618.9m→14.00 m/s）
- [x] 相机位置 / 朝向与规范一致：位置目标为 `(player.x*0.5, 3.6, player.z-6.5)`，x 用 λ=12 指数平滑；看向平滑后的 `cameraX`，变道**只横向平移、不偏航**（无二次回正）。（`CameraRig` 逐帧按 config 计算；`tests/unit/render/cameraRig.test.ts` 断言过渡中视线 x 分量为 0；浏览器截图确认 A/D 变道后构图跟随）
- [x] 三条车道在画面中清晰可辨。（虚线分隔 + 两侧边轨/边柱 + HUD 车道指示；无头截图见 `.screenshots/p2/`，已被 git 忽略）
- [x] 速度感：FOV 从 60° 随速度拉宽到 64°，近景风线亮度 / 长度随速度比例增加；**不改速度曲线与验收数值**。（F1 起步 FOV 60.0–60.1；60→64 的映射与越界钳制由 `tests/unit/render/cameraRig.test.ts` 覆盖）
- [x] Esc 暂停 / 继续：暂停期间距离、速度、画面完全冻结，再按 Esc 从暂停处继续，不产生时间跳变。（浏览器实测：暂停 2.5s 距离保持 29.8m、HUD 冻结、暂停时 A 不生效、提示可见；恢复后 34.1m → 47.9m 继续增长）
- [x] `pnpm typecheck / lint / test / build` 全部通过。（test 34 例：P1 8、速度曲线 12、车道 9、相机 5；build 553.86 kB / gzip 138.99 kB；生产预览（`vite preview`, 4173）下 HUD 正常且 `debugExists: false`）
- [x] 控制台无 error。（当前构建 dev 冒烟 + 生产预览均无 exception，仅无头 SwiftShader 的 `ReadPixels` warning；速度曲线未改动，上一轮的 2618.9m 速度采样结论仍有效）

> **实测发现并修正**：首轮浏览器验证时按 A 角色出现在画面**右侧**——相机朝 +Z 时屏幕右 = 世界 -X。已将 `laneCenters` 改为按屏幕左→右的 `[+2.5, 0, -2.5]`，A 左 / D 右恢复正确，`tests/unit/gameplay/laneSystem.test.ts` 锁定该约定；详见 `docs/BALANCE.md` §3 与 §7。

> **用户反馈补充（2026-12-06）**：8.5→14 m/s 的速度变化不明显。按确认方案只加**视觉反馈**——FOV 60→64 + 近景风线（`SpeedLines`），**速度曲线与验收数值不变**；动态模糊 / 音效等完整效果留到 P8。

> **用户反馈补充（2026-12-06）**：镜头漂移有点晃。原因是变道时相机位置平滑滞后、`lookAt` 却用玩家瞬时目标，产生「先转向、再回正」的二次偏航。已把看向点改为**平滑后的相机 x**，变道只平移不偏航；稳定后仍与规范 `player.x*0.5` 等价，详见 `docs/BALANCE.md` §4 与 §7。

**单测**：`tests/unit/gameplay/speedCurve.test.ts`（分段线性插值、2500m 封顶、速度比例）、`tests/unit/gameplay/laneSystem.test.ts`（变道方向、0.16s 插值、边界）、`tests/unit/render/cameraRig.test.ts`（相机位置/朝向、FOV 随速度、变道不偏航）。

**审查要点**：相机跟随手感、车道可读性、速度感、暂停提示是否清楚、键位是否符合规范（W/S 跳跃/滑铲、A/D 变道、Esc 暂停）。

> **P4 镜头重定义（2026-12-09，用户要求）**：P2 的「透视相机 + FOV 60→64 + 相机 x 平滑跟随 + 变道只平移不偏航」已被 P4 的「追尾 3D ↔ 正交侧视 2D + 两段式换维（转镜 → 登场）」取代（见 P4 相机规则）；P2 的相机 / FOV 验收数值只作历史记录保留。近景风线、车道、速度曲线与暂停行为不受影响。

> **P3 修订说明（2026-12-07）**：`RunManager` 维护**速度钟**（速度曲线），玩家 z 由 `PlayerController` 推进；3D 相机 z = 玩家 z + **cameraLead** − 6.5。撞上横梁 / 立柱失败后 lead 按失败慢镜头增长到 7.5m，角色与障碍被甩出画面后再结算；正常奔跑时 lead = 0，与 P2 完全一致，因此 P2 的相机 / 速度感验收数值不受影响。

---

### P3 操作、Stumble 与失败

**目标**：手感成型；低梁、立柱撞上即失败（失败慢镜头把角色甩出画面）、轻障碍 Stumble（恢复期连续受击失败）、坠落结算。

**做**

- `PlayerController`（运动学胶囊，半径 0.35 / 站立高 1.8 / 滑铲高 0.9）：自写重力、地面检测、扫掠碰撞；玩家 z 与相机 lead 分离。
- 跳跃：初速 11.5 m/s；二段跳 9.8 m/s；落地重置；土狼时间 0.12s；跳跃缓冲 0.15s；最大下落速度 35 m/s。
- 滑铲（2026-12-06 用户反馈修订）：碰撞高度 0.9m、速度不降低；**一次性动作，0.6s 后自动站起**，按住 S 不会持续；松开再按才会触发下一次；头顶有障碍时保持低姿态直到通过。
- **三车道低梁（致命）**：world（实体 + 头顶）+ **lethal**（撞上直接失败，原因「撞上障碍」），只能滑铲通过；站立 / 跳跃撞上都会失败。跳跃中撞上（包括已越过一半）同样判失败，不设「绊倒」例外。
- **立柱（致命）**：world（实体，让角色停在接触面）+ hazard（接触即失败，原因「被甩出画面」）；失败后镜头按失败慢镜头继续前移，把角色甩出画面。低梁靠滑铲通过，立柱靠**接触前**变道或跳过；撞上之后不能再脱身。
- **轻障碍（细铁架 / 车道护栏杆）**：hazard-only；碰到触发 Stumble 减速，不阻挡前进；可以变道或跳过；同一轻障碍只在进入时触发一次，恢复期再次进入另一个轻障碍 → 连续受击失败。
- 变道（P2 已完成基础插值）：P3 接入 `PlayerState`，变道中可跳 / 滑、不越界；不重复实现 0.16s 插值。
- `PlayerState`：Run / Jump / DoubleJump / Fall / Slide / LaneChange / Stumble / Dead。
- 碰撞层与矩阵：`world / hazard / trigger / pickup / phase2d / phase3d`（集中定义）；lethal 作为致命障碍列表单独提供，不新增碰撞层。
- Stumble：轻障碍（细铁架 / 护栏杆）触发；速度立刻降到当前阶段目标速度的 35%（最低 3 m/s）→ 保持 0.4s → 2.0s 线性恢复；**无无敌窗口**；同一轻障碍只触发一次，速度未恢复时再次进入另一个轻障碍直接判「连续受击」失败。横梁 / 立柱的失败镜头复用同一条减速曲线。
- 失败：坠落（脚下无地面且 `y < -1.5m`，附录 A15）、撞上低梁 / 立柱、恢复期连续受击；横梁 / 立柱失败后镜头按慢镜头前移到 `maxLead` 并停留 0.9s 再进入临时结算（原因：坠入虚空 / 被甩出画面 / 撞上障碍 / 连续受击）。
- **临时调试轨道**：`src/app/debugTrack.ts`，低梁（致命）/ 立柱（致命）/ 细铁架 / 护栏杆（减速）/ 断崖；仅供 P3 验证手感，**已于 P6 第三段删除**（正式内容一律走 chunk JSON）。

**不做**：维度切换、正式 chunk、飞行物、计分、UI。

**验收（自测）——P3 已全部通过（2026-12-07），并已通过用户审查**

- [x] W 跳跃最高约 2.2m；空中再按 W 二段跳；落地重置；土狼与缓冲生效（单测）。（垂直积分用 `y += v·dt − ½g·dt²`：首跳最高 2.204m、滞空 0.767s、双跳顶点接续最高 3.805m；土狼 0.12s、缓冲 0.15s 均由 `tests/unit/gameplay/jump.test.ts` 6 例覆盖）
- [x] S 滑铲：碰撞高度 0.9m、一次性 0.6s 后自动站起、按住不延长、松开再按才会再次触发、头顶有障碍时保持到通过、速度不变。（`tests/unit/gameplay/playerController.test.ts` 锁定 0.6s 自动站起；浏览器实测滑铲姿态 `状态 Slide | 碰撞高 0.90m`，自动站起由单测覆盖）
- [x] A/D 0.16s 变道（沿用 P2 插值）、不越界、变道中可跳/滑。（P2 `laneSystem.test.ts` 9 例继续通过；P3 新增 `Slide+LaneChange`、`Jump+LaneChange`、`DoubleJump+LaneChange` 状态断言）
- [x] **三车道低梁致命 + 失败慢镜头**：站立 / 跳跃撞上直接失败，结算原因「撞上障碍」；滑铲可以从梁下通过。失败后镜头按 Stumble 的减速曲线继续前移（35% 保持 0.4s → 2.0s 恢复）到 `death.maxLead = 7.5m`，再停留 0.9s；结算出现时角色与横梁都已离开画面。（`playerController.test.ts` 致命低梁用例；`death.test.ts` 撞上致命横梁后的镜头用例；浏览器实测 24m 处撞上低梁后 `落后 7.50m`、结算 `撞上障碍 / 距离 24m`，截图中角色与横梁均已消失，`exceptions: []`）
- [x] **立柱撞上即失败（被甩出画面）**：接触立柱立即失败、角色停在接触面、前进速度为 0；与横梁共用同一失败慢镜头；接触前变道或跳过可以避开，撞上之后不能再脱身。（`playerController.test.ts` 实体阻挡 / 接触前跳过用例；`death.test.ts` 撞上立柱即失败用例；`p3-pillar` 浏览器实测 `拦截 是 / 速度 0.00 → 结算「被甩出画面 / 距离 44m」`。轻障碍的进入判定仍用 `lastHazard` + 0.02m 容差，避免在接触面逐帧重复触发）
- [x] 轻障碍触发 Stumble：速度立刻降到目标速度 35%（≥3 m/s），0.4s 后 2.0s 线性恢复；**无无敌窗口**；同一个轻障碍只在进入时触发一次，速度未恢复时再次进入另一个轻障碍直接判「连续受击」失败。（`stumble.test.ts` 8 例；浏览器上一轮实测 `Run+Stumble`、`受击 hold`、`世界速度 3.00`）
- [x] **轻障碍（细铁架 / 车道护栏杆）**：hazard-only，碰到触发 Stumble 减速，不阻挡前进；变道或跳过可以避开。（`playerController.test.ts` 新增轻障碍用例；调试轨道 z 35–215 放置 10 个）
- [x] Stumble 期间仍可跳跃、二段跳、滑铲、变道。（`playerController.test.ts` 断言 `Jump+Stumble`、`DoubleJump+Stumble`、`Slide+Stumble+LaneChange`）
- [x] 失败：坠落（`y < −1.5m`）、撞上致命低梁 / 立柱、恢复期连续受击；横梁 / 立柱失败后镜头慢速前移走满 `maxLead` 并停留 0.9s 再进入临时结算；结算显示原因（坠入虚空 / 被甩出画面 / 撞上障碍 / 连续受击）与玩家实际距离。（`death.test.ts` 6 例 + `playerController.test.ts` 致命低梁 / 立柱用例 + `stumble.test.ts` 连续受击用例；浏览器实测撞上障碍 / 被甩出画面两种结算）
- [x] `pnpm typecheck / lint / test / build` 全部通过。（test 70 例：P1 8、速度曲线 12、车道 9、相机 5、跳跃 6、滑铲 / 实体 / 立柱 / 低梁致命 / 轻障碍 / 扫掠 15、受击 8、失败 7；build 573.55 kB / gzip 144.24 kB；生产预览下 `debugExists: false` 且无 exception）
- [x] 控制台无 error。（dev P3 冒烟 `exceptions: []`；仅无头 SwiftShader 的 `GPU stall due to ReadPixels` 等软件渲染 warning；CPU 降速 6× 单帧逻辑步 ≤ 6）

**单测**：`jump.test.ts`（6）、`stumble.test.ts`（8）、`death.test.ts`（7）、`playerController.test.ts`（15）。

**本阶段实现说明（供审查）**

- **三车道低梁 = 致命障碍**：world（实体 + 头顶）+ `lethalHazards`；命中直接 `die('hitObstacle')`；滑铲（高度 0.9）或干净跳过可以通过。失败后进入统一的失败慢镜头。
- **立柱 = 致命障碍**：world（实体，角色停在接触面）+ hazard；同一步里 `blocked` 为真时接触 hazard → `die('leftBehind')`，撞上即失败、不能再脱身；接触前变道或跳过可以避开。
- **失败慢镜头 `advanceDeathCamera`**：横梁 / 立柱共用。镜头按当前距离目标速度的 35%（≥3 m/s）保持 0.4s，再 2.0s 线性恢复到目标速度，同时把 `cameraLead` 推到 `death.maxLead = 7.5m`；走满后停留 `resultsDelay = 0.9s`，`resultsReady` 才为真，App 据此显示结算。坠落 / 连续受击不走这段镜头，仍在 0.9s 后结算。
- `RunManager`：维护速度钟（速度曲线 / Stumble），不承担玩家位移；`PlayerController` 负责玩家 z、阻挡、致命判定与 lead。
- `PlayerController`：运动学胶囊（半径 0.35 / 站立 1.8 / 滑铲 0.9），自写重力、地面检测、断崖坠落、天花板阻挡、实体阻挡、扫掠 hazard / lethal 检测。变道仍由 `LaneSystem` 提供 x。
- **滑铲**：一次性动作，`slide.duration = 0.6s`；头顶有实体时保持低姿态直到通过；按住 S 不会延长，松开再按才会触发下一次。
- `core/collision/layers.ts`：6 个环境层 + 维度激活规则；`shapes.ts`：AABB / 竖直胶囊 / 线段到 AABB 的扫掠检测（含接触容差）。
- **临时调试轨道**：`src/app/debugTrack.ts` + `src/render/DebugTrackView.ts`，22 个固定障碍（z 25–225）：低梁致命、立柱致命、细铁架 / 护栏杆只减速（hazard-only）、断崖坠落。仅供 P3 手感验证，**已于 P6 第三段删除**。
- **临时结算与 R 重开**：P3 失败后显示最小结算（原因 + 玩家实际距离 + 按 R 重开），P7 替换为完整结算界面；R 仅作用于失败后。
- 受击反馈：轻障碍受击时 HUD 速度数值变红；撞上横梁 / 立柱失败后速度归零、结算前镜头继续前移；角色受击前 0.25s 闪红。完整闪白 / 轮廓 / 镜头震动 / 音效按计划留到 P8。

**审查要点**：三车道低梁 / 立柱「撞上即失败」是否符合预期、失败慢镜头（减速 → 前移 → 结算）的手感、滑铲通过低梁是否顺手、轻障碍碰到就减速是否清楚、恢复期连续受击失败是否合理、跳跃高度与滞空、0.6s 滑铲距离、变道跟随手感。低梁只有「滑铲通过 / 干净跳过」两种解法，跳跃中撞上同样判失败。

---

### P4 自动维度切换、追尾 3D ↔ 正交侧视 2D、2D 锁中道

> **P5 第一段已替换**：P4 的 `DimensionDirector`（排期）、`TrackView` / `CorridorView`（体素房间）与 20m 虚拟边界已删除，
> 切点改为吸附真实 chunk 边界、场景由 `ChunkView` 驱动（见下方 P5 段与 `docs/TECH_DESIGN.md` §5.1 / §5.4 / §6）。
> 以下保留 P4 当时的状态记录。

**目标**：3D↔2D 自动切换，视角逻辑真正不同。

**做**

- `DimensionDirector`：距上次切换 **60–90m 随机整数**安排下一次切换（20m 边界下实际 60/80/100m），**只在 chunk 边界执行**（P4 期间用每 20m 的虚拟边界占位，P5 换成真实 chunk 边界）。
- `DimensionManager`：当前模式、**两段式换维**（`rotate` 转镜 → `entrance` 登场，切点 = 转镜结束帧），阶段由 `DimensionManager` 统一驱动（`phase / rotateProgress / entranceProgress / cutReached / consumeCut / flash`），相机只读阶段状态；过渡期间保护 `max(0.5s, 转镜 + 登场 + 0.15s)` 不判定障碍（不是受击无敌）、速度不重置；切到 2D 时 x 在 0.15s 内收束到 0；切到 3D 时保持 x=0 后开放 A/D；**不绑定任何手动切换键**。
- **相机规则（2026-12-09 用户选定方案 A，2026-12-10 改为两段式；机位取值 2026-12-13 放宽）**：一台 PerspectiveCamera 的 projectionMatrix 在透视 ↔ 正交之间过渡。3D 是追尾相机（角色后方 10m、高 4.2m、**FOV 58°**，注视前方 18m），2D 是 -X 方向正交侧视（**半高 6.2**、距离 16、角色约 **31%**）。`rotate` 阶段相机位置沿**绕角色的圆弧**（半径 10→16.4、高度 4.2→3.0）转到目标姿态，视线 yaw / pitch 与投影矩阵连续插值，转镜结束时投影精确到达 0 / 1；`entrance` 阶段投影已固定，只调整构图。相机路径在房间近侧上方，不穿墙。
- **两种登场（缓拍，中段 30%）**：登场阶段镜头 / 跑道按缓入缓出曲线推进（前 0.22s 由 100% 平滑降到 30%、中段保持、末 0.28s 平滑回到 100%，切点与结束帧速度连续），角色按脚本速度跑（`相对位移 / 登场时长 + 缓拍比例 × 当前速度`），结束帧精确接回稳定构图、随后恢复同速。3D→2D 转镜终点把角色放在画面左边缘约 6%（前视距离由宽高比反推 `orthoSize × aspect × (1 − 2 × entranceScreenX2d)`，16:9 约 **9.7m**），登场锚点按 `entranceEdgeLookAhead − side.lookAhead` 推进，角色跑到前视 `side.lookAhead = 4.2m` 处，稳定在屏幕左侧约 **31%**（16:9，实测 30.95%）；2D→3D 转镜终点相机在角色**身后** `entranceBehind3d = 2.5m`、朝 +Z（角色在镜头前方但纵向出画，屏位 `--`），登场锚点按 `chase.distanceBehind − entranceBehind3d` 推进，相机退到追尾位，角色从画面下缘进入并稳定在屏幕中央 50%±3%。
- **时序与保护**：3D→2D 转镜 0.85s + 登场 0.95s（总 1.80s，保护 1.95s）；2D→3D 无转镜 + 登场 1.10s（总 1.10s，保护 1.25s）。2026-12-16 用户要求「3D→2D 角色出场时间缩短、对应登场加速度多一点」：登场 1.30 → 0.95s，缓拍中段 30% → 20%、rampIn 0.22 → 0.16s、rampOut 0.28 → 0.20s（切点 / 结束帧仍为 100%）。
- **切点原子切换**：在转镜结束的同一帧完成投影（精确 0 / 1）、切片裁剪 4.5m→2m、3D 网格 / 2D 代理可见性、HUD 维度徽章；切点闪光为三角包络（前 0.10s 升到 1、切点后 0.15s 收到 0）。风线仅在转镜内淡出。**不做水彩 / 整体变色，不做双相机交叉淡入淡出、不换场景、不缩放关卡**。
- 2D 中央道：A/B/C 三车道的横向障碍都投影到中央道（显示 + 碰撞）；路面装饰用 **材质级 localClipping** 裁到 `x ∈ [-2, 2]`，体素墙 / 棋盘地面 / 低栏不裁。2D 是真正的正交平面：地面顶面收成一条边、墙体压平；相机不追角色横移。2D 的速度感表现留到 P8。
- **体素房间**：`TrackView` 地面改为 2.5m 厚、30m 宽的实体 + 程序化棋盘格顶面（3D 追尾时右侧被地面填满）；`CorridorView` 是 2030m 长的体素房间：1.9m 方块 × 5 行 × 3 层深度的背墙、深色底板、顶部横梁、近侧低栏、远侧平台、地面边缘霓虹线。纯表现层、不参与碰撞；P5 替换。
- 失败慢镜头：2D 身后约 6m、3D 追尾在角色后 10m，`deathLeadScale = 1.2` 即可在 lead 走满前把角色甩出画面（玩法数值不变）。
- 创建 `docs/TECH_DESIGN.md` 初稿：架构分层与依赖方向、状态机、碰撞层与矩阵、chunk 系统、相机过渡实现、关键取舍。
- HUD：底部维度徽章（3D / 2D 两个标签在切点切换）+ 提前 1.5s 的「即将切换 2D/3D」预警 + 切点闪光（「降维 / 升维」）。

**不做**：正式 chunk、障碍、计分。

**验收（自测）——P4 两段式换维（2026-12-10）由单测覆盖，已通过用户实机审查**

- [x] 代码中不存在任何手动切换入口（无 Q 键、无按钮）；切换完全由距离触发。（`Input` 只映射 W/S/A/D/Esc/R；`DimensionDirector.consume` 是唯一切换来源；没有手动切换 API）
- [x] 每 **60–90m** 切换一次（20m 边界下实际 60/80/100m），且只发生在 chunk 边界。（单测断言每个切换点 `% 20 === 0`；浏览器实测 280m 切 2D、383.5m 切回 3D，`切换 Xm 后` 始终为 60/80/100m）
- [x] 提前 1.5s HUD 预警；切换期间速度连续（单测断言速度不变）。（旧速度曲线时期实测：267.5m 进入预警窗口、280m 切换；2D 稳定 9.28 m/s、3D 回切 9.66 m/s；现恒定 11 m/s（2026-12-13 由 10 m/s 提速），速度全程不变；`dimensionManager.test.ts` 用不切换的 RunManager 对照组逐帧比对，速度与距离完全一致）
- [x] **3D 是追尾、2D 是正交侧视，换维分 `rotate` → `entrance` 两段**：转镜用绕角色的圆弧把相机转到目标姿态，投影在转镜结束精确到 0 / 1，登场阶段投影不再混合；单台相机、无交叉淡入淡出、无场景 / 模型缩放；2D 是真正的平面（地面顶面收成一条边、方块墙压平）。（`cameraRig.test.ts` 断言 3D 端投影 elements[11]=-1、2D 端 elements[15]=1、rotate 中点 yaw 45° / 投影中间值、切点 `rotateProgress=1` 与 `entranceProgress=0` 位置 / 朝向 / 投影一致）
- [x] **两种登场（缓拍，中段 30%）**：3D→2D 切点角色在画面左边缘 6%±1%、登场结束稳定在左侧 29–33%，横向单调、脚底与屏高稳定（16:9 与 4:3 都成立）；2D→3D 切点相机在角色身后 2.5m、角色纵向出画（`屏位 --`），登场结束横向 47–53%，相机只后退不甩左；登场期间镜头 / 跑道按缓入缓出曲线推进（中段 30%，两端 100%），切点与结束帧速度连续、结束构图精确对齐。（`cameraRig.test.ts` / `easing.test.ts` 对应用例；F1 `换维 / 登场 / 屏位` 可逐帧观察）
- [x] **切点原子切换**：投影（精确 0 / 1）、切片裁剪 4.5m→2m、3D 网格 / 2D 代理可见性、HUD 维度徽章在同一帧翻转；切点闪光为三角包络（前 0.10s / 后 0.15s）。（`App.fixedUpdate` 用 `consumeCut()` 单次翻转 `view2d`；`dimensionManager.test.ts` 锁定闪光包络）
- [x] 2D：A/D 无效、x 锁定 0、屏幕右为 +Z、屏幕上方为 +Y；**A/B/C 三车道的横向障碍全部投影到中央 2D 道**（显示与碰撞共用同一投影），侧车道路面装饰被裁掉；角色位于画面横向约 31%。（`cameraRig.test.ts` 断言 2D 相机右轴 (0,0,1)、上轴 (0,1,0)、角色投影约 0.31；`DebugTrack.setProjected2d` 把 x 归中、宽度取车道宽；2D 下按 A/D 后仍 `x 0.00 / 车道 1`；截图 `.screenshots/projected-2d/view2d.png` 中侧车道立柱完整显示并挡住角色）
- [x] **2D 构图是真正的平面**：角色约 14.5% 屏高、地面线在底部约 26%（2026-12-13 放宽视野后；此前为 17% / 22%）；背景是压平的 1.9m 体素墙 + 地面侧边带，没有透视纵深。（`.screenshots/v6-2d/view2d.png`；3D 追尾截图 `.screenshots/v6-basic/smoke-scene.png` 中地板加宽到 30m，右侧被棋盘地面填满）
- [x] 切到 2D 时 x 在 0.15s 内收束到 0；切到 3D 后保持 x=0 并可用 A/D。（单测：0.075s 时 x=1.25（从 2.5 起收束）、0.15s 后锁 0；浏览器 383.5m 回到 3D、397.1m 按 A → 车道 0、x 2.50）
- [x] 过渡期间不判定障碍（过渡保护 = `max(0.5s, 转镜 + 登场 + 0.15s)`：3D→2D 1.95s（2026-12-16 登场缩短后）/ 2D→3D 1.25s，不是受击无敌）。（`dimensionManager.test.ts` 锁定保护覆盖 `rotate + entrance + 0.15s`；`PlayerController` 用 `obstacleChecksEnabled` 跳过 hazard / lethal，坠落仍结算）
- [x] `pnpm typecheck / lint / test / build` 全部通过。（`dimensionManager.test.ts` 9 例、`cameraRig.test.ts` 10 例覆盖阶段时长 / 切点 / 保护窗口 / 两种登场 / 切片裁剪）
- [x] 控制台无 error。（dev P4 冒烟 `exceptions: []`；仅无头 SwiftShader 的 `ReadPixels` 软件渲染 warning，非工程代码；P3 / P3-pillar 回归通过：跳跃 / 落地 / 滑铲 / 撞梁结算 / R 重开 / 立柱「被甩出画面」全部为 true）

**单测**：`dimensionDirector.test.ts`（6：60–90m 区间、边界吸附、单点只触发一次、模式交替、1.5s 预警时刻、固定种子可复现）、`dimensionManager.test.ts`（9：初始 stable、0.85s+1.30s 阶段与切点只触发一次、切回 3D 无转镜 + 1.10s、保护覆盖转镜 + 登场 + 0.15s、切点闪光包络、0.15s x 收束、LaneSystem 联动、reset、速度连续）、`cameraRig.test.ts`（10：3D 追尾位姿与透视矩阵、2D 正交位姿 / 角色 31% / 地面 26%、rotate 中点、3D→2D 登场 16:9 与 4:3、2D→3D 切点不可见与终点 50%、切点连续、切片裁剪、setAspect、reset）。

**本阶段实现说明（供审查）**

- **DimensionDirector**：距上次切换 **60–90m 随机整数**，吸附到下一个 20m 虚拟边界（实际 60/80/100m；P5 换成真实 chunk 边界）；起始 3D、首次切 2D、之后交替；固定种子 `0x7e8`。`secondsUntilSwitch = 剩余距离 ÷ 当前速度`，≤1.5s 时 HUD 预警。
- **DimensionManager**：两段式阶段状态——`phase`（stable / rotate / entrance）、`rotateProgress`（SmoothStep）、`entranceProgress`（SmoothStep，供面板 / 测试）、`entranceTime`（线性 0→1，驱动缓入缓出速度曲线与缓拍锚点）、`cutReached` / `consumeCut`（每次切换只返回一次 true）、`flash`（切点三角包络）；3D→2D 0.85s + 1.30s、2D→3D 无转镜 + 1.10s；保护 `max(0.5s, 转镜 + 登场 + 0.15s)`；2D 下 A/D 失效、x 从切换瞬间位置 0.15s 收束到 0 并锁定；切回 3D 登场结束才开放 A/D；不碰速度钟。
- **CameraRig（本阶段重点）**：单台 `PerspectiveCamera`，3D 追尾位姿 `(0, 4.2, cameraZ − 10)` → 注视 `(0, 1.2, cameraZ + 18)`、FOV 58（2026-12-13 由 52 放宽）；2D 侧视位姿 `(-16, 3, cameraZ + lookAhead)` → 注视 `(0, 3, cameraZ + lookAhead)`、正交半高 6.2（由 5.3 放宽）、`lookAhead` 4.2（由 3.6 调整）。`update(cameraZ, DimensionCameraState)` 按阶段驱动：`rotate` 沿极坐标圆弧旋转并逐元素过渡投影，终点精确 0 / 1；`entrance` 保持切点构图（3D→2D 前视 `edgeLookAhead`、2D→3D 角色身后 `entranceBehind3d = 2.5m`），`cameraZ` 改由 App 传入的缓拍锚点（30% 速度）推进，角色按脚本速度跑。`screenXOf()` 把角色世界坐标投影到屏幕横向，角色纵向出画时返回 null，供 F1 `屏位` 与 smoke 使用。详见 `docs/TECH_DESIGN.md` §5.3。
- **失败慢镜头**：2D 身后约 6m、3D 追尾在角色后 10m；`deathLeadScale = 1.2` 即可在 lead 走满前把角色甩出画面，`player.lead` 与 F1「落后」仍为 7.5m。
- **体素房间**：`TrackView` 地面改 2.5m 厚 Box（宽 30m）+ 程序化棋盘格顶面；`CorridorView` 提供 2030m 长的体素墙（1.9m 方块 × 5 行 × 3 层深度）、深色底板、顶部横梁、近侧低栏、远侧平台、地面边缘霓虹线，全部是表现层几何、不参与碰撞。
- **2D 投影与切片**：`DebugTrack.setProjected2d(true)` 把 A/B/C 三车道的横向障碍在 x 上归中、宽度取车道宽，**2D 碰撞直接使用这套投影**；`CameraRig` 的两个 ±X 裁剪平面只赋给车道装饰材质（虚线 / 速度带 / 边柱 / 边轨），3D 时半宽 4.5m，2D 时 2m。体素墙 / 棋盘地面 / 低栏不挂裁剪平面，侧视仍完整；障碍的 2D 显示由 `DebugTrackView` 的代理层负责（全宽横梁与侧车道障碍在 2D 隐藏真实网格，显示全亮代理）。
- **HUD**：底部中央 `3D 视角 / 2D 视角` 两个标签叠放，徽章在切点切到目标模式；切换前 1.5s 显示琥珀色脉冲「即将切换 2D / 3D」；切点前后 0.10s / 0.15s 全屏青白闪光 + 居中「降维 / 升维」，不做水彩 / 整体变色。
- **F1 换维字段**：`换维`（无 / 转镜 / 登场）、`登场`（0–100%）、`屏位`（角色屏幕横向百分比，不可见 `--`）；`混合` 在切点直接 0 / 1。
- **输入**：2D 下 A/D 被 `DimensionManager.laneInputEnabled` 拦截；W/S/Esc/R 不受影响。
- **dev-only `?startDistance=240`**：仅开发构建生效，用于让第一次真实切换在数秒内发生（发布构建恒为 0，不影响正常从 0 起跑）。重开时仍从该距离起跑，方便反复验证。
- **冒烟脚本顺序调整**：p3 / p3-pillar 在 F1 打开后立即执行，通用 `smoke-scene.png` 改到场景结束后；否则无头软件渲染的截图耗时会先把角色推过 25m 低梁，导致跳跃检查误判。

**已知限制（需审查确认）**

1. 3D→2D 换维总长 1.80s（转镜 0.85s + 登场 0.95s，2026-12-16 登场由 1.30s 缩到 0.95s）、2D→3D 总长 1.10s（无转镜 + 登场 1.10s），`Page.captureScreenshot` 仍可能漏掉中间帧；阶段 / 屏位由 F1 采样与单测验证，**实际动画观感请在浏览器里看一次来回切换**。
2. 3D 追尾用透视、2D 用正交，角色在两种视角的屏幕尺寸/位置不完全一致（3D 追尾角色在下半屏居中，2D 在左侧约 31%）；转镜 + 登场把差异连起来，不是逐像素等比。
3. 体素墙 / 地板是 P4 的临时程序化场景（2030m，P5 由主题化 chunk 替换）；没有参考视频里的树、山、雨与软阴影。
4. 2D 正交下地面顶面收成一条边，车道虚线不可见；速度参照来自体素墙方块的掠过与地面边缘霓虹线。2D 专用风线 / 视差留到 P8。（**2026-12-13 更新**：车道虚线周期加密到 3m 后在地面线上可辨，并已新增 2D 侧视速度线 `SideSpeedLines`；视差仍留到 P8。）
5. 2D 锁中道 + 侧面投影：A/B/C 三车道的横向障碍都显示在中央 2D 道上并参与碰撞，2D 只能靠跳跃 / 滑铲通过，不能变道；侧车道的路面装饰仍被裁掉。P5/P6 校验器要保证**投影后**的 2D chunk 有可通过的跳 / 滑路线。
6. 3D 追尾的右侧现在由 30m 宽棋盘地面填满；更远的上方仍是开放暗部。FOV 58°（2026-12-13 由 52° 放宽）下屏幕边缘有轻微透视拉伸，属中广角特性。
7. **2D 投影与可读性**：A/B/C 三车道的横向障碍都会投影到中央 2D 道（显示 + 碰撞），全宽横梁与侧车道障碍在 2D 显示为全亮代理；断崖是地面顶面上的洞，已在近侧地板侧壁补黑色断面 + 红边。P6 的 ObstacleView 必须沿用这套投影 / 代理规则。
8. **P4 变更摘要（2026-12-12 实测反馈，已落码；①③ 的取值 / 机制已于 2026-12-13 废弃）**：① 恒定前进速度 11 → **10 m/s**（速度感改用固定参考区间 `speedFeelMin/Max`）——**2026-12-13 起改为 11 m/s，`speedFeelMin/Max` 已删除**；② 换维间隔 40–60 → **60–90m**（20m 边界下实际 60/80/100m）；③ **安全预警切换（自动探测）**：以「落地安全窗」取代旧 6m 净空判定，窗长 = `速度 × 保护时长 + 速度 × switchReactionLead(0.6s)`（10 m/s 下 3D→2D≈29.0m / 2D→3D≈18.5m），按目标模式取相关车道（2D 全车道 / 3D 仅全景与中道），覆盖 `gap / low_bar / pillar / iron_frame / guardrail`；候选不安全沿 20m 步长扫描至多 60m，无安全点取「净空最大」best-effort；HUD 预警升级为三态——**2026-12-13 起改为构造保证（切点前 11m 进场段 + 切点后剔除落地窗内障碍），扫描与 best-effort 兜底已删除，HUD 预警回到两态，窗长按 11 m/s 为 31.9m / 20.4m**；**保护期仅跳过 hazard / lethal，断崖坠落与被 world 实体阻挡仍结算**（语义未变）；新增 `src/gameplay/switchSafety.ts` 与单测，`switchSafetyClearance` 由 `switchReactionLead` 取代；④ **3D→2D 过渡柔和化**：转镜 0.55 → 0.85s、登场 1.00 → 1.30s（总 1.55 → 2.15s，保护 1.70 → 2.30s），2D→3D 不变；⑤ 2D 轻障碍（护栏杆 / 细铁架）显示修复（`DebugTrackView` 侧视代理），并清理 `blend2d / fromMode / laneLocked / laneConverged` 等弃用代码。单元测试 / tsc / build / smoke 四场景全绿。

**审查要点**：3D 追尾的机位（角色下方居中、三条车道 / 障碍可读、右侧地面是否够满）是否像参考视频、2D 正交平面是否足够“平”（地面顶面消失、墙体压平）、3D→2D 的 0.85s 转镜 + 1.30s 缓拍登场（镜头 / 跑道中段 30%、两端平滑回速，角色跑到左边缘 6%→31%）与 2D→3D 的无转镜 + 1.10s 从身后 2.5m 追上并居中是否顺滑、切点与结束帧是否有急刹 / 猛加速感、结束是否无缝接回同速、切点闪光 / 降维文字是否过强、60–90m 的切换频率是否合适（2026-12-12 由 40–60 拉长）、2D 锁中道与切回 3D 的操作恢复。

---

### P5 Chunk 系统、回收机制、直线/缓弯赛道、三种风格占位场景

**目标**：无尽赛道数据驱动，直线与缓和弯交替，三种美术风格就位。

**分两段交付与审查**（用户 2026-12-13 确认）：
- **第一段（已提交并推送 `138f29b`）**：chunk 数据管线 + `ChunkSpawner`（含换维排期与安全扫描）+ 中心线缓弯 + 占位外观。
- **第二段（已提交并推送 `6f63431`）**：`ThemeManager` 三主题（现仅纸雕白昼）、路侧元素、远景层、赛道表面细节、2D / 3D 障碍双风格。
- **换维安全 + 速度感一轮（已提交并推送 `6f63431`）**：换维安全改为构造保证（安全扫描删除）、提速 11 m/s、2D 视野放宽、速度感（新增 `SideSpeedLines` + 路面参照加密）；同批含用户反馈 3 项修复与「障碍密度提高」。

**做（第一段，均已完成）**

- [x] `ChunkTypes` / `ChunkValidator` / `ChunkSpawner` / `ChunkRuntime` / `ChunkWorld` / `SafeChunks` / `centerline` / `obstacleGeometry`。
- [x] `src/gameplay/chunks/data/`：`2d/`、`3d/` 两类占位 JSON + `index.ts` 静态清单（JSON 打包进产物，不走网络）；内置安全 / 衔接 chunk 由 `SafeChunks.ts` 提供。
- [x] `ChunkSpawner`：玩家前方约 190m（5–9 个 chunk）、身后 40m 回收（至少留 1 个 chunk）；同模式、不重复上一个 id、入口斜率匹配上一段出口斜率（C1），无匹配时回退衔接 chunk。
- [x] 校验失败：控制台输出**具体字段错误**，回退到内置安全 chunk，游戏不中断。
- [x] **道路中心线与直线 / 缓和弯交替**：`curve`（`dx` / `entrySlope` / `exitSlope`）三次 Hermite；`|dx/dz| ≤ 0.2`、单 chunk 横移 ≤ 6m（已写入 `config.ts`）；2D / safe chunk 禁止 `curve`。
- [x] **路径相对坐标**：`worldX = centerlineX(z) + laneOffset`；渲染、相机、裁剪、风线、碰撞共用一条中心线。
- [x] **渲染与相机**：`ChunkView` 沿中心线生成路面 / 地板侧壁 / 车道虚线 / 速度带 / 边柱 / 边轨，`ObstacleVisual` 负责占位障碍与 2D 代理；`CameraRig` / 裁剪中心 / `SpeedLines` 以中心线为基准。`TrackView` / `CorridorView` 删除。
- [x] **换维排期并入 `ChunkSpawner`**（`DimensionDirector` 删除）：切点吸附真实 chunk 边界且必须落在出口斜率为 0 的直线边界（否则先补衔接 chunk）；落地安全窗用目标模式暂存内容里的障碍列表判定，扫描超限则强制切换（best-effort）。**（本轮已改为构造保证：切点前追加 6.6m 无障碍进场段 + 切点后剔除落地窗内障碍，扫描与 best-effort 已删除，见下方「验收（自测）——本轮」。）**
- [x] 校验器保证：每个 chunk 至少一条可通过路线；2D 投影后的中道路线可通行；chunk 长度 20–40m；出入口净空 3m / 1.5m（2026-12-13 密度提高时由 5m / 2m 压缩）。
- [x] `docs/CHUNK_FORMAT.md` 初稿。
- [x] 调试轨道改为 dev-only `?track=debug`（`ChunkSpawner` 空轨模式）；新增 dev-only `?god=1`（不判定障碍，仅用于浏览器验证）。调试轨道已于 P6 第三段删除，`?god=1` 保留。

**做（第二段，均已完成）**

- [x] ~~`ThemeManager`：霓虹折纸（0–800m）→ 纸雕白昼（800–1600m）→ 水墨宣纸（1600–2400m）→ 循环；0.5s 色彩过渡；材质语言与轮廓结构各不相同~~ **【已废弃：2026-12-17 主题收敛为唯一「纸雕白昼」，主题切换 / 过渡 / 另两套主题全部删除】**
- [x] **路侧场景与远景层**：每个主题 3 类程序化路侧元素，**沿 chunk 中心线 / 路径法向摆放**（绝对 z 每 10m 一槽、左右各一、偏移 10–13m），随 chunk 生成与回收；远景 2–3 层剪影按 `parallax` 系数制造视差与速度感。（现为纸雕白昼 17 类路侧 + 7 类前景 + 6 层远景 + 360m 拼布田野 + 10 朵 3D 纸云，见顶部 2026-12-19 第十六批记录）
- [x] **路侧元素只属于表现层**：不进入碰撞层、不挂裁剪平面；**2D 模式下整体隐藏**（比原计划「靠裁剪平面自然裁掉」更彻底：侧车道装饰完全不参与 2D 画面）；2D 相机在 -X 侧，只看得到 +X 侧远景。
- [x] **赛道表面细节**：按主题做程序化 `DataTexture`（折纸折痕、纸雕拼贴接缝、水墨晕染），贴地 overlay ribbon；车道虚线 / 速度带的 `polygonOffset` 更靠前，保持最高对比度。（现仅保留纸雕拼贴纸贴图）
- [x] **障碍双风格**：3D 维度 = 体积感材质 + 自发光；2D 维度 = 扁平纸片 + 白色描边 + 另一套调色板。

**不做**：全部障碍类型（P5 只放少量占位障碍验证管线）、飞行物、计分。

**验收（自测）——第一段**

- [x] 前方始终有 chunk 覆盖（约 190m / 5–9 个），后方及时回收。（`chunkSpawner.test.ts`：前瞻覆盖 / 回收线）
- [x] 清单全部通过校验；构造时校验一次，不合规的 chunk 报错并跳过。（`chunkValidator.test.ts` + `chunkSpawner.test.ts`）
- [x] 校验器拒绝必死组合、长度越界、未知 type、中道 2D 不可通过、带弯的 2D chunk、斜率 / 横移超限、出入口净空不足。
- [x] 直线段与缓和弯交替出现，衔接处无折角 / 错位（C1 连续）。（`centerline.test.ts` + `chunkSpawner.test.ts`）
- [x] 弯道中角色、相机、车道跟随平滑；3D 相机 yaw 随中心线摆动（冒烟实测 −7.6°..8.5°）。（smoke `p5`）
- [x] 2D 段保持直线，2D 切片中心跟随中心线、不出现侧向漂移。（`cameraRig.test.ts` 新增中心线用例）
- [x] 切点落在直线边界、模式交替、落地安全窗内无相关障碍、`consumeSwitch` 只触发一次、碰撞世界同步。（`chunkSpawner.test.ts`；本轮改为构造保证后，落地窗内**所有**相交障碍都被剔除）
- [x] `npm run typecheck / lint / test / build` 全部通过（14 文件 / 121 用例）；smoke `p5 / p3 / p3-pillar / p4` 与 `smoke-throttle --rate 6` 全部通过、控制台异常 0。

**验收（自测）——第二段（已完成）**

- [x] ~~三主题在 0 / 800 / 1600 / 2400m 切换并循环；材质与轮廓明显不同。（`themeCycle.test.ts`；smoke `p5-theme` …）~~ **【已废弃：2026-12-17 单主题化，`themeCycle.test.ts` → `themeVariant.test.ts`，`p5-theme` 删除】**
- [x] ~~三个主题下画面都不再是纯色空场…~~ **【已废弃：现仅纸雕白昼单主题（17 类路侧 + 7 类前景 + 6 层远景 + 拼布田野 + 纸砖 / 草坪路面）】**
- [x] 2D chunk 与 3D chunk 使用不同的障碍调色板与布局逻辑（不是换皮）。（`obstacleDimension.test.ts`：调色板逐键不同；2D 扁平材质 + 描边、3D 体积感材质无描边；2D 池全部直线、3D 池含缓弯与车道选择式障碍）

**验收（自测）——用户反馈 3 项修复（已完成）**

- [x] 2D 画面不再偏暗：稳定 2D 下天空实测 (51, 80, 176)，远景剪影缩到地平线附近。（截图 `.screenshots/p5-fix/p5-02-2d.png`）
- [x] 3D 下路侧不贴脸：偏移 ≥ 10m，尖塔约占画面高度 28%。（截图 `.screenshots/p5-fix/p5-01-start.png`，3D 画面未受裁剪修正影响）
- [x] 2D 下「没显示却撞上」消失：像素实测 `low_bar@222` 红色横梁 + 白描边（x 800–852 / y 473–494，底边 ≈ 1.0m）、侧车道 `pillar` 代理、中道 `pillar` 真实盒、轻障碍青色 Π 形代理均可见；近侧边柱不再出现。（截图 `.screenshots/p5-2d/`、`.screenshots/p5-2d-2/`）
- [x] `pnpm typecheck / lint / test / build` 全部通过（16 文件 / 132 用例）；smoke `p5`（checks 全 true、异常 0）与 `smoke-throttle --rate 6`（maxSteps 6、异常 0）通过。

**验收（自测）——换维安全构造保证 + 提速 + 2D 视野 + 速度感（已完成，已提交并推送 `6f63431`）**

- [x] 换维前后净空由构造保证：切点前 11m（`switchApproachLead = 1.0s × run.speed`；2026-12-13 密度提高后压缩为 **6.6m / 0.6s**）内无障碍（必要时追加 `switch-approach` 进场段，最多推迟一次），落地窗 `[切点, 切点 + 窗长]` 内相交障碍全部剔除（不区分车道；含 gap / low_bar / pillar / iron_frame / guardrail；贴边不算）；不再有扫描与 best-effort 兜底。（`switchSafety.test.ts` 纯函数 + `chunkSpawner.test.ts` 定案流程用例；生成器与测试共用同一相交判定）
- [x] 落地窗长度按 11 m/s 计：3D→2D ≈ 31.9m → 29.7m（2026-12-13 压缩）→ **21.45m**（2026-12-16 登场缩短后）、2D→3D ≈ 20.4m → **18.2m**；同一种子 `reset(startDistance)` 后 chunk 序列与切点完全可复现（无 `Math.random()`）。
- [x] HUD 换维预警为两态（普通 / 已自动避让），「前方复杂」文案与 `is-complex` 样式已删除；预告提前量 `warnLeadTime` 不变。
- [x] 2D 视野放宽后构图：`ortho 6.2` / `lookAhead 4.2` / `height 3.0`；16:9 下前方可视 15.2m、角色横向约 31%（实测 30.95%）、地面约 26%、角色屏高约 14.5%；3D→2D 登场 6% → 31%，2D→3D `--` → 50% 不变。（截图 `.screenshots/p5-clear/` z 126–182 连续 9 张：上部有侧视速度线且不遮挡角色 / 障碍、落地窗内无障碍；`.screenshots/p5-switch/`）
- [x] 质量门：`pnpm exec tsc --noEmit` 无报错；`pnpm lint` 无输出；`pnpm test` **16 文件 / 154 用例全绿**；`pnpm build` 成功。
- [x] 冒烟：`node scripts/smoke-browser.ts` 的 `p5` / `p4` / `basic` / `p3` / `p3-pillar` 全部 checks 为 true、控制台 `exceptions: []`（restart 0）；`node scripts/smoke-throttle.ts --rate 6` maxSteps 6、无异常。
- [x] 玩法规则未变：跳跃 / 滑铲 / 碰撞 / Stumble / 计分 / 过渡保护语义（只跳过 hazard / lethal，坠落仍结算）不变；障碍间距常量 `clearanceAfterJump` / `clearanceAfterSlide` 未随提速调整。

**验收（自测）——障碍密度提高（已完成，已提交并推送 `6f63431`）**

- [x] 14 个 chunk 内容加密：3D 每 chunk 5 个障碍（车道错位，chunk 内相邻障碍间距约 7m，每条车道仍满足 `clearanceAfterJump` 8m / `clearanceAfterSlide` 6.5m）；2D 每 chunk 4–5 个（所有障碍投影到中道、无法错位，按净距规则排到间距约 8–9m）；chunk 长度 24–40m → 36–40m，全部通过 `ChunkValidator`。
- [x] 净空压缩：`chunk.entryClearance` 5 → 3m、`chunk.exitClearance` 2 → 1.5m；`dimension.switchApproachLead` 1.0 → 0.6s（进场段 11m → 6.6m）、`dimension.switchReactionLead` 0.6 → 0.4s（落地窗 31.9 / 20.4m → 29.7 / 18.2m）；换维间隔 60–90m 未改。
- [x] 质量门：`pnpm exec tsc --noEmit` 无报错；`pnpm lint` 无输出；`pnpm test` 16 文件 / 154 用例全绿；`pnpm build` 成功。
- [x] 冒烟：`p5` / `p4` / `basic` / `p3` / `p3-pillar` 全部 checks 为 true、`exceptions: []`；`smoke-throttle --rate 6` 无异常；2D 连续截图 `.screenshots/density-2d/`（2D 视野内可见前方 2 个障碍）。
- [x] 玩法规则未变：`clearanceAfterJump` / `clearanceAfterSlide` 未改（11 m/s 下腾空约 8.4m、滑铲约 6.6m，再压会连不上动作）。

**单测**：`chunkValidator.test.ts`、`chunkSpawner.test.ts`（含曲线斜率连续性 / C1 衔接，原计划的 `chunkStitching.test.ts` 并入）、`centerline.test.ts`；`switchSafety.test.ts` 改为纯函数模块测试（窗长 / 进场段长度 / 区间相交 / 落地窗内障碍剔除，与生成器共用判定）；`cameraRig.test.ts` 新增中心线、3D 关闭裁剪与**裁剪保留侧**用例；第二段新增 `themeCycle.test.ts`（现为 `themeVariant.test.ts`，含 2D 天空亮度约束）与 `obstacleDimension.test.ts`（含轻障碍 2D 不依赖车道）。

**审查要点（第一段）**：chunk JSON 是否易读易改、赛道连续性与弯道手感、占位外观是否足以验证管线、换维排期并入 `ChunkSpawner` 后的切点选择、调度视距约 190m 是否合适。

**审查要点（第二段，历史记录：原三主题方案已废弃，现仅纸雕白昼单主题）**：三个主题的材质语言与轮廓是否一眼能分开；路侧偏移 10–13m 是否合适（3D 下不再贴脸）；2D 下路侧整体隐藏、只留 +X 侧远景是否合适；远景视差系数（0.15–0.5：越远的层越小）与 240m 周期是否够；路面细节与虚线 / 危险提示的对比度；2D 障碍描边是否够醒目。

**审查要点（3 项修复）**：2D 天空色与远景缩放后的观感；路侧 10–13m 后的疏密；2D 下障碍可见性（代理 + 描边）与边柱被裁掉后速度参照改为车道虚线是否可以接受。

**审查要点（换维安全 + 速度感一轮）**：换维前后各有一段无障碍区（当时 3D→2D 约 11 + 32 = 43m、2D→3D 约 11 + 20 = 31m；**同日「障碍密度提高」一轮已压缩为约 6.6 + 29.7 ≈ 36m / 6.6 + 18.2 ≈ 25m 并加密 chunk 内容**），间隔仍 60–90m，**赛道障碍密度明显下降、节奏更宽松**是否可接受（如需保持密度可后续调小 `dimension.minInterval` / `maxInterval`）；11 m/s 的提速手感；2D 视野放宽后前方可视 15.2m 与角色屏高 14.5% 是否合适；3D FOV 58° 的边缘拉伸；2D 侧视速度线（y ∈ [6, 8.6]）强度是否合适、是否遮挡；车道虚线 3m / 速度带 4m 加密后的观感。

**审查要点（障碍密度提高）**：3D 每 chunk 5 个障碍（相邻约 7m、靠车道错位）是否过密、是否还留有反应时间；2D 每 chunk 4–5 个（相邻约 8–9m）下连续跳 / 滑是否连得上；出入口净空 3m / 1.5m 压缩后 chunk 衔接处是否突兀；换维进场段 6.6m + 落地窗 29.7 / 18.2m 压缩后，3D→2D 与 2D→3D 的落地是否仍有足够反应时间；换维间隔 60–90m 未改下的整体节奏。

---

### P6 障碍、飞行物、金币、星星、计分、难度导演

**目标**：玩法内容全部到位。

**分三段交付与审查**（用户 2026-12-13 确认）：

- **第一段（已提交）**：12 类障碍（10 类固定 + 保留 `iron_frame` / `guardrail`）的判定 / 行为 / 外观 / chunk 内容 / 校验器 + 无头求解。
- **第二段（已提交）**：3 类飞行物 + 金币 / 星星 + `ScoreManager` + HUD 扩展。
- **第三段（已提交 `94a6bd4`，未推送）**：`DifficultyDirector` + 主题变体 + 喘息段 + 删除调试轨道与相关冒烟场景 + 文档定稿。

**做**

- [x] 10 类固定障碍：`gap / low_bar / pillar / spike / laser_gate / saw / crumble / phase_wall / jump_pad / moving_block`（行为、判定盒、视觉轮廓、红色危险提示）；另保留 `iron_frame` / `guardrail` 两种轻障碍（用户 2026-12-13 确认）。
  - [x] **`low_bar` 判定（P3 已定稿，P6 参数化）**：站立 / 滑铲失败 / 跳跃中撞上 → **直接失败**；只有完整滑铲通过或干净跳过（整体高于梁顶）可以通过，不存在「越过一半 → 绊倒减速」的分支。梁下沿高度、深度等参数用 chunk JSON 配置并实测；2D / 3D 解法在 `docs/CHUNK_FORMAT.md` 写明。
  - [x] **实体类撞上即失败**：`pillar` / `phase_wall` / `moving_block` 是实体 + hazard，接触即「被甩出画面」（用户 2026-12-13 确认，与 P3 立柱一致）；其余轻障碍触发 Stumble。
- [x] 飞行物：`missile_low / missile_high`（**2026-12-19 第十一批按用户要求移除陨石；2026-12-20 第二十批按用户截图改为三种发射高度 `missile_slide / missile_run / missile_jump`：滑铲高度只能跳、正常奔跑高度滑铲 / 跳跃都能躲、第一次跳跃高度不要起跳**）；`ProjectileSpawner` 对象池、前方 35–50m 生成、弹速 20–28 m/s、**≥1.4s 红色激光 / 准星预警**、只在安全 chunk 内生成且不与固定障碍重叠成必死组合；**2026-12-19 第十八批起碰撞走致命层 `projectileHazards`：碰到即失败死亡（`hitProjectile` → 结算「被导弹击中」），不触发 Stumble（原「只 Stumble / 恢复期连续受击」作废）**；2D 下投影到中道。
- [x] 拾取物：金币（+10 × 倍率，直线/弧线/车道引导线）、星星（+50 × 倍率；每 5 颗倍率 +0.5，最高 5.0×）。程序化生成（用户 2026-12-14 选择），不写进 chunk JSON。
- [x] `ScoreManager`（纯类，可单测）：距离分 1 分/m × 倍率；总分只增不减。
- [x] `DifficultyDirector`：按距离返回难度阶段与障碍密度上限（速度不变）；每 500m 至少一段喘息段。**密度按已批准密度重新定档**（用户 2026-12-13：0–500m ≤6、500–1500m ≤9、1500–2500m ≤12、2500m 后封顶 13 组/100m；原「1–2 → 2–3 → 3–5 → 封顶 5 组/100m」作废）。落地方式（用户 2026-12-14 重做后选定）：内容阶梯（chunk JSON 每个障碍标 `stage`，阶段 s 只放出 `stage ≤ s` 的障碍）+ 严格滑窗兜底。
- [x] 主题专属变体：同一障碍类型在不同主题下的外观与参数变体（不新增判定类型）；范围 = 外观 + 少量参数（激光周期、崩塌平台长度）（用户 2026-12-13 确认；2026-12-14 选定「外观 + 参数都做」；**2026-12-17 起只有纸雕白昼一套：激光 3.0s / 崩塌 7.2m**）。
- [x] 喘息段：35m 无障碍直线，排在 500m 整数倍之后最近的 chunk 边界（500、1000、1500m…）；起点段算第 0 段。
- [x] 删除 P3 临时调试轨道（`debugTrack.ts` / `DebugTrackView.ts` / `?track=debug` / `ChunkSpawner` 空轨模式）与冒烟场景 p3 / p3-pillar / p4-2d；p4 改跑正式轨道；新增冒烟场景 p6c。
- [x] 障碍参数分两类，避免以后放错地方：**可变参数**作为 chunk JSON 字段（数据驱动），默认值以附录 A 为准——`saw`（`pivotHeight` 4.2 / `armLength` 3.2 / **`amplitudeDeg` 45** / `period` 2.4 / `bladeRadius` 0.35）、`moving_block`（`variant: low | high`，`high` 为下沿 1.1m 的悬空块，**不新增类型**）；**需求写死的固定值**放 `config.ts`——`jump_pad` 弹射高度 4m（附录 A17）、`crumble` 0.6s 坠落 / 3s 恢复（附录 A17）。
- [x] 同步更新 `docs/CHUNK_FORMAT.md`：补齐上述 chunk 字段，并为每个类型写明 2D / 3D 解法（`saw` 的 2D 解法按附录 A5 写「等锯片摆到左右高点时滑铲通过」，不要写成任意时点都能过）。
- [x] HUD 扩展：总分、倍率、金币/星星计数。

**不做**：主菜单/结算/设置界面、音效、角色外观。

**验收（自测）**

- [x] 固定障碍逐条验证（类型表前 10 行 + 2 类保留轻障碍）：2D 解法与 3D 解法均成立（`obstacles.test.ts` 逐类型求解 + 真实控制器回放）；low_bar 撞上即失败（跳跃中撞上同样失败），轻障碍触发 Stumble，恢复期再次命中轻障碍 → 连续受击失败，实体类撞上即失败，gap / crumble 坠落。
- [x] 飞行物 3 行：滑铲高度导弹只能跳跃、正常奔跑高度导弹滑铲或跳跃都能躲、第一次跳跃高度导弹不要起跳（2026-12-20 第二十批按用户截图调整，替代原低空 / 高空两种高度；原 2026-12-14「滑铲或跳跃都能躲」作废）；飞行物预警均 ≥1.4s（2026-12-16 提高）；陨石已于 2026-12-19 第十一批按用户要求移除。
- [x] 同一障碍只触发一次（含摆锤锯等动态障碍）；速度未恢复时再次命中轻障碍 → 连续受击失败（P3 已实装，P6 第一段补上动态障碍的按 id 判定）。
- [x] 金币 / 星星 / 距离计分正确；每 5 星倍率 +0.5，最高 5.0×；撞击不扣分、不清倍率。
- [x] 障碍密度不超过重新定档的上限，2500m 后不再增加；后期靠组合复杂度提升（`difficulty.test.ts`：多种子 0–3500m 上任意 100m 窗口不超上限、曲线逐阶段上升且至少用上上限的六成；实测曲线 4.2 / 6.7 / 7.7 / 8.7 与「实际密度低于上限的结构性原因」见 `docs/BALANCE.md` §12.3）。
- [x] 任何 chunk 都不存在必死组合（规则校验 + 无头求解 / 真实控制器回放双重验证；抽稀后的 chunk 与纸雕白昼主题变体也逐个求解）。

**单测**：`obstacles.test.ts`、`chunkSolver.test.ts`（第一段）；`score.test.ts`、`projectiles.test.ts`、`pickups.test.ts`、`projectileView.test.ts`（第二段）；`difficulty.test.ts`（第三段）；`chunkView.test.ts`（2026-12-17 槽位复用修复）。

**审查要点（第一段）**：12 类障碍的可读性（致命 = 红 / 橙 / 品红，轻障碍 = 黄 / 青绿；2D 代理能否一眼认出类型）、摆锤锯与激光的节奏、崩塌平台「踩上立刻跳」是否来得及、弹跳板落点、2D 下各类型的代理是否与碰撞一致。

**审查要点（第二段）**：飞行物预警是否一眼能看懂（3D 与弹体同高的红色激光射线 + 红点 / 落点圈；2D 切片内侧面的红色条带 + 独立红线 + 红点，射到角色身上）、1.4s 预警够不够反应、三种躲法是否顺手、飞行物与固定障碍的间距是否合理、金币 / 星星的排法是否在引导正确的动作（弧线引导起跳、滑铲线引导滑铲、变道线引导变道）、HUD 总分 / 倍率 / 计数的位置与可读性。

**审查要点（第三段，历史记录）**：前 500m 是否明显更简单（只出立柱 / 护栏杆 / 地刺 / 细铁架 / 低梁 / 断崖，3 个一组）、500m 之后新类型（激光 / 移动块 / 相位墙 / 弹跳板 / 崩塌）和 1500m 之后摆锤锯的出现节奏、阶段 2 / 3 的「留一格的两道墙」是否看得清留的是哪一格、连续变道是否来得及、喘息段（35m 无障碍）出现的位置是否自然、~~三个主题的障碍配色是否都读得出来（纸雕 / 水墨的 2D 代理是否仍是深色填充 + 白描边）、纸雕 3.0s / 水墨 2.0s 的激光与 7.2m / 7.8m 的崩塌平台手感差异~~（现仅纸雕白昼单主题：激光 3.0s / 崩塌 7.2m；2D 代理为墨黑 + 警示色，致命玫红 + 奶油白厚描边 + 贴地警示带，见第十九 / 二十一批）、**实测密度 4.2 / 6.7 / 7.7 / 8.7（上限 6 / 9 / 12 / 13）是否可接受**（要更密就得加到每 chunk 10–12 个或拉长换维间隔）。

---

### P7 主菜单、HUD、结算、设置、存档（原「外观选择」已随单外观移除）

**目标**：完整游戏流程与界面。

**做**

- `StateMachine`：Boot → Menu → HowTo / Settings → Playing → Paused → Results（2026-12-18 单外观后移除 `Appearance` 状态）。
- 界面：加载页、主菜单（开始跑 / 操作说明 / 设置）、操作说明、设置（主音量 / 屏幕震动 / 减少动态效果）、暂停（P2 已有 Esc 最小暂停，P7 接入 StateMachine 并补齐 继续 / 重开 / 设置 / 返回主菜单）、结算（本轮距离、金币、星星、最高倍率、总分、历史最高分、历史最远距离；重试 / 主菜单）。~~外观选择（三张皮肤卡，展示外形、配色、出场动画，不显示数值条）~~ **已于 2026-12-18 删除**。
- HUD 全字段：~~顶部中央总分、左上距离、右上倍率、左下金币/星星、底部中央维度徽章 + 下次切换倒计时 + 速度。~~ → 2026-12-19 第十五～十七批改为极简 HUD：左上单张卡片（总分 + 金币 / 星星 + 距离 / 速度，不显示倍率）+ 底部中央维度徽章 + 下次切换倒计时 + 换维预警横幅（画面下方中部）。
- `SaveStore`：localStorage `dimension-parkour.save.v1`（历史最高分、历史最远距离、累计金币、外观、设置）；版本不匹配时安全迁移或重置，绝不崩溃。
- 外观：2026-12-18 起只保留棱镜（Prism）；原重锚（Anchor）/ 幽狐（Wisp）已删除，GLB 走 `AssetLoader`（GLTFLoader + `SkeletonUtils.clone`），加载失败用程序化角色兜底。
- `appearances.json` 数据驱动外观（现只含配色与模型路径）。
- 累计金币仅用于展示（附录 A8）；唯一外观棱镜默认解锁，主菜单摘要展示「当前外观 棱镜 · Prism」。
- `docs/ASSET_PIPELINE.md` 初稿：Blender 建模 / 绑定 / 导出流程、`.glb` 入包规范（1 unit = 1m、原点在脚底、面朝 +Z、不导出 root motion）、素材来源与许可登记表。

**不做**：音效、后期特效、性能优化。

**验收（自测）——2026-12-17 已全部自测通过，等待用户审查（2026-12-18 已按单外观更新）**

- [x] 加载页 → 主菜单 → 开始跑 → 暂停 → 结算 → 重开 / 主菜单，流程闭环无卡死。（冒烟 `--scenario p7`：`stateCoverage` = menu / settings / howto / playing / paused / results 全经过，16 项 checks 全 true（含 `menuNoAppearanceEntry`）、控制台异常 0）
- [x] 暂停时速度与计时停止；Esc 继续。（`pauseFreezesWorld`：暂停后等 0.5s 距离差 < 0.05m；`pauseVisible`；暂停内打开设置显示「返回暂停菜单」）
- [x] 结算字段齐全；R 在结算界面重开本轮。（`resultsFieldsComplete`：本轮距离 / 总分 / 金币 / 星星 / 最高倍率 / 历史最高分 / 历史最远距离；`retryResetsDistance`）
- [x] 刷新后历史最高分 / 最远距离 / 累计金币 / 外观 / 设置全部恢复。（`saveHasAllKeys` + `reloadRestores`：外观 prism、音量 0.42、震动关、减少动态开）
- [x] 存档版本不匹配时安全迁移或重置，不崩溃。（`save.test.ts` 10 用例：损坏 JSON / 字段非法 / v0 迁移 / 未知版本重置 / 存储抛错 / null storage）
- [x] 唯一外观棱镜的碰撞体、速度、跳跃、二段跳、滑铲、变道与其他表现严格分离（单测断言共用同一份 config）。（`appearanceParity.test.ts` 6 用例：字段固定 / 旧 id 回退 / 单外观目录 / 程序化模型 / 180 步真实控制器轨迹逐位一致）
- [x] 全部界面文案为中文。（唯一来源 `src/ui/texts.ts`；外观中文名 / 英文代号来自 `appearances.json`）
- 质量门：`pnpm typecheck` / `pnpm lint` 干净；`pnpm test` **27 文件 / 303 用例全绿**；`pnpm build` 成功；`node scripts/check-assets.ts` 1 个 GLB（prism）通过；冒烟 `p7` / `basic` / `p4` / `p5` / `p6` / `p6b` / `p6c` 全部通过、无异常。

**单测**：`save.test.ts`（读写、损坏数据、版本迁移）、`appearanceParity.test.ts`、`stateMachine.test.ts`。

**审查要点**：界面布局与文案、存档行为。

**补充（2026-12-17 落码）**：
- 状态机与界面显隐规则见 `docs/TECH_DESIGN.md` §3.3–§3.5，存档字段见 `docs/BALANCE.md` §13，资产规范与流程见 `docs/ASSET_PIPELINE.md`。
- 新增 dev-only 入口：`?skipMenu=1`（加载后直接开局，旧冒烟场景 p4/p5/p6/p6b/p6c 用）、`window.__app.uiState`（只读状态快照）、`window.__app.forceFailForSmoke()`（触发一次正常失败结算路径）；发布构建均剔除。
- 冒烟新增 `--scenario p7`：`node scripts/smoke-browser.ts --scenario p7 --wait 1500 --out .screenshots/p7`（不加 `?god=1`、不跳过主菜单）。

---

### P8 音效、视觉润色、性能优化、完整自测与文档

**目标**：可交付版本 + 全套文档 + 验收清单。

**做**

- `AudioManager`：WebAudio 合成 14 种音效（按钮、跳跃、二段跳、落地、滑铲、变道、切换 2D/3D、金币、星星、受击、速度恢复、导弹预警、失败、主题切换——注：主题已单主题化，末项可改为换维 / 喘息提示音；陨石预警已随陨石移除）；首次用户交互后初始化 AudioContext；受击与速度恢复音效区分；暂停 / 切后台时挂起或静音，恢复后继续。
- 程序化动画：跳跃拉伸 1.08、落地压缩 0.88、跑动左右摆动 3°、滑铲前倾压低。
- 受击反馈：闪白 / 红色轮廓闪烁 0.25s、镜头轻震、HUD 速度条下降后回弹。
- 速度感完整化：在近景风线基础上，增加风线密度 / 长度、动态模糊与速度音效，让恒定 11 m/s（2026-12-13 起；此前为 10 m/s）的速度感在听感与画面同时可辨。
- 「减少动态效果」开关：关闭色差脉冲、镜头晃动、动态模糊、速度风线脉冲；FOV 变化收敛。
- 性能：draw call < 150、三角面 < 100k、像素比 ≤ 2、1080p 中端集显 ≥ 55 FPS；对象池与几何合并，避免 GC 抖动。
- 完整自测：headless 3000m 模拟（`tests/sim/`）+ 浏览器实跑 ≥3000m（dev-only `?autopilot=1` 辅助），发现问题并修复。
- 文档定稿：`README.md`、`docs/GDD.md`、`docs/TECH_DESIGN.md`、`docs/ASSET_PIPELINE.md`、`docs/CHUNK_FORMAT.md`、`docs/BALANCE.md`、`docs/ACCEPTANCE.md`。

**验收（自测）—— 2026-12-28 P8 已完成并自测通过，等待用户审查**

- [x] 需求第 13 节验收清单逐项打勾，并写入 `docs/ACCEPTANCE.md`。（见 `docs/ACCEPTANCE.md`：功能 / 画面 / 音频 / 性能 / 自测 / 许可逐项打勾并附证据）
- [x] 连续跑 ≥3000m 无报错、无内存持续增长、无必死组合。（无头模拟：种子 20261228 / 20261229 ≥3000m 无死亡、无受击、无规划失败；另有 12 个种子扫描均无异常；`scripts/sim-run.ts` 输出堆内存增量；浏览器 `--scenario p8` 实跑 3015–3077m / 换维 22 次 / 自动驾驶 132–139 规划 0 失败 / 0 异常；渲染中位 121–128 draw / 74.5–77.5k 三角面，飞行物预警瞬态峰值 164–172）
- [x] DevTools Network 无任何外链请求。（`p8` 用 `performance.getEntriesByType('resource')` 校验非本机来源请求数为 0；`p7` 无异常；运行时零网络请求设计不变）
- [x] `pnpm typecheck / lint / test / build` 全部通过，`pnpm preview` 可正常游玩。（typecheck / lint 干净；test 35 文件 / 354 用例全绿；build 成功；preview 由用户实机确认）
- [x] 第三方素材与许可登记完整（若使用 CC-BY，已在 README 与 `docs/ASSET_PIPELINE.md` 署名）。（当前全部素材为 CC0 1.0，见 `public/audio/CREDITS.txt`；无 CC-BY 素材；模型为项目自有程序化生成）

**审查要点**：整体手感与观感、性能数据、文档完整度。

---

## 附录 A 假设与待确认登记

> 以下为需求文档未明确或存在冲突之处。已确认项标注「已确认」，其余按「最简单可行」取默认值，**不阻塞施工**；你若否定某条，我会在当前阶段修正并同步 `README.md` 的「假设」一节。

| 编号 | 事项                                       | 当前处理                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 状态                 |
| ---- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| A1   | 重力加速度未给出                           | 由「初速 11.5 m/s、最高约 2.2m」反推 `g = v²/(2h) ≈ 30 m/s²`，写入 `config.ts` 与 `docs/BALANCE.md`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | 默认                 |
| A2   | 2D 模式下的「必须变道」障碍                | 依据「中心车道必须有 2D 可通过的跳/滑路线」，2D chunk 的中央车道**禁止**高柱与整道封死的实体墙；高柱只出现在 3D chunk                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | 默认（由需求推导）   |
| A3   | 实体相位墙如何通过                         | 墙分**下带**（0–1.1m，必须跳过）与**上带**（1.1–3.5m，必须滑铲）两种；3D 下品红墙还可只占 1–2 条车道用变道绕                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | **已确认**           |
| A4   | 飞行物 1.2s 预警与 35–45m / 20–28 m/s 冲突 | 预警先行 + 弹速自适应：生成距离 = `clamp((弹速 + 玩家速度) × 1.2, 35, 45)`，超出 45m 时把弹速压回 20–23.5 m/s（仍在 20–28 区间内），保证 ≥1.2s 预警                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | **已确认**           |
| A5   | `saw` / `moving_block` 具体几何            | **saw**：摆动平面为**沿前进方向的 Z-Y 平面**（2D 侧视里表现为屏幕左右摆动），支点高 4.2m、臂长 3.2m、**摆幅 ±45°**、周期 2.4s、**锯片半径 0.35m**（以上全部作为 chunk JSON 字段写入 `docs/CHUNK_FORMAT.md`；锯片最低点 0.65m，不扫地面）；2D 解法 = **等锯片摆到左右高点时滑铲通过**（站姿无法通过）；3D 解法 = 变道离开中道避开摆动平面，或看节奏滑铲。**moving_block**：默认 1.1m 实体块（可跳）；`moving_block_high` 为**下沿 1.1m 的悬空块**（只能滑铲），作为 `moving_block` 的 `variant`，**不新增第 11 种类型**。**2026-12-13 定案：摆幅 ±50° → ±45°**（用户确认）——±50° 时锯片在高点下沿 1.793m，只比站立高度 1.8m 低 7mm，等于站立也能过，与「站姿无法通过」矛盾；±45° 时高点下沿 1.587m（站立余量 0.21m、滑铲余量 0.69m），最低点 0.65m，最高点 2.287m（二段跳 3.80m 可越过，作为与相位无关的兜底解法）；判定盒取圆盘内接正方形；数值与校验规则记录在 `docs/BALANCE.md` §9 | **已确认**           |
| A6   | `low_bar` / `laser_gate` 高度              | low_bar 梁下沿 `y = 1.0m`（净高 1.0m）；laser_gate 光束位于 `y ∈ [1.0, 1.2]`，滑铲（0.9m）可通过                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 默认                 |
| A7   | 「主题专属障碍」                           | 同一障碍类型的外观与参数变体，**不新增判定类型**；2026-12-17 起只有「纸雕白昼」一套参数（周期激光 3.0s / 崩塌平台 7.2m）                                                                                                                                                                                                                                                                                                                                                                                               | 默认（现单主题）     |
| A8   | 外观是否需要解锁                           | 2026-12-18 起只保留唯一外观「棱镜 · Prism」（默认解锁，原重锚 / 幽狐已删），累计金币仅用于展示                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | **已确认**           |
| A9   | 单 HTML 兜底                               | **不产出单 HTML**；按 **Vite 静态站点**交付，部署到你自己的云服务器（`base: './'`，可直接放到任意子路径）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | **已确认**           |
| A10  | `game-asset-forge`                         | 该工具是**其他工作区的 skill**，本项目**不使用**；`docs/ASSET_PIPELINE.md` 只覆盖 Blender 与外部素材，不留占位                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | **已关闭**           |
| A11  | 依赖版本                                   | 见附录 C：**Node v26.14.0 LTS** + 全最新依赖，TypeScript 固定 `~6.0.3`（TS 7 与 typescript-eslint 不兼容）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | **已确认**           |
| A12  | 2D 投影 / 切片                             | 2D 下 A/B/C 三车道的横向障碍都投影到中央道（碰撞与显示共用）；路面装饰用材质级 localClipping 保留 `x ∈ [-2, 2]`（体素墙 / 棋盘地面 / 低栏已被 P5 `ChunkView` + 纸雕白昼场景取代）                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 默认                 |
| A13  | 2D 正交视野大小                            | 需求只给了相机位置与朝向，未给视野；P4 第三次复审取 3D 追尾 `FOV 52° / 后方 10m / 高 4.2m`、2D `ortho 5.3 / 距离 16 / lookAhead 3.6`（角色约 32%、地面约 22%）；**2026-12-13 放宽为 3D 追尾 `FOV 58°`、2D `ortho 6.2 / 距离 16 / lookAhead 4.2`**（角色约 31%、屏高约 14.5%、地面约 26%，16:9 下前方可视约 15.2m），记录到 `docs/BALANCE.md` §4 | P4 取值，2026-12-13 放宽（已随 `6f63431` 审查通过） |
| A14  | 「每 350–500m」的基准                      | 已被用户 2026-12-09 改为 **每 60–90m**（20m 边界下实际 60/80/100m）；指距上一次切换的距离，切换点吸附到下一个 chunk 边界                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 已改                 |
| A15  | 失败判定阈值                               | 脚下无地面且 `y < -1.5m` 判定坠落失败，随后 1 秒内进入结算                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | 默认                 |
| A16  | 受击保护范围                               | **无无敌窗口**：同一轻障碍只在进入时触发一次；速度未恢复时再次进入另一个轻障碍，直接判「连续受击」失败                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 用户 2026-12-07 修订 |
| A17  | `jump_pad`                                 | 固定弹射到 4m 高，初速由 `g` 反推；`crumble` 踩上 0.6s 后坠落、3s 后恢复                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 默认                 |
| A18  | 喘息段                                     | 每 500m 至少一个 30–40m 的无障碍 chunk                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 默认                 |

---

## 附录 B 已发现的规则冲突与处理

| 编号 | 冲突                                                                                                                                                                                                | 处理                                                                                       |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| B1   | 飞行物「1.2s 预警」与「35–45m 生成 + 20–28 m/s」数学上不可同时成立（11 m/s 玩家 + 28 m/s 导弹，45m 仅约 1.15s；提速前按 10 m/s 约 1.18s）                                              | 采用 A4（预警先行 + 弹速自适应）                                                           |
| B2   | 相位墙在实体维度没有给出解法，而 2D 只能跳/滑                                                                                                                                                       | 采用 A3（下带 / 上带）                                                                     |
| B3   | 类型表写「高柱必须切 3D 变道」，但 2D 没有变道                                                                                                                                                      | 采用 A2（2D 中道禁止高柱）                                                                 |
| B4   | TypeScript 7 与 typescript-eslint 8.74 的 peer 范围（`<6.1.0`）不兼容；且 TS 7.0.2 已不再暴露编译器 JS API（`exports` 仅 `.` → `lib/version.cjs` 与 `./unstable/*`），typescript-eslint 无法解析 TS | TypeScript 固定 `~6.0.3`（能配合 lint 的最新版）；canary 8.74.1-alpha.11 同样要求 `<6.1.0` |
| B5   | vitest 5 的 engines（`^22.12 \|\| ^24 \|\| >=26`）不包含**升级前**的 Node 25.9.0                                                                                                                    | 已确认升级 Node 到 **v26.14.0 LTS**，从而可以使用 vitest 5.1.2（无需降到 4.x）             |

---

## 附录 C 依赖版本矩阵

前提：**Node v26.14.0 LTS**（见 §1.1）。除 TypeScript 外全部使用当前最新版本。

| 包                       | 版本       | 类型   | 说明                                                                               |
| ------------------------ | ---------- | ------ | ---------------------------------------------------------------------------------- |
| `three`                  | `^0.187.0` | 运行时 | 唯一运行时依赖                                                                     |
| `@types/three`           | `^0.187.0` | 开发   | three 的类型声明                                                                   |
| `vite`                   | `^8.4.1`   | 开发   | Node `^20.19 \|\| >=22.12`                                                         |
| `typescript`             | `~6.0.3`   | 开发   | **唯一不取最新版**：TS 7 无编译器 JS API，typescript-eslint 要求 `<6.1.0`（见 B4） |
| `vitest`                 | `^5.1.2`   | 开发   | engines `^22.12 \|\| ^24 \|\| >=26`，需 Node 26（见 B5）                           |
| `eslint`                 | `^10.16.0` | 开发   | flat config                                                                        |
| `typescript-eslint`      | `^8.74.0`  | 开发   | 类型感知规则；peer 支持 eslint `^10`                                               |
| `prettier`               | `^3.10.2`  | 开发   | 格式化                                                                             |
| `eslint-config-prettier` | `^10.1.9`  | 开发   | 关闭与 Prettier 冲突的规则                                                         |
| `@types/node`            | `^26.6.11` | 开发   | vite / vitest 配置与 `scripts/` 的类型                                             |

包管理器：pnpm `11.20.0`（已装；最新为 `12.26.0`，可选升级，不影响本项目）。

### 工具链版本（已核实，2026-12-06）

| 工具            | 版本              | 位置 / 说明                                                                                |
| --------------- | ----------------- | ------------------------------------------------------------------------------------------ |
| Node.js         | **v26.14.0 LTS**  | `D:\Develop\Tools\Node.js\node.exe`（PATH 排第一）                                         |
| pnpm            | 11.20.0           | 全局 npm（`C:\Users\luck\AppData\Roaming\npm`）；最新 12.26.0，可选升级                    |
| git             | 2.52.0            | —                                                                                          |
| Blender         | **5.3.0**         | `D:\Tools\Blender\blender-5.3.0-windows-x64\blender.exe`（绿色目录）                       |
| uv / uvx        | **0.13.13**       | `D:\Develop\Tools\uv\`（已写入用户 PATH）；旧 0.12.9 副本已清理                            |
| mcp-for-blender | **2.2.4（固定）** | Add-on 已装到 Blender 5.3；需在 Blender 点 Start MCP Server（端口 9876）后 MCP 工具才可用  |
| Chrome          | —                 | `C:\Program Files\Google\Chrome\Application\chrome.exe`（`scripts/smoke-*.ts` 无头验证用） |

不引入：物理引擎、React / Vue、任何 UI 框架、任何运行时网络请求、任何外链资源。

# 项目文件规范（FILE_STRUCTURE）

> 《折界跑酷 / Dimension Dash》的目录结构、模块职责与编码约定。
> 需求文档要求「完整源码按《项目文件规范.md》组织」，本文件即该规范（P1 落盘，后续阶段如需调整须同步更新本文件）。
> 仓库根目录即当前工作目录（`d:\VibeCoding\折界跑酷`），`package.json` 的 `name` 为 `dimension-parkour`。
> 目录树中 `# Pn` 表示该文件/目录在第 n 阶段引入（阶段定义见 `docs/PHASES.md`）。

---

## 1. 目录树

```text
dimension-parkour/
├─ index.html                          # P1 入口 HTML：#app（画布容器）+ #ui-root（DOM 覆盖层）
├─ package.json                        # P1 name=dimension-parkour；scripts 是唯一命令入口
├─ pnpm-lock.yaml                      # P1 锁定依赖
├─ tsconfig.json                       # P1 应用代码的严格模式配置
├─ tsconfig.node.json                  # P1 vite / vitest / eslint 配置与 scripts/ 的类型环境
├─ vite.config.ts                      # P1 base='./'，构建目标与分包
├─ vitest.config.ts                    # P1 node 环境，include tests/**
├─ eslint.config.js                    # P1 flat config（typescript-eslint + 关闭 Prettier 冲突规则）
├─ .prettierrc.json                    # P1
├─ .prettierignore                     # P1
├─ .editorconfig                       # P1
├─ .gitignore                          # P1
├─ README.md                           # P1 骨架 → P8 完整（简介/操作/命令/目录/完成度/假设/第三方素材与许可）
│
├─ docs/                               # 文档（不参与构建）
│  ├─ PHASES.md                        # P1 阶段拆分与验收门禁
│  ├─ FILE_STRUCTURE.md                # P1 本文件
│  ├─ GDD.md                           # P8 游戏设计文档
│  ├─ TECH_DESIGN.md                   # P4 起增量维护：架构、状态机、碰撞层、chunk 系统、计分、关键取舍
│  ├─ CHUNK_FORMAT.md                  # P5 初稿 / P6 定稿：chunk JSON 字段说明与完整示例
│  ├─ BALANCE.md                       # P2 起增量维护：速度、受击、密度、飞行物、计分调参记录
│  ├─ ASSET_PIPELINE.md                # P7 起：Blender / 外部素材从源文件到入包流程 + 来源许可登记表
│  └─ ACCEPTANCE.md                    # P8 需求第 13 节验收清单逐项自测结果
│
├─ public/                             # 静态资源（原样拷贝进 dist/）
│  ├─ favicon.svg                      # P1
│  ├─ audio/                           # 第二十五批：CC0 音频素材
│  │  ├─ CREDITS.txt                   # 来源与许可（全部 CC0 1.0）：BGM Juhani Junkala；SFX SaturaLabs / Joth / Kenney Interface·Impact·Digital·UI + 跳跃 Aeva《Plumber Jump》
│  │  ├─ bgm/                          # title-screen.mp3（菜单循环 294KB）、level1.mp3（游戏循环 80.4s / 1.6MB）
│  │  └─ sfx/                          # 20 个短音效（ogg/wav，6–18KB）：jump / double-jump / jump-pad / land / slide / lane / coin / star / gem / shield / shield-break / magnet / stumble / hit / missile-warn / dimension-warn / dimension-switch / click / start / record
│  └─ assets/models/                   # P7 角色 GLB（运行时唯一外部资产目录，需入库）：prism.glb（2026-12-18 起只保留棱镜；anchor.glb / wisp.glb 已删；2026-12-19 v8 美术升级：象牙白折纸机能开襟夹克 + 深靛蓝拼袖束脚裤 + 动漫风杏眼人脸 + 层次长发 + UV + 28 张内嵌程序化 PBR 贴图（7 材质 × 4）；当前 12 个带关节枢轴节点（v13 已移除 4 段披帛，含 prism_foot_l/r 踝关节），14292 三角面 / 高 1.88m / 约 1.74MB；由 art-source 脚本生成，scripts/check-assets.ts 校验含 UV / 贴图内嵌）
│
├─ art-source/                         # 美术源文件（不入包，需入库）
│  └─ blender/
│     ├─ build_characters.py           # P7–v14 棱镜外观的建模 / 贴图装配 / 导出脚本（Blender 5.3，只导出 prism）：人体平滑放样 / 开襟壳面 open_loft / 头发棱片 / 面部细节面片 card / 手指 / 服装 / 运动鞋（全部带 UV）+ 12 个关节枢轴对象（torso / head / arm×2 / forearm×2 / leg×2 / shin×2 / foot×2；v13 已删除 ribbon×4 披帛）+ 水平居中贴地 + 建带贴图节点树 → `blender --background --python` 或 Blender MCP 生成 public/assets/models/prism.glb
│     └─ prism_textures.py             # v6–v8 程序化贴图（Blender 自带 numpy）：7 材质（primary 深靛蓝机能布 / secondary 象牙白折纸布 / front / back / skin / hair / eye 面部图集）× baseColor 1024² / emissive 1024² / ORM 512² / normal 512² JPEG，无缝平铺 + 面部细节图集；由 build_characters.py 调用并在导出后清理临时文件
│
├─ scripts/                            # 离线工具，node 直跑 .ts（见 §5 约束）
│  ├─ smoke-browser.ts                 # 浏览器冒烟（无头 Chrome/Edge + CDP，页面状态 / 控制台 / 截图）：--scenario basic（默认）/ p4（?god=1&startDistance=240：两段式换维 / 登场屏位 / 锁中道）/ p5（?god=1：chunk 标识 / 碰撞体 / 弯道 yaw / 3D→2D）/ p6（?god=1：每 chunk 截图核对 12 类障碍）/ p6b（?god=1：计分 / 金币 / HUD 文本 + 飞行物定格）/ p6c（?god=1&startDistance=440：难度阶段 / 喘息段）/ p7（完整界面流程，17 项 checks）/ p8（dev-only ?autopilot=1&turbo=24&fx=low 浏览器实跑 ≥3000m，10 项 checks）；p3 / p3-pillar / p4-2d / p5-theme 已删除；旧场景自动加 dev-only ?skipMenu=1 直接开局。P8 起调试文本改为轮询 dev-only `window.__app.devSnapshot()` 拼装（与旧 F1 面板同格式），不再读取 `.debug-panel` / 按 F1
│  ├─ smoke-throttle.ts                # P1 CPU 降速验收：验证单帧逻辑步被 delta 上限钳制（≤6）；P8 起从 `devSnapshot().frame.logicSteps` 采样（不再依赖 F1 面板）
│  ├─ check-assets.ts                  # P7+v7 校验 public/assets/models/*.glb：1 unit = 1m、原点在脚底、面朝 +Z（前侧材质 `*_front_*` 在 +Z / `*_back_*` 在 −Z）、无 root motion、全部 primitive 带 TEXCOORD_0、7 材质四类贴图齐全（28 张）且内嵌 GLB（零依赖解析 GLB，失败退出码 1）
│  └─ sim-run.ts                       # P8 headless 整局模拟命令行入口（复用 vite SSR 加载 tests/sim/simulateRun.ts；node scripts/sim-run.ts [--seed N] [--distance 3000]，输出 JSON + 堆内存增量，未达标退出码 1）
│
├─ src/
│  ├─ main.ts                          # P1 入口：WebGL2 能力检测 → App，或降级提示页
│  │
│  ├─ app/                             # 应用层：组装、主循环、状态机、输入、存档、设置、调试
│  │  ├─ App.ts                        # P1 组装 renderer / scene / loop / UI；P2 接玩法 / 相机 / HUD；P4 接维度管理器 / 切片裁剪 / 切换预警；P5 接 ChunkSpawner / ChunkView / 中心线（dev-only ?god=1）与 ThemeManager；2026-12-13 接 2D 侧视速度线 SideSpeedLines（每帧 `update(playerZ, speedRatio, blend2d, centerline)`）；P6 第二段接 ScoreManager / PickupManager / ProjectileSpawner（挂进 ChunkWorld 碰撞源）与 ProjectileView / PickupView；P6 第三段删调试轨道（`?track=debug` / DebugTrack / DebugTrackView），难度阶梯 / 滑窗由 ChunkSpawner 内的 DifficultyDirector 驱动；P7 接状态机；第三十批移除 DebugPanel / `collectDebugStats` / `debug` 与 `difficulty` 字段；第三十一批 `beginRun` 每局生成 `randomSeed()` 并同步传给 `spawner.reset(startDistance, seed)` / `pickups.reset(seed)` / `projectiles.reset(seed)`；第四批接 `renderer.onQualityChange` → `applyShadowQuality`（阴影贴图尺寸 / 隔帧节奏 / low 关投影）并把 frameDelta 传给 renderer（驱动 QualityGovernor），`pickups.sync(chunks, revision)`；P8：接入 `Effects`（受击 / 护盾破碎 / 死亡震动 + 色差脉冲）、`applyRuntimeSettings` 实时应用主音量 / 屏幕震动 / 减少动态效果（风线冻结、动态模糊归零）、`audio.setSpeedLevel` 速度风声与 `playRecover` 恢复音、`renderer.setGradeState({ speed, damage, chromatic })`、dev-only `?autopilot=1` / `?turbo=N` 与只读 `devSnapshot()`（含渲染统计 / 难度 / 效果 / 音频 / 自动驾驶）
│  │  ├─ config.ts                     # P1 全部运行参数的唯一来源（速度、跳跃、受击、密度、飞行物、计分、主题、相机）
│  │  ├─ GameLoop.ts                   # P1 rAF + 1/60s 固定步长累加器 + 渲染插值 + delta 上限 0.1s
│  │  ├─ StateMachine.ts               # P7 Boot → Menu → HowTo / Settings → Playing → Paused → Results（2026-12-18 单外观后移除 Appearance 状态）
│  │  ├─ Input.ts                      # P2 键盘 → 动作事件（W/S/A/D/Esc/R；无前进/停止/倒退/手动切换）；第三十批：F1 完全屏蔽（preventDefault，不触发功能也不弹浏览器帮助）
│  │  ├─ SaveStore.ts                  # P7 localStorage `dimension-parkour.save.v1` + 版本迁移/重置
│  │  ├─ Settings.ts                   # P7 主音量 / 屏幕震动 / 减少动态效果
│  │  ├─ EventBus.ts                   # P1 类型化事件总线（跨层通信）；P6 第二段加 `pickup.collected` / `projectile.spawned`
│  │  └─ Autopilot.ts                  # P8 dev-only 自动驾驶（?autopilot=1，发布构建剔除）：用 ChunkSolver live 入口从真实玩家状态求解剩余路段，前瞻拼接下一段同维度 chunk（withLookahead），把会合点在本段 / 下一段内的导弹作为求解约束（±0.62m 会合窗口）；导弹规避用固定步运动学策略预演生成整段安全动作序列（evasion 队列），期间脱离原计划，结束后按真实状态重规划
│  │
│  ├─ core/                            # 纯工具：零 three、零 DOM、零业务依赖
│  │  ├─ math.ts                       # P1 clamp / clamp01 / lerp / damp 等纯数学工具
│  │  ├─ easing.ts                     # P1 easeInOut 等缓动
│  │  ├─ rng.ts                        # P1 可复现随机（mulberry32），用于 chunk / 飞行物 / 拾取物；第三十一批新增 `randomSeed()` 供每局随机换种子
│  │  └─ collision/
│  │     ├─ layers.ts                  # P3 world / hazard / trigger / pickup / phase2d / phase3d 与碰撞矩阵（集中定义）；P6 第一段矩阵加 `trigger` 标志
│  │     └─ shapes.ts                  # P3 AABB / 胶囊 / 球 / 扫掠检测；P6 第一段 AABB 增加可选 obstacleId（动态障碍的「同一障碍」判定）
│  │
│  ├─ gameplay/                        # 玩法逻辑：**可在 Node 无渲染运行**（单测与 headless 模拟的前提）
│  │  ├─ RunManager.ts                 # P2 自动前进；P4 起恒定速度（现为 11 m/s）；P3 维护速度钟（Stumble 掉速与恢复、失败后冻结）；`speedRatioAt` 参考区间 `[CONFIG.stumble.minSpeed, CONFIG.run.speed]`（仅表现）
│  │  ├─ PlayerController.ts           # P3 运动学胶囊：重力、地面检测、扫掠碰撞、低梁/立柱致命、失败慢镜头、跳/二段跳/一次性滑铲；P4 过渡保护（跳过障碍判定）；P6 第一段：弹跳板触发、按 `obstacleId` 的「同一障碍只触发一次」与上一步盒快照；第十八批：`projectileHazards` 飞行物致命盒最先扫，碰到即 `die('hitProjectile')`（同 hitObstacle 失败镜头与 resultsReady）；第二十四 / 三十批：护盾（`shieldActive` 常驻无倒计时，`grantShield()` → 轻障碍不减速、致命 / 导弹命中 `breakShield()` 破碎免死 + 1.2s 无敌穿透；`shieldRemaining` 有盾为 Infinity、无盾为 0）
│  │  ├─ PlayerState.ts                # P3 Run / Jump / DoubleJump / Fall / Slide / LaneChange / Stumble / Dead
│  │  ├─ LaneSystem.ts                 # P2 车道中心（屏幕左→右）+2.5 / 0 / -2.5；P4 snapToCenter（2D 锁中道）；P5 改为相对中心线的车道偏移
│  │  ├─ jumpMetrics.ts                # P6 第一段 跳跃派生量（最高点 / 滞空 / 距离 / 弹跳板起跳速度与飞行距离），由 `CONFIG.jump` 推出
│  │  ├─ switchSafety.ts               # P4 换维安全；2026-12-13 改为**纯函数模块**：导出 `switchProtectionDuration` / `computeSwitchSafetyWindowLength`（11 m/s 下 3D→2D ≈ 29.7m、2D→3D ≈ 18.2m）/ `computeSwitchApproachLength`（`run.speed × switchApproachLead` = 6.6m）/ `hasObstacleInRange` / `cullObstaclesInWindow` 与 `StagedChunk` 类型；`isSwitchLandingSafe` / `switchLandingClearance` 已删除，`SwitchObstacle` 不再有 `lane` 字段；相交判定是生成器与测试共用的唯一距离判断
│  │  ├─ DimensionManager.ts           # P4 两段式换维：转镜 0.85s/无 + 登场 0.95s/1.10s、`max(0.5s, 转镜+登场+0.15s)` 保护（3D→2D 1.95s / 2D→3D 1.25s，不判定障碍）、切点原子事件、输入约束、x 收束
│  │  ├─ DifficultyDirector.ts         # P6 第三段 难度导演（无状态）：按距离返回阶段与密度上限（6 / 9 / 12 / 13 组每 100m）、喘息排期点（500m 整数倍），以及 `thin`（内容阶梯：只放出 `stage ≤ 当前阶段` 的障碍 + 严格滑窗兜底）
│  │  ├─ themeVariant.ts               # 原 themeCycle.ts（P5 第二段）→ 2026-12-17 单主题化改名：只保留 `applyThemeVariant(definition)`（纸雕白昼：激光周期 3.0s / 崩塌平台 7.2m）
│  │  ├─ ScoreManager.ts               # P6 第二段 纯计分类（距离分 / 金币 / 星星 / 倍率；总分只增不减），必须可单测
│  │  ├─ chunks/
│  │  │  ├─ ChunkTypes.ts              # P5 chunk JSON 的类型定义（含 curve 中心线字段）；P6 第一段 12 类障碍与类型专属字段；P6 第三段障碍加 `stage`（最早出现的难度阶段，缺省 0）；第二十三批 `OBSTACLE_KINDS` 增 `high_platform`（13 类）
│  │  │  ├─ ChunkValidator.ts          # P5 字段校验 + 可解性 + 中心线连续性/斜率 + 出入口净空校验；P6 第一段改为规则层（类型专属参数、几何自洽、反应净距、弹跳板落地区），路线存在性交给 `ChunkSolver`；P6 第三段校验 `stage`（0–最高阶段的整数）
│  │  │  ├─ ChunkSpawner.ts            # P5 前方约 190m（5–9 个 chunk）、回收后方 40m；选池 + C1 衔接 + 换维排期（原 DimensionDirector 已并入）；`resolveCandidate` 定案三步：① 边界斜率 ≠ 0 → 补衔接 chunk（`deferred`）② 切点前 11m 内有障碍 → 追加等长无障碍直线进场段 `switch-approach`（`curve: null`、运行时构造不经 `ChunkValidator`、最多推迟一次）③ 剔除暂存内容里与落地窗相交的障碍（不区分车道）后提交；`SwitchAdjustment` 仅 `'normal' | 'deferred'`，不再有扫描与兜底硬切；P6 第一段按障碍的占位区间（含摆锤锯摆幅）判定；P6 第三段 `append` 前做主题变体与难度阶梯 / 滑窗兜底、`draw` 按排期点放喘息段（空轨模式已随调试轨道删除）；第二十三批 `pick` 选中 2D chunk 后调用 `maybeAddPlatform2d` 用独立随机流 `platformRng`（seed 派生、reset 复位，不扰动主干 rng）按 50% 概率随机投放 `high_platform`（长度 14–18m、全区间 0.5m 步进扫描合法位置后随机取点，避开 jump_pad / 上带相位墙 / 落点净空 / chunk 末端换维进场区）；第二十四批 3D 也调用 `maybeAddPlatform3d`（独立 `platform3dRng`、首个可放置 chunk 必出且优先中道、之后 60% 概率随机单车道，避开同车道占位 / 落点 / 换维进场区）；第三十一批：3D 下落走廊按 `obstacleTopHeight` 自由落体检查（落地窗 2.0m）、2D 先选清障最少位置再清掉占位与下落走廊 `[end−0.3, landing+2m]` 内障碍；`reset(startDistance, seed?)` 可换种子；换维间隔改 90–130m
│  │  │  ├─ ChunkRuntime.ts            # P5 chunk 实例生命周期与障碍/拾取物更新；P6 第一段持有障碍运行时实例（`OBSTACLE_ID_STRIDE = 64`）
│  │  │  ├─ ChunkWorld.ts              # P5 激活 chunk 的碰撞世界；P6 第一段实现 `CollisionSink`：每步推进动态障碍、按模式收集实体 / 危险 / 致命 / 触发盒与 2D 投影、相位层过滤、地面缺口；P6 第二段 `attach(source)` 追加与 chunk 无关的碰撞源；第十八批新增 `pushProjectileLethal` → `projectileHazards`（同样 2D 投影）；第二十三批新增 `platformTopsList` / `pushPlatformTop`，`groundHeightAt(x, z, feetY?)` 支持多层支撑面（脚底 + 0.05 容差内最高的高台顶面）
│  │  │  ├─ ChunkSolver.ts             # P6 第一段 无头求解：进入车道 × 进入状态 × 周期相位下搜索无伤动作序列（复用运行时障碍实例），`replayPlan` 交给真实 `PlayerController` 回放
│  │  │  ├─ SafeChunks.ts              # P5 内置安全 / 衔接 chunk（起点、喘息段 `breather`、切点衔接、校验失败兜底）
│  │  │  ├─ centerline.ts              # P5 中心线（三次 Hermite）偏移 / 斜率与直线判定
│  │  │  ├─ obstacleGeometry.ts        # P5 障碍几何公共部分：厚度、宽度、2D 投影、静态障碍实例
│  │  │  ├─ data/
│  │  │  │  ├─ index.ts                # P5 静态清单：JSON 打包进产物，禁止运行时 fetch（3d 15 个 / 2d 8 个）
│  │  │  │  ├─ 2d/*.json               # P5 2D 专用 chunk（跳/滑/时机类障碍）；P6 第一段 8 个
│  │  │  │  └─ 3d/*.json               # P5 3D 专用 chunk（车道类障碍 + 缓弯）；P6 第一段 15 个
│  │  │  └─ obstacles/                 # P6 第一段 每类障碍一个文件：字段校验 + 判定体 + 行为 + 路线属性
│  │  │     ├─ ObstacleTypes.ts        # P6 第一段 `ObstacleDefinition` / `ObstacleRuntime` / `CollisionSink` / `PlayerProbe` / `PassAction`；P6 第二段加 `CollisionSource`（飞行物等非 chunk 碰撞源）；第二十三批 `PassAction` 增 `'none'`、`CollisionSink` 增可选 `pushPlatformTop`
│  │  │     ├─ ObstacleRegistry.ts     # P6 第一段 type → 实现映射 + 占位半长 / 通过动作 / 占用车道
│  │  │     ├─ obstacleParams.ts       # P6 第一段 类型专属字段的读取与范围校验
│  │  │     ├─ Gap.ts                  # P6 第一段 断崖（坠落失败）
│  │  │     ├─ LowBar.ts               # P6 第一段 低梁
│  │  │     ├─ Pillar.ts               # P6 第一段 立柱（矮 1.2m / 高 4.5m）
│  │  │     ├─ IronFrame.ts            # P6 第一段 细铁架
│  │  │     ├─ Guardrail.ts            # P6 第一段 车道护栏杆
│  │  │     ├─ Spike.ts                # P6 第一段 地刺
│  │  │     ├─ LaserGate.ts            # P6 第一段 激光门（常亮 / 周期）
│  │  │     ├─ Saw.ts                  # P6 第一段 摆锤锯（Z-Y 平面摆动 ±45°）
│  │  │     ├─ Crumble.ts              # P6 第一段 崩塌平台（0.6s 坠落 / 3s 恢复）
│  │  │     ├─ PhaseWall.ts            # P6 第一段 相位墙（2D 实体 / 3D 实体，下带 / 上带）
│  │  │     ├─ JumpPad.ts              # P6 第一段 弹跳板（固定 4m）
│  │  │     ├─ MovingBlock.ts          # P6 第一段 移动块（车道间横移，low / high）
│  │  │     └─ HighPlatform.ts         # 第二十三批 可选高台；第二十五批单跳可登 + 加长（顶面 2.0m、板厚 0.2m、长度 14–18m、单向支撑只推 `platformTops`、`passAction = 'none'`）
│  │  ├─ projectiles/
│  │  │  ├─ ProjectileSpawner.ts       # P6 第二段 对象池（4 槽位）、35–50m 生成、弹速自适应（20–24.7 m/s）、≥1.4s 预警、会合区安全（不与固定障碍重叠、不落在换维切点禁区）；2026-12-16/17 三车道加权出导弹（玩家车道权重 2、其余各 1，被挡随机回退）；2026-12-19 第十一批移除陨石；第十八批 collect 改推 `pushProjectileLethal`（碰到即失败死亡）；2026-12-20 第二十批 `PROJECTILE_KINDS = ['missile_slide', 'missile_run', 'missile_jump']`（滑铲 / 正常奔跑 / 第一次跳跃三种高度），`clearance` 按各自躲法取 before 6.5 / 4.3 / 9m、after 均 4.7m；第三十一批 `reset(seed?)` 支持每局换种子
│  │  │  ├─ Missile.ts                 # P6 第二段导弹判定盒（纯函数）；第二十批：`missile_slide` / `missile_run` / `missile_jump` 三种发射高度（滑铲 [0.42,0.87] / 正常奔跑 [1.25,1.70] / 第一次跳跃 [2.52,2.97]，高均 0.45m）
│  │  │  └─ Warning.ts                 # P6 第二段 预警数据（laneX / meetZ / height / leadTime / elapsed）与进度；2026-12-19 去掉陨石落点的 kind / radius 字段
│  │  ├─ pickups/
│  │  │  └─ PickupManager.ts           # P6 第二段 金币 / 星星：按 chunk 障碍程序化生成（弧线 / 滑铲线 / 变道引导线 / 直线）、收集判定、计分回调；第四批 `sync(chunks, revision)` 版本未变直接跳过；第二十三批高台台面金币；第二十四批稀有道具 + 磁铁倒计时与吸附；第二十五批：稀有道具概率 0.3、不再替换金币，单独放到独立位置、高度 1.15m；磁铁只吸金币 / 星星；第二十九批：3D 改为选专属道具车道并清空该车道本 chunk 其它拾取物（优先空车道 / 中道，避开高台车道）、`sync` 加「首个 3D chunk 必出 + 连续 3 个 3D chunk 无道具则保底」、`generatePickups(chunk, { forceSpecial })`；第三十一批：`generatePickups(..., { seed })` 与 `reset(seed)` 把每局运行种子混入 chunk 序号播种（同种子可复现、每局布局不同）；2D 仍为距其它拾取物 ≥4m 独立位置；第三十三批：相邻稀有道具至少间隔 `CONFIG.pickups.specialMinGap` 55m（按 chunk 起点估算，`allowSpecial: false` 时直接不放）且不会同种（`avoidSpecialKind` 在其余两种里按权重归一化抽取），`PickupManager` 记录上一个稀有道具的种类与 z，`reset()` 清空
│  │  ├─ appearances.json              # P7 外观视觉配置（数据驱动：palette 4 色 / model，不含数值属性）；2026-12-18 起只保留棱镜 · Prism（已移除 entrance / silhouette / tagline / trail）
│  │  └─ appearanceCatalog.ts          # P7 外观目录（json → 类型化 APPEARANCES / appearanceById / resolveAppearanceId / APPEARANCE_FIELDS；旧 id 回退棱镜）
│  │
│  ├─ render/                          # 表现层：three / WebGL / 副作用，只读 gameplay 状态
│  │  ├─ Renderer.ts                   # P1 WebGLRenderer、像素比 ≤2、resize；2026-12-18 第四批重写为自适应手写后期链：场景 → 离屏 HalfFloat（high MSAA 2x）→ 亮部提取 → 可分离高斯 H/V → 单次合成（泛光 + 饱和度 / 暖冷分级 / 颗粒 / 暗角 / 3 采样高速径向拉伸 / 受击红晕 / 色差脉冲 + Neutral 色调映射 + sRGB）；第十六批画风升级调色：泛光 0.46 / 阈值 0.72、饱和度 1.15、暖色 0.052、颗粒 0.018、暗角 0.46、曝光 1.08；`setGradeState({ speed, damage, chromatic })` 写合成材质 uniform（色差受「减少动态效果」限制由 App 传 0）；PCFShadowMap 由 App 按档位节奏调用 `requestShadowUpdate()`；像素预算 6.0M / 2.1M / 2.4M；dev-only ?fx=high|medium|low|nobloom|nomsaa；P8：`info.autoReset = false` 手动重置并输出 `renderStats`（sceneCalls / sceneTriangles / calls / triangles / lines / points，含阴影与后期），`qualityPreset` / `canvasPixelRatio` getter
│  │  ├─ QualityGovernor.ts            # 2026-12-18 第四批：画质三档预设 `QUALITY_PRESETS`（high / medium / low）、`pickInitialTier(gpu)`、只降不升的自适应降档器（预热 1.5s / 0.5s 窗口 / 平均 >22ms 或 ≥2 帧 >45ms 连续 2 窗降档 / 超大间隔丢窗 / `lock`）
│  │  ├─ CameraRig.ts                  # P4 方案 A：3D 追尾（FOV 58°）↔ 2D 正交侧视（ortho 半高 6.2、lookAhead 4.2），转镜（绕角色圆弧 + yaw / pitch / projectionMatrix 插值）→ 缓拍登场（3D→2D 左边缘 6%→31%；2D→3D 从角色身后 2.5m 退到追尾位、下缘→居中）；持有切片裁剪平面（保留 normal·p + constant >= 0 一侧、两平面取交集）；P5 机位与裁剪中心跟随中心线
│  │  ├─ SceneBuilder.ts               # P1 场景装配、灯光、雾；画质升级：太阳方向光启用 2048² PCF 实时阴影（正交 ±26m，跟随镜头锚点）；画质 2.0 冷色补光 fill；第十六批灯光调暖调亮（hemi 0xe2f0ff/0xe0c9a0 1.08、sun 0xfff0cf 2.7、fill 0xb8d2ff 0.52）；P8：阴影相机开启 layer 1（只渲染角色低面数阴影代理，见 PlayerView）
│  │  ├─ ThemeManager.ts               # 2026-12-17 单主题化：构造时应用纸雕白昼调色板（天空 / 雾 / 灯光 / 共享赛道材质）；第十六批：6 层远景（offset 68/58/49/41/34/27m，视差 0.10/0.24/0.40/0.56/0.72/0.86，2D 纵向缩放 0.36）+ 360m 拼布田野平面（2D 隐藏）+ 10 朵 3D 纸云 InstancedMesh（随相机 0.92 倍速前方 40–270m 循环）；路面 / 草地改用纸砖 / 草坪贴图，verge 双面可见；第十九批：`updateFog2d` 按 `view2d` 把雾范围插值到 20.4–44m（2D 街景暖白纸雾，3D 恢复 48–185）；P8：每层远景几何合并为「左右两侧 × 前后两份」共 4 份的 1 个几何（`pairBackdropGeometry`），每层 1 个网格（远景绘制 24 → 6 次）
│  │  ├─ models/                       # 2026-12-19 第九批 纸雕建模层（纯表现）
│  │  │  ├─ paperKit.ts                # 折纸几何工具箱：折面棱台 / 四棱锥 / 硬折面圆柱 / 低面数多面球 / 环面 / 多边形挤出 / 菱形 / 三角片 / V 形折纸箭头；按参数缓存几何；shade / merge / PAPER_TONES（顶点色 + uv；原 mixHex / ringPart 已删）
│  │  │  └─ obstacleModels.ts          # 12 类障碍纸雕几何：主色几何 primary（角色材质）+ 多配色辅助几何 accent（中性纸雕材质）；激光双塔 / 横梁 / 光束、摆锤锯支架 / 摆臂 / 齿圈 / 锯芯 / 轴心 / 地面警示带、崩塌平台碎石板、相位墙箭头等；第二十三批新增 `highPlatformGeometries`（纸雕浮台：蓝色板体 / 奶油顶板 / 前进箭头 / 侧条菱形钉 / 板底纵肋）
│  │  ├─ themes/
│  │  │  ├─ index.ts                    # 2026-12-17 只保留纸雕白昼：THEMES = [PAPER_DAYLIGHT]，themeAt(0)
│  │  │  ├─ types.ts                   # P5 第二段 ThemePalette（含 2026-12-19 新增 verge / curb 草地与路缘色）/ RoadsideElement / BackdropLayer（含 elevation）/ ThemeDefinition（含 sky 贴图与画质 2.0 的 foreground 近景层）与 BACKDROP_LENGTH；ThemeId 只有 'paper'
│  │  │  ├─ geometry.ts                # mergeParts（支持顶点色 + uv）/ 山脊剪影 createRidgeSilhouette / 速度带双层 V 形箭头 createChevronGeometry / 2026-12-19 纸雕提灯边柱 createLanternPostGeometry（原 tintByHeight / 阶梯楼群已随霓虹主题删除）
│  │  │  ├─ surfaceTextures.ts         # createCollageTexture（赛道拼贴 overlay）+ createPaperGrainTexture（纸纤维颗粒 map）+ createFloorStrataTexture（第十六批重绘：128² 草皮压边 + 四道波浪纸层接缝 + 纤维 + 石粒）+ createPaperSkyTexture（第十六批重绘：512² 多段晴空渐变 / 暖阳光晕与 16 瓣光芒 / 两层卷云带 / 九朵立体层叠纸云 / 纸鸟 / 颗粒）+ 第十六批新增 createRoadTexture（256² 4m 平铺纸砖）/ createMeadowTexture（512² 分层草坪 + 草丛 + 六色野花）/ createOuterFieldTexture（512² 拼布农田 + 田垄 + 树篱田埂 + 蜿蜒纸河）+ 导弹预瞄贴图 createArrowTapeTexture / createGroundLaneTexture / createReticleTexture
│  │  │  ├─ obstaclePalette.ts         # 障碍调色板：只剩纸雕白昼 3D / 2D 两套（3D 自发光系数 0.3）；第十九批 2D 改为「墨黑 + 警示色」，第二十一批全部避开车道色系（暖米 / 赭橙 / 砖红 / 藏青）：2D 致命警示玫红 0xff2e88（叠墨黑条带，beam 0xff4ba0）/ 轻障碍亮冷青 0x17b6d9 / 弹跳板亮翠绿 0x2ecf7a / 崩塌平台亮紫 0x9a6be0 / 门框与洞口墨紫黑；3D 致命洋红 0xd81e86 / 轻障碍 0x16accb / 门框 0x443858 / 跳板 0x28b477 / 崩塌平台 0x8460dc / 洞口 0x2b2118；第二十三批新增平台蓝 2D 0x2f7bff / 3D 0x2a72f2（与车道色距离 > 85）；`obstaclePaletteFor(dim, theme = 'paper')`
│  │  │  └─ PaperDaylight.ts           # 纸雕白昼（唯一主题）：第十六批全量重做资产库——17 类多层纸雕路侧（拱门 / 圆树 / 樱花 / 松 / 柏 / 枫 / 小屋 / 联排小铺 / 谷仓筒仓 / 风车 / 灯塔 / 热气球 / 旗杆 / 彩旗 / 集市箱 / 水井 / 花车）+ 7 类前景（花丛 / 草丛 / 栅栏 / 蘑菇 / 灌木 / 岩石 / 向日葵）+ 6 层远景（雪线远山 alpineRidge / 蓝绿山脉 / 缓丘 / 尖顶树线 / 近丘 / 草坡）+ 新调色板（白底材质由贴图供色）+ 512² 天空贴图 + 共享纸雕材质（顶点色 + 纸纹 map）（霓虹折纸 / 水墨宣纸已在 2026-12-17 删除）
│  │  ├─ ChunkView.ts                  # P5 第一段 chunk → 网格（第三十二批 `sync` 用 chunk 对象身份判断槽位是否重建，修复换局随机种子后同序号残留旧路面 / 障碍）（路面 ribbon 2m 采样、地板侧壁带纸层剖面 uv、边轨、车道虚线、速度带、边柱；按中心线生成弯道）；2026-12-19：新增草地绿坡 / 奶油路缘带（3D 可见 2D 隐藏）、提灯边柱、双层 V 形箭头速度带、近景前景层；第十六批：top/verge 补 uv 承载纸砖 / 草坪贴图、surface overlay 限赛道 8m、路侧留空 12% / offset 10–13.4 / scale 0.8–1.22、前景留空 20% / 6.1–8.7 / 0.82–1.28；`slot.chunk` + `setView2d` 把路侧 / 前景在 2D 重排到赛道后方（+x）当纸雕街景（路侧 2.9m 周期 / 8.6–12.8m / 0.56–0.9 面向 -x；前景 2.15m / 5.3–7.1m / 0.72–1.04）；第十九批：2D 视角路侧 / 前景切换 `mutedBackdropGeometry` 降饱和（×0.72）+ 暖白混合（0.16）变体（WeakMap 缓存），切回 3D 恢复原几何；P8 性能优化：路面成对条带合并（近 / 远侧壁、双侧草地、双侧路缘、双侧边轨各 1 次绘制，每槽位 10 → 6 次）；车道虚线 / 速度带 / 边柱改为跨槽位共享的 3 个 InstancedMesh；路侧 / 近景改为每类元素一个 BatchedMesh（3D 原色 / 2D 降饱和各一套，同一材质每套 1 次绘制）；`update(time, anchorZ?)` 按可见 z 范围裁剪实例（3D 前方 132m / 2D 前方 30m，每前进 4m 重排）并隐藏视野外障碍；路面槽位整段裁剪（3D 前方 150m / 锚点身后 20m，2D 前方 34m / 后方 20m；锚点 = 角色 z，3D 相机在锚点身后 10m）；起点 chunk 在可见后界内时另绘 40m 起跑前直线路面补丁（`APRON_LENGTH`，隐藏时零绘制，新局 / 重开按新起点重建）；3D 下障碍装饰件距锚点 > 78m 隐藏（远距 LOD）
│  │  ├─ ObstacleView.ts               # P6 第一段 障碍网格与危险提示：12 类障碍 3D 纸雕真实几何（主色角色材质 + 中性纸雕顶点色材质，按样式缓存合并几何）+ 2D 切片内代理 + 动态同步（激光 / 摆锤锯片自转 / 移动块 / 崩塌平台）；相位墙只在自身维度显示；`create(obstacle, dimension, theme, centered)`；第十九批：所有 2D 代理统一用 2D 高可见调色板（与 chunk 维度无关），`proxyMesh` 返回 Group = 彩色面片 + 0.07m 奶油白厚描边背板（`userData.part = 'proxy'`、带 `LineSegments`），`proxyBand` 叠墨黑警示条带，`groundBand` 叠语义色贴地警示带，`sectionHalo` 给断面加白框，细构件 2D 视觉加粗；第二十三批新增 `platform` 角色与 `buildHighPlatform`（3D 按车道偏移；2D 高位长条代理 + 竖条带 + 贴地细带）；P8：多配色装饰件（`style.paper`）不再投射实时阴影（仅主体几何投影），并收集到 `root.userData.accentMeshes` 供 ChunkView 做 78m 远距 LOD（动态控制可见性的崩塌平台装饰 / 相位墙装饰标记 `accentLod = false` 除外）；第三十三批：2D 断崖去掉顶部横条，仅保留断面 / 描边 / 两侧竖边
│  │  ├─ ProjectileView.ts             # P6 第二段 导弹 / 预警：2026-12-19 网格升级为纸雕火箭（折面弹体 / 红尖锥 / 后掠纵尾翼 + 十字弹翼 / 奶油墨色环带 / 橙黄双层尾焰）；第十批导弹预瞄重构（含二次迭代）：3D 极淡红命中走廊薄雾（1.5%–6%）+ 越过会合点朝玩家侧延伸 1.5m 的纤细红白激光（红线 / 0.07m 白金亮芯 / 0.13m 红色柔光）+ 贴地警示车道（角色脚下→会合点，透明底细边界线 + 稀疏人字纹）+ 会合点目标组（贴地分段圆环 + 面向相机的锁定准星外环 / 随进度扩张内环 + 垂直定位光线）；2D 纤细红线（0.075m）+ 亮芯 + 细流动箭头带（0.22m 高，朝角色滚动）+ 目标准星（2.05→1.08m 收紧 / 自转 / 脉动）射到角色；第十一批移除陨石网格 / 落点圈 / 冲击波 / 2D 落点代理，每槽根节点 7 个（group / strip / proxyBand / proxyRay / proxyDot / dot / proxyFlow）；按对象池槽位一一对应；第二十批：三种发射高度导弹（`missile_slide` 0.42–0.87 / `missile_run` 1.25–1.70 / `missile_jump` 2.52–2.97）的弹体 / 射线 / 准星 / 定位光线均取 `projectile.y` 自动适配
│  │  ├─ PickupView.ts                 # P6 第二段 金币 / 星星；第二十四批五个实例化网格（金币 / 星星 / 宝石（紫色拉长八面体）/ 护盾（挤出盾牌）/ 磁铁（U 形马蹄））；2026-12-19 金币改为硬折面纪念币、星星 = 带倒角立体五角星，MeshStandard 自发光 + 脉动；第四批无拾取物时跳过实例矩阵上传；P8：金币 Lathe 径向段 16 → 10（三角面约 432 → 280，低面仍保留棱面反光）、拾取物不再投射实时阴影、按玩家前后范围（−16m / +104m）裁剪绘制、空类型 `InstancedMesh` 直接隐藏（`visible = count > 0`）
│  │  ├─ ParticleFx.ts                 # 2026-12-18 新增：纸屑粒子池（InstancedMesh 128 片，coin / star / land / hit 四种爆发，重力 11 m/s²，仅表现）
│  │  ├─ AmbientPaper.ts              # 画质 2.0 新增：环境纸瓣（InstancedMesh 48 片小纸瓣围绕相机锚点 z −10..+38m / x ±14m / y 0.35–6.6m 飘落摇曳自转，重开 / 瞬移自动重铺，仅表现）
│  │  ├─ PlayerView.ts                 # P2 角色装配与位置同步；P3 脚底 y / 受击闪红；P7 按外观装配（setCharacter：GLB / 程序化模型 + 阴影色调随外观）；2026-12-19 第五批：按 GLB 关节名重挂 12 节点层级驱动自然步态（legGait 单腿周期 + 脚踝世界姿态滚动 / 对侧摆臂 / 躯干反扭 / 起伏与重心摆动 / 腾空分腿 / 低姿滑铲 / 待机；v13 已移除披帛节点）、`injectRimLight` 菲涅尔轮廓光、核心 / 棱翼自发光呼吸、棱镜光环 + 地面光环 + 速度拖尾飘带 + 落地冲击环；滑铲为第十三 / 十四批定稿的**天天酷跑式前倾低姿**：整体下沉 0.58m、躯干前倾 1.12 rad（约 64°）、抬头看路（`headX -1.02`）、左腿前伸脚跟着地脚尖上翘（-1.42 / 0.30 / 0.44）、右腿折叠收起膝盖离地靴底平贴（-1.25 / 2.60 / -1.35）、双臂顺前倾躯干向后下方拖曳（肘弯 35–45°，0.16/0.28、-0.62/-0.78）、整身绕 Y 侧转 -0.12 / 绕 Z 侧倾 0.08；滑铲贴地速度光带 `slideStreak`、16 粒池化纸屑 / 棱晶尾尘（入铲爆尘 + 26–46 粒/s）、阴影拉长、地面光环 / 晶片压低绕开；第二十四批护盾球 + 线框（破碎后无敌残影）；第二十五批磁铁特效升级为 `magnet-field` 组：地面脉冲环 + 两个倾斜陀螺环（克隆加色材质）+ 24 枚螺旋向心菱形晶片 InstancedMesh + 柔光 Sprite，随剩余时间渐隐；P8：角色网格不再直接投射实时阴影，改由 layer 1 低面数胶囊代理投射（滑铲时压扁），保留跳跃拉伸 / 落地压缩 / 跑动摆动 / 滑铲压低程序化动画；光环 5 枚浮游晶片合并为 1 个 `InstancedMesh`（每帧写实例矩阵）
│  │  ├─ SpeedLines.ts                 # P2 近景风线（速度感最小版；P4 2D / 切片时隐藏）；画质升级：暖白 `0xfff6e2` 普通混合；P8 速度感完整化：88 条、长 2.2–5.4m、不透明度 0.09–0.32，整体与逐条正弦脉动（`setReduceMotion(true)` 时冻结脉动并收短 0.82×）
│  │  ├─ SideSpeedLines.ts             # 2026-12-13 新增 2D 侧视速度线：24 条沿 +Z 流动的细长光条，世界坐标固定（按锚点增量反推流动，z ∈ [−12, +24) 循环回收、两端 4m 渐隐），高度带 y ∈ [6, 8.6]（高于障碍最高 1.7m 与二段跳头顶约 5.6m，不遮挡角色与障碍），不透明度 `lerp(0.10, 0.34, speedRatio) × smoothStep(view2d)`（2D 淡入、3D 淡出，`view2d = 0` 时 `visible = false`），暖白普通混合、`depthWrite: false`、不挂裁剪平面、不参与任何判定；由 `App` 每帧调用 `update(playerZ, speedRatio, blend2d, centerline)`；P8：增加随距离脉动，`setReduceMotion(true)` 冻结
│  │  ├─ BlobShadow.ts                 # P1 接触阴影；画质升级：径向渐变软边贴图（64² DataTexture），不透明度 0.06–0.30 随离地高度衰减（与实时阴影叠加）
│  │  └─ Effects.ts                    # P8：受击表现（纯表现层）——镜头震动（trauma² 曲线 + 确定性三角噪声位移 / 滚转，每秒衰减 3.4，最大位移 0.11 / 0.08m、滚转 0.018 rad）与色差脉冲（每秒衰减 5.2）；受「屏幕震动」与「减少动态效果」开关实时约束，`reset()` 清空
│  │
│  ├─ assets/
│  │  ├─ AssetLoader.ts                # P7 GLTFLoader + SkeletonUtils.clone + 失败兜底
│  │  └─ ProceduralCharacter.ts        # P7 程序化角色（占位与兜底）；2026-12-19 第五批重写、v13 同步移除披帛：与 GLB 同名的 12 节点（torso / head / arm×2 / forearm×2 / leg×2 / shin×2 / foot×2，无 ribbon）同枢轴、4 色纯色兜底材质（GLB 为 7 材质 28 贴图）、同色合并，供 PlayerView 同名动画
│  │
│  ├─ audio/
│  │  └─ AudioManager.ts               # 第二十五批：HTMLAudioElement BGM（menu/game 双轨循环）+ 20 种 SFX 池；首次 pointerdown / keydown 解锁，切轨 / 暂停 / 主音量实时缩放，play() 失败静默忽略；`SFX_DEFINITIONS` / `MUSIC_DEFINITIONS` 导出给单测；P8：WebAudio 循环带通噪声速度风声（`setSpeedLevel(0..1)` 随速度 / 主音量 / 暂停 / 切后台变化）、`playRecover()` 上升双音恢复音、visibilitychange 切后台暂停音乐与风声
│  │
│  └─ ui/                              # 原生 DOM / CSS 覆盖层
│     ├─ styles/
│     │  ├─ base.css                   # P1 变量、字体栈、层级；P2 暂停样式
│     │  ├─ hud.css                    # P2 HUD；P4 换维徽章 / 预警 / 闪光样式；2026-12-13 换维预警两态；2026-12-18 第四批去掉全部 `backdrop-filter`；2026-12-19 第十五批极简重设计；第十六批：删除右上卡片样式，左上卡片加 `.hud-stats`（距离 / 速度）行；换维预警横幅移至画面下方中部（`top: 40%` / `translate(-50%, -50%)`，滑入动画同步）；第十七批删除 `.hud-multiplier*` 样式
│     │  └─ screens.css                # P7 各界面（通用按钮 / 主菜单 / 说明 / 设置 / 暂停 / 结算 / 小屏适配）；2026-12-18 移除 `.appearance-*` 外观卡与出场动画样式
│     ├─ texts.ts                      # P1 全部中文文案（唯一文案来源）；P7 补全各界面文案
│     ├─ uiKit.ts                      # P7 UI 动作回调接口 UIActions + 按钮 / 标题工厂
│     ├─ UIRoot.ts                     # P1 覆盖层根节点；P2 加 HUD 与暂停提示；P7 管全部界面 show*/hide*
│     ├─ Hud.ts                        # P2 HUD 实时字段；P4 底部维度徽章 + 1.5s 切换预警 + 换维闪光（降维/升维）；2026-12-13 换维预警两态；P6 第二段加总分 / 倍率 / 金币 / 星星；P7 加下次切换倒计时；第四批只在值变化时写 DOM；第十五批极简重做（左上总分卡片、底部分段维度徽章、换维预警横幅 + 转镜延续态、全屏闪光大号降维 / 升维）；第十六批：距离 / 速度并入左上卡片（删除右上卡片）、闪光起势（>0.06）时隐藏转镜延续横幅避免与大字重叠；第十七批：移除倍率显示（状态行只留金币 / 星星）
│     └─ screens/
│        ├─ Loading.ts                 # P1 加载页
│        ├─ Menu.ts                    # P7 主菜单（开始跑酷 / 操作说明 / 设置 + 存档摘要；2026-12-18 单外观后移除「外观选择」入口）
│        ├─ HowTo.ts                   # P7 操作说明
│        ├─ Settings.ts                # P7 设置（主音量 / 屏幕震动 / 减少动态效果）
│        ├─ Pause.ts                   # P2 最小暂停（Esc 冻结 + 提示）→ P7 完整暂停菜单（继续 / 重新开始 / 设置 / 返回主菜单）
│        └─ Results.ts                 # P3 临时结算提示（失败原因 + 玩家距离 + R 重开）→ P7 完整结算（7 字段 + 新纪录；重试 / 主菜单）；第十八批失败原因新增 `hitProjectile`（被导弹击中）
│
└─ tests/
   ├─ unit/                            # 与 src 分层镜像的单元测试（2026-12-17 按 core / app / gameplay / render 分子目录）
   │  ├─ core/
   │  │  └─ easing.test.ts             # P4 缓拍速度曲线 speedDipRatio（两端 1、中段 low、边界连续）
   │  ├─ app/
   │  │  ├─ gameLoop.test.ts           # P1 固定步长与 delta 钳制
   │  │  └─ stateMachine.test.ts       # P7 状态流转 / 非法流转 / 覆盖页来源 / 设置默认值与钳制
   │  ├─ gameplay/
   │  │  ├─ speedCurve.test.ts         # 恒定 11 m/s、速度感比例（`[stumble.minSpeed, run.speed]`）、越界钳制；2D 侧视速度线 SideSpeedLines
   │  │  ├─ laneSystem.test.ts         # P2 变道方向、0.16s 插值、边界与反向重插值
   │  │  ├─ jump.test.ts               # P3 跳跃 / 二段跳 / 土狼 / 缓冲
   │  │  ├─ stumble.test.ts            # P3 受击掉速、保持、恢复、连续受击
   │  │  ├─ death.test.ts              # P3 坠落失败与结算时延
   │  │  ├─ playerController.test.ts   # P3 滑铲、变道、地面检测、低梁/立柱致命、轻障碍、失败慢镜头
   │  │  ├─ switchSafety.test.ts       # P4 落地安全窗；2026-12-13 改为纯函数测试：窗长 / 进场段长度 / 区间相交 / 落地窗内障碍剔除（与生成器共用判定）
   │  │  ├─ dimensionManager.test.ts   # P4 输入约束、x 收束、速度不变
   │  │  ├─ chunkValidator.test.ts     # P5 字段、可解性、中心线与出入口净空校验
   │  │  ├─ centerline.test.ts         # P5 Hermite 偏移 / 斜率与直线判定
   │  │  ├─ chunkSpawner.test.ts       # P5 前瞻约 190m 与回收、C1 衔接、换维排期；2026-12-13 进场段追加与落地窗剔除（无扫描、无兜底硬切）、同种子可复现；P6 第三段删除空轨模式用例
   │  │  ├─ themeVariant.test.ts       # 2026-12-17 取代 themeCycle.test.ts：单主题（THEMES 只有纸雕白昼、2D 天空不暗于 3D 背景）+ 纸雕变体（激光 3.0s / 崩塌 7.2m、常亮不变、不改入参、清单重校验）
   │  │  ├─ score.test.ts              # P6 第二段 计分公式与倍率
   │  │  ├─ projectiles.test.ts        # P6 第二段 生成距离、弹速、≥1.4s 预警、会合区安全（含正式轨道）、2D 投影；2026-12-16/17 三车道加权生成统计；2026-12-19 第十一批删除陨石用例并断言配置 / 生成器无 meteor；2026-12-20 第二十批改为三种高度各自唯一躲法（滑铲高度只能跳 / 奔跑高度滑铲·跳 / 跳跃高度不要起跳）与三个高度带校验
   │  │  ├─ pickups.test.ts            # P6 第二段 程序化生成的不变量（范围 / 不落在障碍里 / 2D 中道 / 可复现）、四类排法、收集判定；第二十四批放宽「无障碍 chunk」允许一枚稀有道具替换
   │  │  ├─ powerUps.test.ts           # 第二十四批 宝石高分 / 稀有道具生成 / 磁铁吸附与超时 / 护盾免伤；第二十五批：30% 频率、独立车道不与金币混、2D 独立位置、高台不混、磁铁不吸宝石/护盾/磁铁；第三十三批：相邻稀有道具不同种且至少间隔 specialMinGap（3000m 全程，三种都出现）
   │  │  ├─ highPlatform.test.ts       # 第二十三批 高台校验 / 物理 / 车道隔离 / 2D 投影 / 台面金币；第二十四批 3D 随机投放；第二十五批 单跳落台小跑 + 14–18m 校验 + 稀有道具不混台面
   │  │  ├─ difficulty.test.ts         # P6 第三段 难度阶段与密度上限、喘息排期、内容阶梯（只放出 stage ≤ 当前阶段）、滑窗兜底先剔除本阶段新增的；清单阶梯（阶段 0 只简单类型、3D 3/5/7/8、2D 3/4/4–5/5）；正式轨道上任意 100m 窗口不超上限（多种子）、曲线逐阶段上升、每 500m 一段喘息段、抽稀后可解
   │  │  ├─ audio/
   │  │  │  └─ audioAssets.test.ts     # 第二十五批 BGM/SFX 映射完整唯一 + AudioManager 无 window 环境安全与状态查询；P8 风声 / 恢复音无 window 安全断言
   │  │  ├─ obstacles.test.ts          # P6 第一段 各障碍行为（crumble 0.6s/3s、laser 周期、saw 摆动、moving_block、phase_wall 维度、jump_pad 4m）与类型表 2D / 3D 解法；第二十三批类型表加高台
   │  │  ├─ chunkSolver.test.ts        # P6 第一段 清单逐个求解（所有进入车道 / 进入状态 / 周期相位）+ 真实控制器回放；P6 第三段 主题变体下求解（2026-12-17 起只跑纸雕白昼变体）；P8 新增 live 入口（chunk 中段空中）从不同绝对 worldTime 求解的计划一致性与无伤回放（崩塌平台 -1 哨兵 / 逐帧计时回归）
   │  │  ├─ save.test.ts               # P7 读写、损坏数据、版本迁移
   │  │  └─ appearanceParity.test.ts   # P7 外观参数完全一致；2026-12-18 改为单外观（只保留棱镜）约束 + 旧 id 回退 + 180 步真实控制器轨迹逐位一致 + 程序化模型脚底 / 高度
   │  └─ render/
   │     ├─ cameraRig.test.ts          # P4 全程透视、3D 环绕 / 2D 正侧视位姿、角色横向稳定、A13 前视距离、切片裁剪；P5 裁剪中心跟随中心线与裁剪保留侧
   │     ├─ obstacleDimension.test.ts  # P5 第二段 2D / 3D 障碍调色板逐键不同、材质风格与描边、2D 池直线 / 3D 池含弯与车道选择；P6 第三段 纸雕白昼 3D / 2D 两套调色板与 2D 代理白色描边；第十九批 2D 语义色（玫红 / 冷青 / 翠绿 / 亮紫）、奶油白厚描边背板、3D 视图不混入 2D 配件；第二十一批 2D / 3D 语义色与车道色（floorSide / curb / band / dash / rail）RGB 距离 > 85；第三十三批 2D 断崖去掉顶部横条（代理顶部不高于地面 +0.08m）
   │     ├─ powerUpView.test.ts        # 第二十四批 护盾球 / 线框 / 无敌残影；第二十五批 磁铁多环（≥3 Torus）+ 螺旋晶片 InstancedMesh 显隐（统计限定在 magnet-field 组内）
   │     ├─ projectileView.test.ts     # P6 第二段 飞行物 / 拾取物外观：2D 收拢到中道且代理带白色描边、尾翼高度 = 判定盒高度；第十批 3D / 2D 预瞄几何（细激光 / 贴地车道 / 地面靶心 / 面向相机准星 / 流动箭头 / 目标准星）；第十一批无陨石槽位（每槽 7 根子节点）；第二十批三种高度导弹（弹体 / 射线 / 准星高度 = 判定盒中心，依次抬高）
   │     ├─ playerSlide.test.ts        # 2026-12-19 第十一至十四批 滑铲姿态：假 12 关节模型 + 真 PlayerView，验证下沉 0.58m / 侧转侧倾 / 前倾躯干 1.12 rad（不后仰）/ 抬头 / 左腿前伸脚跟着地 / 右腿折叠抬膝靴底贴地 / 双臂后垂微屈，以及光带 / 尾尘 / 阴影出现与起身恢复
   │     ├─ chunkView.test.ts          # 2026-12-17 ChunkView 槽位复用：槽位数 ≥ 4000m 轨道最大活跃 chunk 数、新 chunk 生成时已占用槽位不闪、0–700m 推进中可见槽位 == 活跃 chunk 数；第十九批 2D 街景降饱和变体 + 2D 雾压近与切回 3D 恢复；第三十二批 换局随机种子后同序号重建槽位；P8 2D 降饱和 BatchedMesh 批次可见性切换；第三十四批 3D 槽位裁剪不隐藏相机仍可见的车后路段 + 起跑前路面补丁覆盖起点身后
   │     ├─ qualityGovernor.test.ts    # 2026-12-18 第四批 画质三档预设、GPU 初档判定、连续慢窗降档（high→medium→low）、高帧不降、预热忽略、卡顿帧计慢窗、超大间隔丢窗、lock 锁定
   │     └─ effects.test.ts            # P8 Effects：镜头震动位移 / 滚转与衰减归零、屏幕震动关闭 / 减少动态效果开启时禁用、色差脉冲衰减、SpeedLines / SideSpeedLines 脉动在减少动态效果下冻结
   └─ sim/
      ├─ simulateRun.ts                # P8 无头整局模拟核心：固定 60Hz 步长复用真实玩法系统 + Autopilot（与浏览器 ?autopilot=1 同一个类），返回距离 / 死亡 / 受击 / 规划失败 / 活跃对象上限等统计
      └─ run3000m.test.ts              # P8 headless 整局模拟 ≥3000m（种子 20261228 / 20261229）：到达目标、无死亡、无受击、无规划失败、活跃 chunk / 拾取物 / 飞行物数量有界
```

---

## 2. 模块职责与依赖方向

```text
ui  ──▶ app ──▶ gameplay ──▶ core
                ▲
render ─────────┘   （只读 gameplay 状态 + 订阅 EventBus 事件）
assets / audio ──▶ app（被 app 装配，供 render / ui 使用）

例外：app/config.ts 是只读数值常量，任何层都可直接 import（见硬规则 5）；
除此之外 gameplay 不得 import app 的其他模块。
```

硬规则：

1. `core/**` 不 import 任何业务模块、three、DOM。
2. `gameplay/**` **不 import three、不 import DOM、不 import render / ui**。唯一允许的上行 import 是只读的 `app/config.ts`（视为底层数值常量，不得 import app 的其他模块）。坐标用标量与 `core/collision/shapes.ts` 的区间 / AABB 表达；这是单测与 headless 3000m 模拟能在 Node 里跑的前提。
3. `render/**` 只读 `gameplay` 状态，不改写玩法数据；跨层通知统一走 `app/EventBus.ts` 的类型化事件（如 `stumble`、`coin`、`star`、`dimensionWarn`、`dimensionSwitch`、`themeChange`、`death`）。
4. `ui/**` 只读状态 / 订阅事件，通过 `app` 层暴露的接口触发动作（开始、重开、暂停、设置变更）。
5. `app/config.ts` 是**唯一**数值来源：速度、跳跃、受击、密度、飞行物、计分、主题距离、相机参数。逻辑代码与 chunk 逻辑里不得写死数值；`config.ts` 本身不 import 任何业务模块，因此任何层都可只读引用它。表现层的纯视觉常量（如 `ChunkView` 的虚线周期、`SpeedLines` 的条数与透明度）可以写在对应 `render/**` 文件里，但不得参与玩法判定。
6. chunk 内容只能来自 `src/gameplay/chunks/data/**/*.json`；禁止在代码里对某个坐标做特判。
7. `GLB` 只负责视觉表现：角色碰撞体始终是代码里的胶囊，障碍判定始终按 chunk JSON，不从 Blender 导入碰撞网格。

---

## 3. 命名约定

| 对象                    | 约定                                                   | 示例                                 |
| ----------------------- | ------------------------------------------------------ | ------------------------------------ |
| 类 / 接口 / 类型 / 枚举 | PascalCase                                             | `PlayerController`、`ChunkValidator` |
| 函数 / 变量 / 属性      | camelCase                                              | `currentSpeed`、`resolveLane()`      |
| 模块级常量              | SCREAMING_SNAKE_CASE                                   | `MAX_FALL_SPEED`                     |
| 类文件                  | PascalCase.ts                                          | `RunManager.ts`                      |
| 纯函数 / 工具模块       | camelCase.ts                                           | `math.ts`、`easing.ts`               |
| 测试文件                | `*.test.ts`，与被测模块同名                            | `score.test.ts`                      |
| JSON 数据               | kebab-case.json                                        | `low-bar-slide.json`                 |
| CSS                     | kebab-case.css                                         | `hud.css`                            |
| 事件名                  | 小写点分或短横                                         | `dimension.warn`、`coin.collected`   |
| 代码标识符              | **英文**；界面文案全部中文，集中写在 `src/ui/texts.ts` | —                                    |

---

## 4. 数据驱动约定

| 数据       | 位置                                           | 说明                                                       |
| ---------- | ---------------------------------------------- | ---------------------------------------------------------- |
| 运行参数   | `src/app/config.ts`                            | 全部玩法数值，带单位注释                                   |
| chunk 布局 | `src/gameplay/chunks/data/{2d,3d}/*.json`   | 相对 chunk 起点的坐标；字段说明见 `docs/CHUNK_FORMAT.md`；安全 / 衔接 chunk 由 `SafeChunks.ts` 内置生成 |
| chunk 清单 | `src/gameplay/chunks/data/index.ts`            | 静态 import 打包，禁止运行时 fetch                         |
| 外观       | `src/gameplay/appearances.json`                | 唯一外观「棱镜 · Prism」的配色与模型路径；**不含任何数值属性**；经 `appearanceCatalog.ts` 解析 |
| 存档       | `localStorage` 键 `dimension-parkour.save.v1`         | 历史最高分 / 最远距离 / 累计金币 / 外观 / 设置；读写与迁移见 `src/app/SaveStore.ts` |
| 碰撞矩阵   | `src/core/collision/layers.ts`                 | 6 个层与相互作用集中定义                                   |

---

## 5. 脚本与工具约束

- `scripts/*.ts` 由 Node 直接执行（Node 26 原生类型剥离），因此**禁止**使用 `enum`、装饰器、参数属性、`namespace`，并且 import 必须写完整扩展名（`./foo.ts`），JSON 需用 `import ... with { type: 'json' }`。
- `scripts/` 只允许依赖 Node 内置模块与仓库内文件，**不得**新增 npm 依赖。
- 浏览器验证脚本（`smoke-browser.ts` / `smoke-throttle.ts`）用无头 Chrome/Edge + DevTools 协议；浏览器路径可用环境变量 `CHROME_PATH` 指定，调试端口可用 `SMOKE_PORT` 指定。
- 调试入口（`Autopilot`、`?autopilot=1`、`?turbo=N`、`?forceNoWebGL2=1`、`?startDistance=`、`?god=1`、`?fx=low|nobloom|nomsaa|high`、P7 的 `?skipMenu=1` / `window.__app.uiState` / `window.__app.forceFailForSmoke()` / P8 的 `window.__app.devSnapshot()`）只在开发构建生效，发布构建中剔除；F1 调试面板已在第三十批整体移除。`?startDistance=240` 仅用于让维度切换在数秒内发生（P4 冒烟验证），不改变正常从 0 起跑；`?god=1` 不判定障碍，仅用于浏览器验证；`?skipMenu=1` 让旧冒烟场景跳过主菜单直接开局；`?fx=` 切换画质档位（low = 关闭合成器与阴影，发布构建恒为 high）；`?autopilot=1` 开启自动驾驶，`?turbo=N` 每帧连跑 N 个 1/60s 真实固定步（上限 48，仅用于浏览器 3000m 自测快进）；`devSnapshot()` 为只读快照（state / player / world / dimension / difficulty / quality.renderStats / effects / audio / autopilot），冒烟与降速脚本据此断言。P3 的临时调试轨道（`?track=debug`）已在 P6 第三段删除。

---

## 6. 禁止事项（与需求硬约束一致）

- 不新增运行时依赖（运行时只允许 `three`）；开发依赖只允许 `vite`、`typescript`、`vitest`、`eslint`、`prettier` 及其必要插件。
- 不引入物理引擎、React / Vue、任何 UI 框架。
- ~~不使用实时阴影（统一用 blob 阴影）。~~ **2026-12-18 用户同意改为**：启用 PCF 实时阴影（2048² 太阳方向光贴图 + 冷色补光，跟随镜头锚点），blob 阴影保留作脚底接触阴影；见 `docs/BALANCE.md` §14.1。
- 运行时零网络请求：字体用系统字体栈，贴图程序化生成，模型走 `public/assets/models/*.glb` 本地打包。
- 不使用版权不明、未授权、NC / ND / SA 素材；CC0 / PD 可直接用，CC-BY 必须在 `README.md` 与 `docs/ASSET_PIPELINE.md` 登记作者、来源、协议与修改说明。
- 不写死坐标特判、不写死玩法数值、不做角色专属技能或隐藏数值差异。

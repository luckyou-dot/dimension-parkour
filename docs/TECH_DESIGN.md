# 技术设计（TECH_DESIGN）

> 《折界跑酷 / Dimension Dash》的架构说明与关键实现取舍。
> P5 第一段与第二段均已落码并提交（`138f29b` / `6f63431`）；计分、UI、音效在本文件增量补充。
> 阶段定义见 `docs/PHASES.md`，文件规范见 `docs/FILE_STRUCTURE.md`，数值依据见 `docs/BALANCE.md`，
> chunk JSON 格式见 `docs/CHUNK_FORMAT.md`。

---

## 1. 分层与依赖方向

```text
ui  ──▶ app ──▶ gameplay ──▶ core
                ▲
render ─────────┘   （只读 gameplay 状态 + 订阅 EventBus 事件）

assets / audio ──▶ app（被 app 装配，供 render / ui 使用）
```

| 层          | 职责                                                     | 禁止                                                 |
| ----------- | -------------------------------------------------------- | ---------------------------------------------------- |
| `core/`     | 纯数学、缓动、随机、碰撞几何                             | 不 import 业务模块、three、DOM                       |
| `gameplay/` | 速度、车道、玩家运动学、维度、碰撞判定、计分（P6）       | 不 import three / DOM / render / ui；只允许读 config |
| `render/`   | three 场景、相机、角色 / 赛道 / 风线视图                 | 只读玩法状态；不改写玩法数据                         |
| `ui/`       | 原生 DOM HUD 与界面                                      | 只读状态 / 订阅事件，通过 app 暴露的接口触发动作     |
| `app/`      | 装配、固定步长循环、输入、事件总线、存档（P7）           | 不写具体玩法规则                                     |

`app/config.ts` 是**唯一数值来源**，任何层都可以只读 import；`gameplay/**` 不得 import app 的其他模块。
单测与 headless 模拟（P8）能在 Node 里直接跑 `gameplay/` 是这套约束存在的根本原因。

---

## 2. 主循环与数据流

- `GameLoop`：`requestAnimationFrame` + 固定步长 `1/60s` 累加器；单帧 delta 上限 `0.1s`；
  渲染用 `alpha` 在「上一逻辑步 / 当前逻辑步」之间插值。
- 逻辑步（`App.fixedUpdate`）顺序固定：

```text
chunk 调度(ChunkSpawner.update) → 切点消费(consumeSwitch) → 维度管理器 → 速度钟(RunManager)
→ 车道 → 玩家(PlayerController) → 记录渲染插值状态 → HUD 切换预警 → 结算判定
```

- 渲染帧（`App.render`）顺序：

```text
插值 x / y / z / lead / blend → 角色视图 → chunk 视图(ChunkView.sync) + 切片截面
→ 相机（3D/2D 混合）→ 速度风线（3D 近景 `SpeedLines` + 2D 侧视 `SideSpeedLines`）→ HUD → 渲染
```

**为什么相机过渡在渲染帧读 `blend` 的插值值**：逻辑是 60Hz，显示器可能是 120/144Hz；
在逻辑里直接改相机会出现 16ms 的台阶。`DimensionManager` 提供逻辑步的 `phase / rotateProgress`，
`App` 用 `previousBlend/currentBlend` 做渲染插值后再交给 `CameraRig`。

---

## 3. 状态管理

### 3.1 PlayerState（P3）

8 个状态：`Run / Jump / DoubleJump / Fall / Slide`（互斥）+
`LaneChange / Stumble`（可叠加）+ `Dead`（终态）。时间类数据（土狼、跳跃缓冲、受击闪红）
不在状态机里，由 `PlayerController` 持有。

### 3.2 维度状态（P4）

`DimensionManager` 的状态：

| 量                                | 含义                                                                                     |
| --------------------------------- | ---------------------------------------------------------------------------------------- |
| `target` / `from`                 | 目标 / 起点模式；过渡一开始 `target` 就切换，渲染由 `phase` 表达                        |
| `rotateDuration` / `entranceDuration` | 3D→2D 0.85s / 0.95s（2026-12-16 由 1.30s 缩到 0.95s）；2D→3D 无转镜 / 1.10s |
| `elapsed`                         | 0→转镜 + 登场；`phase` 由此判定 `stable` / `rotate` / `entrance`                         |
| `rotateProgress` / `entranceProgress` | 各自 **SmoothStep** 0→1：转镜驱动相机圆弧与投影，登场进度供面板 / 测试                |
| `entranceTime`                    | 登场 **线性** 0→1：驱动缓入缓出速度曲线与缓拍锚点（中段镜头 / 跑道 30%）的推进进度        |
| `protectionElapsed`               | 0→`max(0.5s, 转镜 + 登场 + 0.15s)`（3D→2D 1.95s / 2D→3D 1.25s）；期间 `obstacleChecksEnabled = false` |
| `convergeElapsed`                 | 0→0.15s；2D 锁中道时 x 从切换瞬间位置收束到 0                                            |

转镜结束是**切点**：`cutReached` / `consumeCut()` 只返回一次 true，由 `App` 原子切换切片裁剪、
3D 网格 / 2D 代理可见性与 HUD 徽章；`flash` 为切点三角包络（前 0.10s / 后 0.15s）。
转镜进度 `rotateProgress` 仅在转镜阶段从 0 增到 1，登场 / 稳定态直接 0 / 1；
`App` 用它派生的连续量（如风线淡出）计算风线强度，不再驱动投影或裁剪。

### 3.3 StateMachine（P7 已落码）

`src/app/StateMachine.ts`（纯类，不依赖 DOM / three，可单测）：把 `App` 原来的 `paused` / `resultsShown` 布尔收编为
显式状态：`boot → menu → playing → paused → results`，另加 `settings` / `howto` 两个覆盖页。
（2026-12-18 单外观后移除 `appearance` 状态与外观选择界面；主菜单不再有外观选择入口。）

- 转移表（非法流转抛 `StateTransitionError` 且不改状态，绝不静默卡死）：
  - `boot → menu`
  - `menu → howto | settings | playing`
  - `playing ↔ paused`（Esc）；`paused → playing`（继续 / 重开）/ `menu` / `settings` / `howto`
  - `playing → results | paused | menu | settings | howto`；`results → playing`（重试）/ `menu`
  - `settings` / `howto` 是覆盖页：从 `menu` 或 `paused` 打开，`overlayOrigin` 记住来源，返回时回到来源态
- `App` 中 `stateMachine.on(onStateChange)` 驱动界面显隐 + 主循环启停：
  - `playing` 时 `loop.start()`；`paused` 时 `loop.stop()`（距离 / 速度 / 计时一起冻结）；`menu` 时 `loop.start()` 仅渲染（`fixedUpdate` 在非 playing 直接 return，世界静止）；
  - `results` 由 `PlayerController.resultsReady` 触发 → `save.recordRun()` 写入存档 → `stateMachine.go('results')` → `ResultsScreen.show(snapshot)`。
- 键位：`Esc` 在 `playing` 进入暂停 / 在 `paused` 继续 / 在 `settings` / `howto` 返回来源；
  `R` 在 `results` 重试（`Enter` 也可）；`Enter` 在 `menu` 开始跑酷；`W / S / A / D` 只在 `playing` 生效。
- dev-only：`?skipMenu=1` 加载后直接进 `playing`（旧冒烟场景 p4/p5/p6/p6b/p6c 用；发布构建恒为 `false`）。
- 校验：`tests/unit/app/stateMachine.test.ts`（转移表、非法流转、覆盖页来源、订阅 / 重置）。

### 3.4 存档与设置（P7）

- `src/app/SaveStore.ts`：localStorage 键 **`dimension-parkour.save.v1`**（`SAVE_KEY`）。
  - 数据：`version`（=1）、`bestScore`、`bestDistance`、`totalCoins`、`appearance`、`settings`（`masterVolume` 0..1 / `screenShake` / `reduceMotion`）。
  - 读：JSON 解析失败 → 重置并写回；`version` 缺失（v0）→ 迁移（保留可识别字段、写回 v1）；`version` 为未知值 → 安全重置；非法字段逐项回退默认值（非负、只接受已知外观 id、音量钳制 0..1）。
  - 写：`storage.setItem` 抛错（隐私模式 / 配额满）忽略、保留内存状态；`storage` 可为 `null`（无 localStorage）。
  - `recordRun({ score, distance, coins })`：最高分 / 最远距离取 max，累计金币累加（附录 A8：累计金币只做展示；2026-12-18 起只保留棱镜一个外观，默认解锁）。
- `src/app/Settings.ts`：`DEFAULT_SETTINGS`（音量 0.8 / 屏幕震动开 / 减少动态效果关）、`sanitizeSettings`、`withSetting`。主音量自第二十五批起实时驱动 `AudioManager`；屏幕震动 / 减少动态效果仍只保存与展示，实际效果留到 P8 `Effects`。
- `src/ui/texts.ts` 是全部界面文案的唯一来源（中文；外观名 / 英文代号来自 `appearances.json`）。

### 3.5 外观（P7；2026-12-18 起只保留棱镜）

- 数据：`src/gameplay/appearances.json` → `src/gameplay/appearanceCatalog.ts`（`APPEARANCES`、`appearanceById`、`resolveAppearanceId`、`APPEARANCE_FIELDS`）。只含视觉（`palette` 4 色 primary / secondary / accent / shadow + `model` 路径），**不含任何玩法数值**；2026-12-18 起已移除不再使用的 `entrance` / `silhouette` / `tagline` / `trail` 字段。
- **2026-12-18 用户决定只保留「棱镜 · Prism」**：重锚 Anchor / 幽狐 Wisp 已删除（`anchor.glb` / `wisp.glb` 删除），`AppearanceId = 'prism'`、`APPEARANCES` 单条；`resolveAppearanceId` 把旧存档里的 `anchor` / `wisp` / 中文名 / 未知值一律安全回退到 `prism`。
- 外观只影响表现：碰撞体与操作共用同一套控制器与碰撞胶囊（`CONFIG.player`）；`tests/unit/gameplay/appearanceParity.test.ts` 锁定单外观目录、旧 id 回退与空世界 180 步轨迹逐位一致。
- 模型：`src/assets/AssetLoader.ts`（`GLTFLoader` 加载 `public/assets/models/prism.glb` + `SkeletonUtils.clone` 克隆；失败 / 缺失返回 `procedural`）→ `src/assets/ProceduralCharacter.ts`（与 GLB 同名的 6 个关节部件 `prism_torso / prism_head / prism_arm_l / prism_arm_r / prism_leg_l / prism_leg_r`，原点在关节枢轴、同 4 材质、同色合并，仅作占位 / 兜底）。GLB 自 2026-12-18 第四批起为分部件可动人形（6 节点 / 3144 三角面 / 高 1.86m），详见 `docs/ASSET_PIPELINE.md`。
- `PlayerView`：`group` 挂外观模型，`setCharacter(root, appearance, source)` 替换、按节点名找 6 个部件、给每个唯一 `MeshStandardMaterial` 注入菲涅尔轮廓光并记录基础自发光（受击闪红沿用）；滑铲纵向压缩、blob 阴影色调随外观；`aura`（加色柔光 Sprite + 5 枚绕身浮游八面体晶片，不随身体压缩，颜色取 `palette.primary` / `accent`）+ 地面光环 / 速度拖尾 / 落地冲击环；程序化骨骼动画（摆腿摆臂 / 躯干头扭转 / 腾空分腿 / 滑铲前伸 / 待机呼吸）只读 `PlayerViewState`。
- **2026-12-18 单外观后移除外观选择入口与界面**：主菜单只保留「开始跑酷 / 操作说明 / 设置」；`AppearanceScreen`（`src/ui/screens/Appearance.ts`）、`appearance` 状态、对应 `TEXTS.appearance` / CSS（`.appearance-*`）与 UI 动作回调（`onOpenAppearance` / `onSelectAppearance` / `onCloseAppearance`）已删除；主菜单仅展示「当前外观 棱镜 · Prism」。
- 资产校验：`scripts/check-assets.ts`（零依赖解析 GLB：1 unit = 1m / 原点在脚底 / **面朝 +Z** / 无 animations & skins / 有网格 / 全部 primitive 带 UV / 7 材质 28 张 PBR 贴图齐全且内嵌无外链；`EXPECTED = ['prism']`）。规范与流程见 `docs/ASSET_PIPELINE.md`。

---

## 4. 碰撞层与矩阵（P3 落码）

`core/collision/layers.ts` 定义 6 个环境层：

| 层        | 2D  | 3D  | 语义                                 |
| --------- | --- | --- | ------------------------------------ |
| `world`   | ✓   | ✓   | 实体阻挡：地面、天花板、低梁、立柱   |
| `hazard`  | ✓   | ✓   | 命中触发 Stumble（实体 + hazard 则接触即失败） |
| `trigger` | ✓   | ✓   | 触发区域：弹跳板（P6）               |
| `pickup`  | ✓   | ✓   | 金币 / 星星（P6 第二段）             |
| `phase2d` | ✓   | —   | 2D 相位墙（P6，下带 / 上带）         |
| `phase3d` | —   | ✓   | 3D 相位墙（P6）                      |

矩阵不是「层 × 层」互斥表，而是「该层在哪个维度激活、命中后的语义」（`blocking / hazard / pickup / trigger` 四个标志）。
`solids / hazards / lethalHazards / triggers` 四个列表（外加第十六批的 `projectileHazards` 飞行物致命盒）由 `ChunkWorld` 每步从激活 chunk 的障碍实例收集
（静态障碍的盒创建时算好，动态障碍每步按世界时间 / 玩家探针推进；飞行物作为附加碰撞源一并收集，见 §6.2）。
2026-12-19 第十八批起飞行物不再走 `hazard` 列表，改为单独的 `projectileHazards`：`PlayerController.checkHazards` 最先扫它，
扫掠命中即 `die('hitProjectile')`（结算原因「被导弹击中」），与轻障碍的 Stumble / 连续受击完全解耦。
**碰撞层与维度切换解耦**：切换维度时只切输入与相机，不改碰撞层的激活集合；
`phase2d / phase3d` 的激活由 `ChunkWorld.setMode(mode)` 按 `isLayerActiveInDimension` 过滤。

盒可以带 `obstacleId`（来源障碍的稳定标识 = `chunk.index × 64 + chunk 内序号`）：动态障碍每步生成的新盒
靠它被认成「同一个障碍」，见 §6.1。

---

## 5. 维度系统（P4）

### 5.1 排期：ChunkSpawner（P5 起；原 `DimensionDirector` 已删除）

排期与生成是一体的：没有独立的「维度导演」。`ChunkSpawner.update(playerZ)` 维护玩家周围的 chunk
（前方 `chunk.lookAheadDistance = 190m`、身后 `recycleBehindDistance = 40m`），并负责换维排期。
生成前沿永远不越过「下一次未定案切点的候选边界」，所以暂存的目标模式内容一定还没进入玩家视野，丢弃它不会造成画面跳变。

- 距上一次切换（或起点）取 **90–130m 随机整数**（`dimension.minInterval / maxInterval`，2026-12-20 第二十四批由 60–90m 拉长）；
  候选切点 = `锚点 + 间隔` 之后的**第一个真实 chunk 边界**（真实长度 20–40m，不再是 P4 的 20m 虚拟边界）。
- **切点必须落在出口斜率为 0 的直线边界**：2D / safe 段必须直线，弯道中途切换会留下折角。
  前沿到达候选边界时出口斜率不为 0，就先补一段衔接 chunk（`connectorDefinition`：入口斜率 = 上一段出口斜率、
  出口斜率 0、无障碍）回到直线，并记为 `deferred`。
- 切换点安全性（**构造保证**，2026-12-13 由「沿边界扫描选点」改为「切点前补进场段 + 切点后剔除落地窗内障碍」）：
  `switchSafety.ts` 是纯函数模块，导出 `switchProtectionDuration` / `computeSwitchSafetyWindowLength` /
  `computeSwitchApproachLength` / `hasObstacleInRange` / `cullObstaclesInWindow` 与 `StagedChunk` 类型
  （`isSwitchLandingSafe` / `switchLandingClearance` 已删除，`SwitchObstacle` 不再有 `lane` 字段）。
  - 落地安全窗长度仍 = `run.speed × (switchProtectionDuration(mode) + switchReactionLead 0.4s)`：
    11 m/s 下 3D→2D = 11 × (1.95 + 0.4) ≈ **21.45m**（2026-12-16 登场缩短后）、2D→3D = 11 × (1.25 + 0.4) ≈ **18.2m**。
  - 定案流程（`ChunkSpawner.resolveCandidate`）三步：
    ① 候选边界出口斜率 ≠ 0 → 补衔接 chunk（规则不变，记 `deferred`）；
    ② **切点前净空**：候选边界前 `run.speed × dimension.switchApproachLead`（`switchApproachLead = 0.6s` → **6.6m**）内有障碍
       → 在该边界追加一段**等长无障碍直线进场段**（chunk id `switch-approach`，dimension `safe`，`curve: null`，无障碍，
       入口 / 出口斜率 0；长度 6.6m 短于 `chunk.minLength` 20m，只在运行时构造、不经 `ChunkValidator`），
       切点推进到该段末端并记 `deferred`；进场段本身无障碍，因此**最多推迟一次**；
    ③ **切点后净空由构造保证**：暂存（staged）内容里凡与落地窗 `[切点, 切点 + 窗长]` 相交的障碍**一律剔除**
       （不区分车道；含 `gap / low_bar / pillar / iron_frame / guardrail`；相交判定 `half = depth/2 + CONFIG.player.radius`，
       区间 `(start, end)` 贴边不算），窗外障碍原样保留；随后提交为激活 chunk。
  - 相交判定是**唯一**的距离判断（生成器与测试共用），不再按「目标模式的相关车道」判定。
  - `SwitchAdjustment` 由 `'normal' | 'deferred' | 'bestEffort'` 简化为 **`'normal' | 'deferred'`**；
    `dimension.maxSafetyScanDistance` 与扫描状态（`firstCandidate` 等）已删除，**不再有兜底硬切**。
- 保护期物理语义保持不变：过渡保护期间仅跳过 hazard / lethal，**坠落（断崖）与被 world 实体阻挡仍结算**；
  掉坑 / 卡墙由「切点前无障碍进场段 + 落地窗内障碍剔除」在构造阶段消除。
- 取舍：每次换维前后都有一段无障碍区——3D→2D 约 6.6 + 21.45 ≈ 28m、2D→3D 约 6.6 + 18.2 ≈ 25m，
  换维间隔 2026-12-20 第二十四批已拉长为 90–130m（第二十二批前为 60–90m）；同日「障碍密度提高」一轮已加密 chunk 内容
  （3D 每 chunk 5 个、2D 每 chunk 4–5 个）并压缩了这三项余量，详见 `docs/BALANCE.md` §7 / §8。
- 起始 3D，第一次切 2D，之后交替；`ChunkSpawner` 默认种子 `20261213`（测试 / 文档基准）——
  第三十一批起正式游玩每局由 `App.beginRun` 调 `randomSeed()` 生成新种子：`spawner.reset(startDistance, seed)`、`projectiles.reset(seed)`、`pickups.reset(seed)` 同步换种子，每局轨道、高台、导弹时序与拾取物都不同；同一种子 `reset(startDistance, seed)` 后仍完全可复现。
- `upcomingSwitch` 返回下一个已定案切点 `{ distance, mode, adjustment }`（候选边界还没生成到时为 `null`）；
  `consumeSwitch(distance)` 到达切点返回目标模式且只返回一次。预警由 `App` 按
  `(plan.distance − z) / run.speed ≤ warnLeadTime(1.5s)` 判定，不额外维护计时器。
- 清单在构造时校验一次（`validateChunk`）：不合规的 chunk 记 `console.error` 并跳过；
  池里没有入口斜率匹配的 chunk 时回退到衔接 chunk。
- **没有任何手动切换入口**：输入层只映射 W/S/A/D/Esc/R，调度器是唯一的切换来源。

### 5.2 过渡与输入：DimensionManager

| 项        | 值                                                                                                           |
| --------- | ------------------------------------------------------------------------------------------------------------ |
| 过渡时长  | **两段式**：3D→2D 转镜 **0.85s** + 登场 **0.95s**；2D→3D 无转镜 + 登场 **1.10s**，转镜 SmoothStep、登场锚点用线性 `entranceTime` |
| 过渡保护  | `max(0.5s, 转镜 + 登场 + 0.15s)`（3D→2D 1.95s / 2D→3D 1.25s），期间 `PlayerController` 跳过 hazard / lethal 判定 |
| 2D x 收束 | 0.15s，从切换瞬间的 x 收束到 0，之后锁 0                                                                     |
| 2D 变道   | A/D 无效；`LaneSystem.snapToCenter()` 立即归中                                                               |
| 切回 3D   | x 保持 0，登场（1.10s）结束后开放 A/D                                                                 |
| 速度      | 不重置；`RunManager` 不感知维度，全程恒定 11 m/s，切换前后速度连续                                             |

实现细节：

- 切到 2D 的同一逻辑步：`beginSwitch('2d', lanes.x)` 先捕获收束起点，再 `lanes.snapToCenter()`。
  因此 `LaneSystem` 立刻回到中道，而玩家可见的 x 由 `DimensionManager.constrainLaneX()` 插值，
  切回 3D 时不会突然弹回旧车道。
- 过渡保护不是受击无敌：只跳过障碍判定，坠落（脚下无地面）仍然结算；
  同一个逻辑步里被实体挡住时，位置照常夹停。

### 5.3 相机：追尾 3D ↔ 正交侧视 2D（方案 A）

**一台 `PerspectiveCamera`，其 `projectionMatrix` 在透视与正交之间插值**：
3D 是角色后方 10m、高 4.2m 的追尾相机（FOV 58°，注视前方 18m），2D 是 -X 方向、
正交半高 6.2、距离 16 的侧视。换维拆成两段：`rotate`（转镜）→ `entrance`（目标模式内登场），
切点 = 转镜结束帧。转镜阶段相机沿**绕角色的圆弧**从源姿态转到目标姿态，视线 yaw / pitch 与投影矩阵
同步插值，转镜结束时投影精确到达 0 / 1；登场阶段投影已固定，只调整目标模式的构图。
相机路径在房间近侧上方，不穿墙。

**两种登场（缓拍，中段 30%）**：登场阶段镜头与跑道按「缓入缓出」曲线推进——前 0.22s 由 100% 平滑降到 30%、
中段保持、末 0.28s 平滑回到 100%，因此切点与结束帧的镜头速度都与正常前进连续（无急刹 / 猛加速）；
角色按脚本速度跑（`relative / entranceDuration + 缓拍比例 × run.speed`），结束帧精确落在稳定构图，
随后角色、跑道、镜头同速：
- **3D→2D**：转镜终点把角色放在画面左边缘约 6%（前视距离由宽高比反推
  `entranceEdgeLookAhead = orthoSize × aspect × (1 − 2 × entranceScreenX2d)`，16:9 约 9.7m）；
  登场锚点 `z − (edgeLookAhead − side.lookAhead) × entranceTime` 推进，角色跑到前视
  `side.lookAhead = 4.2m` 的相对位置，稳定在屏幕左侧约 31%（16:9，实测 30.95%）。
- **2D→3D**：无转镜，切换瞬间相机即在角色身后 `entranceBehind3d = 2.5m`、朝 +Z（瞬时投影 / 机位切换由切点闪光遮盖），角色在镜头前方但纵向出画（屏位 `--`）；
  登场锚点 `z − (chase.distanceBehind − entranceBehind3d) × entranceTime` 推进，相机相对角色退到
  `z = 角色 z − 10m` 的追尾位，角色从画面下缘进入并稳定在屏幕中央 50%±3%。

| 项          | 值                                                                                                        |
| ----------- | --------------------------------------------------------------------------------------------------------- |
| 3D 投影     | Perspective，FOV 58°（固定；16:9 水平约 89°）                                                             |
| 3D 相机     | `(0, 4.2, cameraZ − 10)`，注视 `(0, 1.2, cameraZ + 18)`                                                   |
| 2D 投影     | Orthographic，半高 6.2（竖向 12.4m）                                                                      |
| 2D 相机     | `(-16, 3, cameraZ + 4.2)`，注视 `(0, 3, cameraZ + 4.2)`                                                   |
| 2D 视口     | lookAhead 4.2m：角色稳定在画面左约 31%；16:9 下前方可视约 15.2m                                           |
| 3D→2D 登场  | 切点角色 6%（entranceEdgeLookAhead 约 9.7m）；缓拍锚点推进，前视 9.7 → 4.2m，角色 6% → 31%               |
| 2D→3D 登场  | 切点相机 `(0, 4.2, 角色 z − 2.5)` 朝 +Z，角色纵向出画（屏位 `--`）；缓拍推进到追尾位，下缘 → 50%±3%      |
| 缓拍比例    | 登场速度曲线：前 `entranceSlowRampIn = 0.22s` 缓入、中段 `entranceSlowFactor = 0.3`、末 `entranceSlowRampOut = 0.28s` 缓出；切点 / 结束帧速度均为 100% |
| 过渡        | 3D→2D 转镜 0.85s + 登场 0.95s；2D→3D 无转镜 + 登场 1.10s，转镜 SmoothStep、登场锚点线性             |
| 近 / 远平面 | 0.1 / 400                                                                                                 |
| 裁剪 / 闪光 | 切点原子切换裁剪（3D 关闭 → 2m）；切点闪光为三角包络（前 0.10s / 后 0.15s）+ 「降维 / 升维」        |

透视矩阵与正交矩阵在 `CameraRig` 里预先算好（`Matrix4.makePerspective` /
`makeOrthographic`）。**只有转镜阶段的中间值**才按 rotateProgress 逐元素 lerp 并写入
`camera.projectionMatrix` / `projectionMatrixInverse`；转镜结束与登场 / 稳定态直接使用精确的
透视或正交矩阵。这样 2D 端是真正的正交平面：地面顶面收成一条边、障碍代理压平；3D 端是真正的透视追尾。

> 逐元素混合会让「角色所在深度」的缩放先变小、到端点再快速放大（角色看起来从画面下方冒出再弹回）。
> 因此转镜中间值会按角色所在深度重新归一化 x / y 缩放：参考深度处的缩放随 rotateProgress 线性变化，
> 角色屏高全程约 14.5%、脚底稳定在地面上方约 26%。投影精确到 0 / 1 时不做归一化
> （失败慢镜头下角色可能在相机身后）。

**为什么 2D 是正侧视而不是沿 +Z 正对**：这是一款沿 +Z 前进的跑酷。若 2D 沿 +Z 看，
障碍会与角色在屏幕上重叠、无法判断距离；正侧视（屏幕右 = +Z）才能用横向位置表达「还有多远」。
3D 是车后追尾，看到三条车道与前方障碍，和 2D 侧视相差约 90°。

**过渡时间线**：

| 阶段 / 进度       | 发生什么                                                                 |
| ----------------- | ------------------------------------------------------------------------ |
| rotate 0→1（3D→2D 0.85s / 2D→3D 无转镜） | 相机沿圆弧转到目标姿态，yaw / pitch 与投影同步插值；风线在转镜内淡出 |
| 切点（rotate=1）  | 投影精确到 0 / 1；裁剪（3D 关闭 ↔ 2m）、3D 网格 / 2D 代理可见性、HUD 徽章原子切换；闪光开始收尾 |
| entrance 0→1（3D→2D 0.95s / 2D→3D 1.10s） | 投影固定，镜头 / 跑道按缓入缓出曲线推进（0.16s 降到 20% → 平台 → 0.20s 回到 100%，切点 / 结束无缝）：3D→2D 前视 entranceEdgeLookAhead → 4.2m（屏位 6%→31%）；2D→3D 相机从角色身后 2.5m 退到追尾位（屏位 `--`→50%）；结束帧精确对齐稳定构图 |
| 闪光              | 切点前 0.10s 升到 1、切点后 0.15s 收到 0（三角包络）                     |

**失败慢镜头**：玩法 `player.lead` 上限仍是 7.5m（`docs/BALANCE.md` §5.4），2D 身后约 6m、
3D 追尾在角色后 10m；相机层按 `deathLeadScale = 1.2` 放大前移量（9m），即可在 lead 走满前
把角色甩出画面。玩法数值与 `cameraLead`（落后量）不变，结算仍等 lead 走满并停留 `resultsDelay` 后才出现。

### 5.4 场景：chunk 视图与主题外观（P5 第二段）

P4 的体素房间（`TrackView` + `CorridorView`）已删除，P5 起场景完全由 chunk 驱动：`ChunkView` 按
`chunk.index % 16` 复用槽位，每个槽位是一段沿中心线铺设的路面 ribbon 加实例化装饰，障碍由
`ObstacleViewFactory` 创建；主题化外观（调色板 / 路侧 / 远景 / 路面细节）由 `ThemeManager` +
`src/render/themes/` 提供。

| 元素     | 做法                                                                                           |
| -------- | ---------------------------------------------------------------------------------------------- |
| 路面顶面 | 固定顶点数的 ribbon（每 `sampleStep = 2m` 一行），按 chunk 的中心线与切线重写顶点，法向偏移保证等宽；不重新分配几何体 |
| 地板侧壁 | 近 / 远两侧各一条 ribbon（`floorWidth = 30m` 两侧，从地面到 `floorThickness`）；2D 侧视下近侧侧壁是地面厚度的主要表现 |
| 边轨     | 赛道两侧各一条细 ribbon（`trackWidth` 边缘内缩 0.05m）                                          |
| 车道虚线 | `InstancedMesh`，周期 3m（虚线长 1.6m），沿**绝对 z** 摆放；相邻 chunk 在边界处斜率相同 → 无缝衔接 |
| 速度带   | `InstancedMesh`，周期 6m，**V 形纸雕箭头**（`createChevronGeometry`，指向 +Z），横跨赛道 86%、长 1.3m |
| 边柱     | `InstancedMesh`，周期 12m，赛道外沿（`postOffset = 4.06m`）；挂裁剪平面 → 位于 2D 切片（±2m）之外，2D 下被裁掉、只在 3D 可见 |
| 路面细节 | `top`（赛道 + 地板顶面）与 `verge` 条带带 uv：`u` 横跨宽度 0→1、`v = z / 30` 取**绝对 z** → 相邻 chunk 无缝；`floorTop` 用 `createRoadTexture` 纸砖贴图（repeat 7.5 → 4m 平铺）；`surface` 拼贴 overlay 只铺 8m 赛道内（`y = groundY + 0.006`，`polygonOffset -1`，opacity 0.22）；草地 `verge` 用 `createMeadowTexture`（双面材质，修复左右绕向相反导致单侧被背面剔除）|
| 路侧元素 | 绝对 z 每 10m 一个槽位、左右各一个，`|offset| ∈ [10, 13.4]` 沿中心线法向摆放，缩放 0.8–1.22，12% 留空；每类元素一个 `InstancedMesh`（第十六批 **17 类**：拱门 / 圆形纸树 / 樱花树 / 松树 / 柏树 / 枫树 / 小屋 / 联排小铺 / 谷仓 + 筒仓 / 风车 / 灯塔 / 热气球 / 旗杆 / 彩旗架 / 集市箱 / 水井 / 花车） |
| 前景元素 | 绝对 z 每 6m 一个槽位、左右各一个，`|offset| ∈ [6.1, 8.7]`，缩放 0.82–1.28，20% 留空；**7 类**（花丛 / 草丛 / 栅栏 / 蘑菇 / 灌木 / 岩石 / 向日葵）；只属表现层；投射并接收实时阴影 |
| 2D 街景   | `slot.chunk` 记录占用 chunk：`setView2d(true)` 时把**同一批**路侧 / 前景实例化网格重排到赛道后方（+x）当侧视纸雕街景（路侧 2.9m 周期 / 留空 8% / +x 8.6–12.8m / scale 0.56–0.9 / 面向 -x；前景 2.15m / 12% / +x 5.3–7.1m / 0.72–1.04；容量 roadside 17 / foreground 22），切回 3D 再重排回两侧；2D 下不再只剩空跑道 |
| 远景层   | 纸雕白昼 **6 层**剪影（雪线远山 `alpineRidge` 96 段 68m / 蓝绿山脉 58m / 缓丘 49m / 清晰尖顶树线 120 段 41m / 近丘 34m / 草坡 27m，视差 0.10 / 0.24 / 0.40 / 0.56 / 0.72 / 0.86）；每层 4 个 mesh（±X 两侧各两份副本）；`wrap = (parallax·cameraZ) mod L`、`z0 = cameraZ − L/2 − wrap`（`L = 240`）；不进雾；2D 下纵向缩放 `BACKDROP_SCALE_2D = 0.36` |
| 地板外田野 | 360m 纸雕拼布农田平面（`createOuterFieldTexture`：4×4 有机田块 / 田垄 / 树篱田埂 / 蜿蜒纸河，45m 平铺），`y = -0.045` 跟随 `(centerline, cameraZ + 100)`；2D 隐藏（避免侧视出现一条横线）|
| 3D 纸云  | `InstancedMesh` 10 朵顶点色团云（顶点色烘亮面奶油白 + 底面淡蓝灰），`rel = 40 + mod(zBase − 0.92·cameraZ, 230)`，随相机以 0.92 倍速后退循环；`fog: false`、`depthWrite: false`、`renderOrder 1` |
| 障碍     | `ObstacleViewFactory`（P6 第一段起，取代 `ObstacleVisual`）：共享单位盒 / 单位平面 / 圆锥 / 圆盘与材质，创建只分配 `Object3D`；根节点放在「中心线 x + 车道偏移」并绕 Y 旋转中心线切线角，碰撞中心与显示严格对齐；动态障碍（激光 / 摆锤 / 移动块 / 崩塌平台）每帧 `update(worldTime)` 同步 |

**主题与归属**（2026-12-17 起收敛为单一主题「纸雕白昼」；原三主题循环 / 800m 切换 / 0.5s 过渡已按用户要求删除）：

- 只有一个主题：`src/render/themes/PaperDaylight.ts`（`THEMES = [PAPER_DAYLIGHT]`、`themeAt(0)` 恒返回它）；
  霓虹折纸 / 水墨宣纸两套主题、主题切换过渡与 `p5-theme` 冒烟场景均已删除。
- 主题定义在 `src/render/themes/`：`types.ts`（`ThemePalette` / `RoadsideElement` / `BackdropLayer`）、
  `geometry.ts`（`mergeParts` 支持顶点色 / `createRidgeSilhouette` 山脊剪影）、
  `surfaceTextures.ts`（拼贴 overlay、纸纤维颗粒、纸砖 / 草坪 / 拼布农田、地板侧壁纸层、天空渐变与导弹预瞄贴图）、
  `PaperDaylight.ts` 与 `index.ts`。
- `ThemeManager` 构造时一次性应用调色板：`scene.background = 天空渐变贴图`（第十六批 512²：多段晴空渐变 + 右上暖阳光晕 / 16 瓣长短放射光芒 / 日轮 + 两层天际卷云带 + 九朵立体层叠纸云 + 5 只纸鸟 + 颗粒）、
  雾（`0xf6e7cf` 48–185）、半球光 1.08 / 太阳光 2.7、冷色补光 0.52、共享赛道材质；`reset()` / `update(cameraZ, centerline, view2d)` 更新 6 层远景视差、地板外田野平面与 3D 纸云；`Renderer` 后期调色（泛光 0.46 / 阈值 0.72 / 饱和度 1.15 / 暖色 0.052 / 暗角 0.46 / 颗粒 0.018 / 曝光 1.08）。
- 路侧、前景取 `themeAt(0)` 按绝对 z 摆放（`ChunkView`）；远景 **6 层**（雪线远山 68m / 蓝绿山脉 58m / 缓丘 49m / 尖顶树线 41m / 近丘 34m / 草坡 27m，视差 0.10 / 0.24 / 0.40 / 0.56 / 0.72 / 0.86）按相机循环平移，2D 下纵向缩放到 `BACKDROP_SCALE_2D = 0.36`。
- **2D 街景退后（第十九批）**：2D 视角下路侧 / 前景的实例网格切到 `mutedBackdropGeometry`（顶点色饱和度 → 0.72、向暖白 `(0.95, 0.86, 0.72)` 混合 0.16；原几何共享一份克隆，切回 3D 恢复），同时 `ThemeManager` 把雾范围按 `view2d`（`blend2d`）插值到 `20.4–44m`（`FOG_2D_NEAR` / `FOG_2D_FAR`）：切片内障碍距相机约 18m 不受雾影响，街景（`+x 5.3–12.8m`，距相机约 21–29m）获得 5–35% 暖白纸雾；远景层与天空 `fog: false` 不受影响。`chunkView.test.ts` 锁定降饱和变体与雾切换。
- **2D 天空色 `sky2d`**（`0xf3ead8`）：单主题下背景始终是天空渐变贴图，`sky2d` 字段保留给单测「2D 天空不比 3D 背景暗」的约束（`themeVariant.test.ts`）。
- **路侧只属于表现层**：不进碰撞层、不挂裁剪平面、不占用 `|x| < 2` 的中央切片；2D 切片视图下不隐藏，而是由 `ChunkView.setView2d` 重排到赛道后方（+x）当侧视纸雕街景（相机在 -X 侧，道具在 +x 更远、被角色 / 障碍遮挡）。
- **路侧元素（第十六批重写）**：**17 类**纸雕元素（拱门 / 圆形纸树 / 樱花树 / 松树 / 柏树 / 枫树 / 小屋 / 联排小铺 / 谷仓 + 筒仓 / 风车 / 灯塔 / 热气球 / 旗杆 / 彩旗架 / 集市箱 / 水井 / 花车）+ **7 类近景前景**（花丛 / 草丛 / 栅栏 / 蘑菇 / 灌木 / 岩石 / 向日葵），多色零件用顶点色烘焙进同一几何，
  共享一个 `MeshStandardMaterial({ vertexColors: true, map: paperGrain, side: DoubleSide, roughness: 0.93 })`；每类一个 `InstancedMesh`，投射并接收实时阴影；路面积木 `receiveShadow = true`、边柱与前景 `castShadow = true`。
- **障碍双风格**（`obstaclePalette.ts` + `ObstacleView`）：3D 维度 = `MeshStandardMaterial` 体积感 + 自发光（`PAPER_3D`：朱红 / 赭黄 / 牛皮纸色）；
  2D 维度 = `MeshBasicMaterial` 扁平纸片 + 白色描边（`EdgesGeometry` 的 `LineSegments` 作为盒体子节点）+ 另一套调色板。
  只剩纸雕白昼一套主题（`OBSTACLE_THEME_STYLES.paper`：3D / 2D 两套调色板，3D 自发光系数 0.3）；
  `ObstacleViewFactory.create(obstacle, dimension, theme = 'paper', centered)` 仍按「维度」缓存整套材质；3D 真实几何 `castShadow / receiveShadow = true`（洞面与 2D 代理除外）。
  由 `tests/unit/render/obstacleDimension.test.ts` 锁定。
  **2D 下所有障碍都用切片内侧面的扁平代理**（`userData.part = 'proxy'`，位于 `x = sliceHalfWidth − 0.05`、朝 −X、**一律带白色描边**），
  真实几何只在 3D 显示：2D 锁中道后三条车道都会撞上，而轻障碍的真实厚度只有 0.14–0.18m，侧视会退化成细线。
  **2026-12-20 第十九批（2D 可读性，组合方案 C）**：
  - 2D 专属高可见配色 `PAPER_2D`（场景街景中不出现的「墨黑 + 警示色」，第二十一批起同时避开车道色系）：致命（`lowBar` / `pillar` / `entity` / `wall` / `gapEdge`）= 警示玫红 `0xff2e88`（叠加墨黑 `0x17121f` 条带），`beam` `0xff4ba0`，轻障碍 `slow` = 亮冷青 `0x17b6d9`，`frame` `0x2b2233`，`pad` `0x2ecf7a`，`crumble` `0x9a6be0`，`gap` `0x17121f`；对应 3D 调色板 `PAPER_3D` = 洋红 `0xd81e86`（致命全部）、亮冷青 `0x16accb`（`slow`）、墨紫灰 `0x443858`（`frame`）、翠绿 `0x28b477`（`pad`）、亮紫 `0x8460dc`（`crumble`）、`0x2b2118`（`gap`）——旧橙 / 琥珀 / 牛皮纸棕 / 2D 明黄都会与车道暖米 / 赭橙 / 砖红 / 藏青虚线撞色；
    **所有 2D 代理（无论 chunk 属于 3D 池还是 2D 池）一律用 `PAPER_2D`**（`createStyle` 的 `proxyPalette` 恒取 `obstaclePaletteFor('2d', theme)`，代理材质不透明）；3D 真实几何仍用 `PAPER_3D`。
  - 厚奶油白描边：`proxyMesh` 返回 Group = 彩色面片（保留 1px 白细线勾内缘）+ 后置外扩 `PROXY_OUTLINE_WIDTH = 0.07m` 的奶油白 `0xfff8ea` 背板；`proxyBand` 叠墨黑警示条带；`groundBand` 在障碍底部叠语义色贴地警示带（高 0.14m、带白框）；`sectionHalo` 给断崖 / 崩塌平台断面加白框。轻障碍细构件在 2D 视觉上加粗（铁架立柱 0.16m / 护栏横栏 0.78×0.22m / 锯齿底宽 0.28m），避免被厚描边吃掉。
  - 2D 背景退后：`ChunkView` 在 2D 视角把路侧 / 前景实例换成顶点色降饱和 + 暖白混合变体（`mutedBackdropGeometry`，WeakMap 缓存，切回 3D 恢复原几何）；`ThemeManager.updateFog2d` 把雾压近到 `20.4–44m`（按 `view2d` 插值，3D 恢复 48–185）：障碍不受雾影响，街景按距离获得 5–35% 暖白纸雾；天空背景与远景剪影（`fog: false`）不受影响。
  - 早期规则「深色填充 + 白色描边」（2026-12-14 修复摆锤锯 / 地刺无描边）由上述体系取代；`obstacleDimension.test.ts` 继续锁定每个代理都有 `LineSegments` 子节点，并新增锁定 2D 语义色、奶油白背板与 3D 视图不混入 2D 配件。
  相位墙只在自身维度显示（另一个维度下既不阻挡也不显示）。
  **切点之后 2D 段的障碍在 3D 视图里一律居中显示**（`ObstacleViewFactory.create(..., centered = true)`：不按车道摆放、移动块不横移），
  作为「切过去之后的样子」的预告——2D 段在切点前约 190m 就生成好了，若在 3D 里按车道画，玩家会把它当成可以变道躲的 3D 障碍
  （2026-12-14 用户反馈「左右移动的柱子还没闯过去就转 2D」）。切到 2D 后与碰撞完全一致。
  断崖 / 崩塌平台在 2D 额外有一块贴在近侧地板侧壁的断面（朝 −X 的单面黑色面 + 警示边）。

**2D 投影与材质级 localClipping**：`renderer.localClippingEnabled = true`，
`CameraRig` 持有两个法线 ±X 的 Plane，但只赋给**边柱与障碍**材质（`track.post`，以及障碍的 `clipped(...)` 材质：
lowBar / pillar / slow / gapHole / gapEdge）。路面顶面、地板侧壁、虚线、速度带、边轨、路侧与远景**不赋裁剪平面**，
所以 2D 侧视仍能看到完整地面厚度与地面线上的车道虚线。

- **裁剪语义**（three.js localClipping）：保留 `normal·p + constant >= 0` 的一侧（`distanceToPoint >= 0`）；
  多个平面默认取**交集**（`clipIntersection = false`），只有全部平面都保留才不被 discard。
  因此 `clipKeepMaxX = Plane((-1, 0, 0), centerX + limit)` 保留 `x <= centerX + limit`，
  `clipKeepMinX = Plane((1, 0, 0), limit - centerX)` 保留 `x >= centerX - limit`，
  合起来只保留 `x ∈ [centerX − limit, centerX + limit]`。法线写反就会保留切片外、裁掉切片内
  （表现为「2D 下没显示的障碍照样撞上」），保留侧由 `tests/unit/render/cameraRig.test.ts` 锁定。
- 碰撞投影在数据侧完成：`projectBox2d` 把车道障碍的 x 收到中央车道宽（全宽障碍保持原样）；
  `ChunkWorld` 作为 `CollisionSink` 在收集盒时按当前模式投影（`setMode('2d')`），不再预计算两套盒。
- 显示由 `ObstacleView.setView2d` 切换：2D 隐藏全部真实几何、显示切片内侧面的扁平面代理
  （轻障碍拼出「低栏 / 细高框」轮廓并加白色描边，最小可视 z 厚度 0.5m；第十九批起所有代理都带奶油白厚描边背板与语义色贴地警示带）。
- 裁剪中心跟随中心线（`setClipLimit(halfWidth, centerline(cameraZ))`）：`limit >= clipOpenHalfWidth`（4.5m）时
  两个常数都取 `CLIP_DISABLED = 1e6`（等价不裁剪，3D），2D 下为 `sliceHalfWidth = 2m`；
  平面数量始终为 2，切换不触发 shader 重编译。边柱在 `postOffset = 4.06m`，位于 2D 切片之外，2D 下被裁掉。

**2D 可视范围（附录 A13，2026-12-13 放宽）**：

```text
3D 追尾：FOV 58° / 相机在角色后 10m、高 4.2m / 注视前方 18m
2D 正交：ortho 半高 6.2（竖向 12.4m）/ 距离 16 / height 3.0 / lookAhead 4.2
角色 1.8m ≈ 14.5% 屏高；地面线在底部约 26%；角色横向约 31%；16:9 下前方可视约 15.2m
```

2D 是纯正交平面：地面顶面、速度带都收成一条边，障碍代理压成平面轮廓；车道虚线在地面线上仍可辨（3m 周期）。
边柱位于 2D 切片之外，被裁剪平面裁掉，只在 3D 可见。
3D 追尾用透视提供近大远小和前方纵深。

### 5.5 2D 切片与速度风线（实现细节）

- **裁剪**：两个裁剪平面（法线 ±X）由 `CameraRig` 持有，但通过 **材质级 localClipping** 使用：
  `renderer.localClippingEnabled = true`，只有边柱与障碍材质挂 `clippingPlanes`。
  路面顶面、地板侧壁、虚线、速度带、边轨不挂，所以 2D 侧视仍能看到完整地面厚度。
  语义与常数见 §5.4「裁剪语义」：保留 `normal·p + constant >= 0` 的一侧、两平面取交集，
  2D 下只保留 `x ∈ [centerX − 2, centerX + 2]`；`limit >= clipOpenHalfWidth`（4.5m）时两个常数都取 `1e6`（关闭裁剪）。
  裁剪中心跟随中心线，平面数量始终为 2，切换不触发 shader 重编译。
- **3D 近景风线（`SpeedLines`）**：64 条，位于两侧 `x ±4.3–6.2`，长度 2.4–6.0m，不透明度 0.15–0.6
  （受击减速时减弱但仍可见），按 blend 连续淡出（不是 `visible` 硬开关）。
- **2D 侧视速度线（`SideSpeedLines`，2026-12-13 新增）**：24 条沿 +Z 流动的细长光条，世界坐标固定
  （按锚点增量反推流动，z 在 `[−12, +24)` 循环回收，两端 4m 渐隐）；高度带 **y ∈ [6, 8.6]**
  （高于障碍最高 1.7m 与二段跳头顶约 5.6m，不遮挡角色与障碍）；不透明度
  `lerp(0.14, 0.5, speedRatio) × smoothStep(view2d)`（2D 淡入、3D 淡出，`view2d = 0` 时 `visible = false`）；
  `AdditiveBlending`、`depthWrite: false`、**不挂裁剪平面**、不参与任何判定；
  由 `App` 每帧调用 `update(playerZ, speedRatio, blend2d, centerline)`。
- **2D 速度参照**：车道虚线（3m）+ 速度带（6m V 形箭头）+ 近侧地板侧壁（波浪纸层剖面）+ 6 层远景剪影 + 2D 侧视速度线；
  边柱在切片外被裁掉；路侧 / 前景元素在 2D 由 `ChunkView.setView2d` 重排到 +X 侧后方当纸雕街景（不遮挡 2D 障碍代理）。
- **2D 投影与可读性代理**：A/B/C 三车道的横向障碍在 2D 下都投影到中央道：
  `ChunkWorld.setMode` 决定收集盒时是否投影，碰撞数组与显示代理共用同一份投影规则。
  2D 下所有障碍都显示切片内侧面的扁平面代理，真实几何全部隐藏。
  **凡是 2D 下会参与碰撞的障碍都必须有可见代理**，否则会出现「没显示却撞上」。
  断崖 / 崩塌平台是地面顶面上的洞，2D 正交侧视下顶面收成一条边，洞与红色前后沿都不可见，因此在近侧
  地板侧壁加一块朝 -X 的单面黑色断面 + 红色上沿 / 竖边。
- 侧车道装饰与障碍在 P5 / P6 继续走同一套投影约定。

### 5.6 HUD 与预警

- **极简布局（2026-12-19 第十五批 → 第十六批按截图调整 → 第十七批移除倍率）**：左上单张纸片卡片 = 总分 + 状态行（金币 / 星星）+
  距离 / 速度（第十六批把原右上卡片并入，右上区域留空；第十七批按用户要求不再显示倍率，`HudState.multiplier` 字段保留但 HUD 不渲染，
  结算页「最高倍率」不变）；底部中央 = 分段式 `3D 视角 / 2D 视角` 徽章（当前模式实心填色，
  `dimensionBlend` 在切点直接 0 / 1 翻转）+ `下次切换 X.Xs`；车道指示、常驻操作提示、底部重复速度与全部 `backdrop-filter` 已删除。
  smoke 依赖 `.hud-pickup-value`×2、`.hud-score .hud-number` 与 `.hud` 文本 `总分 / 距离 / 下次切换`（且不含「倍率」）；`p6b` 以 `hudMultiplierRemoved` 断言倍率已移除。
- **换维预警**：切换前 1.5s 在**画面下方中部**（`top: 40%`、`translate(-50%, -50%)`，第十六批由顶部中央下移）出现高对比横幅
  （2D 朱红 / 3D 藏青实心渐变 + 白字 + 脉冲光圈 + 滑入动画），标题「即将切换 2D / 3D」（避让态 `adjustment === 'deferred'`）+
  大号剩余秒数 + 底部按 `secondsToSwitch / warnLeadTime` 收缩的进度条；底部徽章即将到达段描边呼吸、倒计时变目标色。
  预警按当前速度把剩余距离换算成时间（`(plan.distance − z) / run.speed ≤ warnLeadTime(1.5s)`），不额外维护计时器。
- **转镜延续态**：3D→2D 转镜期间（`dimension.mode` 已翻为 `2d`、切点 `view2d` 未翻，约 0.85s）预警结束后横幅延续为
  「正在降维 · 2D 视角 …」/「正在升维 · 3D 视角 …」，由 `(dimensionTarget === '2d') !== (dimensionBlend >= 0.5)` 推导；
  切点闪光提前 0.1s 起势，`dimensionFlash > 0.06` 时横幅立即隐藏让位给全屏「降 维 / 升 维」大字，避免两层提示重叠。
- **切点闪光**：全屏目标色径向光晕（2D 暖金朱红 / 3D 冷青藏青，普通混合）+ 上下两条水平光带 + 居中超大号「降 维 / 升 维」
  + 模式副标题「2D 视角 / 3D 视角」，以切点为中心的三角包络（前 0.10s / 后 0.15s）；不做水彩 / 整体变色。

---

## 6. Chunk 系统（P5 第一段已落码）

数据流：`data/index.ts` 清单 → `validateChunk`（构造时做规则校验）→ `ChunkRuntime`（中心线 + 障碍运行时实例）
→ `ChunkWorld`（每步推进动态障碍、按当前模式收集成 `CollisionWorld`）→ `PlayerController` / `ChunkView` 只读。

- **生成**：`ChunkSpawner` 维持玩家前方约 190m（`chunk.lookAheadDistance`，约 5–9 个 chunk）、
  身后 40m 回收（`recycleBehindDistance`，至少留 1 个 chunk）。选池规则：同模式、不重复上一个 id、
  入口斜率与上一段出口斜率相同（C1 连续）；没有匹配项时回退到衔接 chunk。
- **中心线**：chunk 局部 `z ∈ [0, length]`，`x(t)` 为三次 Hermite（`t = z / length`），
  端点切线斜率取 `entrySlope / exitSlope`。`centerlineX(z)` 在 chunk 边界处连续、斜率连续；
  渲染、相机、裁剪、风线与碰撞全部走同一条中心线：`worldX = centerlineX(z) + laneOffset`。
  斜率上限 `maxSlope = 0.2`（约 11.3°）、单段横移上限 `maxShift = 6m`；**2D / safe chunk 禁止带 `curve`**。
- **碰撞**：障碍坐标是「相对中心线的车道偏移 + 世界前进轴 z」。`ChunkWorld` 实现 `CollisionSink`：
  每个逻辑步先 `update(dt, probe)`（推进世界时间与动态障碍），再在访问 `solids / hazards / lethalHazards / triggers`
  时从激活 chunk 的障碍实例收集盒（2D 模式下车道障碍投影到中央车道宽；相位层按模式过滤）。
  断崖（`gap`）与崩塌平台（`crumble`）表现为 `groundHeightAt` 的空窗，不进碰撞列表。
  **高台 `high_platform`**（第二十三批）是单向支撑：`HighPlatform` 不推实体盒，只通过 `CollisionSink.pushPlatformTop` 推支撑盒到 `ChunkWorld.platformTopsList`（`SolverWorld.platformTops` 同理），按模式投影（2D 投影到中央车道宽 2.5m）。`groundHeightAt(x, z, feetY?)` 传 `feetY` 时返回基础地面与 `maxY ≤ feetY + 0.05` 的高台顶面中最高者；不传只返回基础地面。`PlayerController` / `ChunkSolver.advance` 每步用当前脚底高度查询，并在支撑面比脚底低超过 0.05m 时进入下落（保留土狼时间）。
- **换维**：切点吸附到真实 chunk 边界，且必须落在出口斜率为 0 的直线边界（否则先补衔接 chunk）；
  切点前净空靠追加 6.6m 无障碍进场段、切点后净空靠剔除落地窗内障碍，**由构造保证**而非选点扫描。详见 §5.1。
- **可复现与每局随机**：`ChunkSpawner.reset(startDistance, seed?)` / `ProjectileSpawner.reset(seed?)` / `PickupManager.reset(seed?)` 可传入种子；正式游玩 `App.beginRun` 每局调用 `randomSeed()`（`core/rng.ts`）换一条新轨道（轨道、高台、导弹时序、拾取物布局都变），测试仍显式传固定种子保证可复现。
- **难度导演与主题变体**（P6 第三段）：每个 chunk 提交前依次做主题变体（`applyThemeVariant`）与难度阶梯 / 滑窗兜底（`DifficultyDirector.thin`），
  每 500m（500、1000、1500m…）放一段 35m 无障碍喘息段；详见 §6.3。
- 第二段（已提交并推送 `6f63431`）：三种主题外观、路侧元素、远景与路面细节见 §5.4；对象复用上，当前每个 chunk 新建运行时，
  回收靠数组移出，`ChunkView` 槽位复用几何体，路侧用每槽位实例化网格。

JSON 字段、校验规则与当前清单见 `docs/CHUNK_FORMAT.md`。

### 6.1 障碍运行时与无头求解（P6 第一段）

**每类障碍一个文件**（`src/gameplay/chunks/obstacles/`）：字段校验（`parseParams`）、判定体、行为与路线属性
（占位半长 / 通过动作 / 占用车道）都在类型文件里，`ObstacleRegistry` 做类型 → 实现的映射。
类型专属字段的缺省值来自 `CONFIG.obstacle`；`ObstacleDefinition.create` 产出 `ObstacleRuntime`：

| 成员                         | 作用                                                                                                     |
| ---------------------------- | -------------------------------------------------------------------------------------------------------- |
| `id` / `def` / `kind` / `lane` / `z` / `depth` | 稳定标识、原始定义与摆放；`def` 供表现层与求解器取类型专属参数                         |
| `start` / `end`              | 沿 z 的占位区间（摆锤锯含摆动幅度）：换维安全窗与校验器的出入口净空都用它                               |
| `step(dt, time, probe)`      | 推进内部状态：周期量（激光 / 摆锤 / 移动块）是 `time` 的纯函数；崩塌平台按玩家探针触发                   |
| `collect(sink, mode)`        | 把当前碰撞盒写入收集器（带层与 `obstacleId`）；相位墙自己按 `mode` 决定是否写入                         |
| `isGroundMissing(z)`         | `gap` 恒无地面；`crumble` 塌陷后无地面                                                                   |

- **动态障碍**：
  - `laser_gate`：`period` 缺省常亮；周期激光按 `onRatio` 点亮，点亮前 0.4s 进入预警（表现层闪烁），熄灭时没有盒；
  - `saw`：摆角 `A·sin(2π(t/period + phase))`，锯片中心 `(支点高 − 臂长·cosθ, z + 臂长·sinθ)`，判定盒是圆盘的内接正方形；
    3D 追尾相机在正后方、锯片法线沿 x，从正后方看是它的侧面，所以 3D 外观做成有厚度的鼓形（厚 0.5m，黄面 + 红边 + 红轴心）
    并在地面铺红色警示带（长度 = 摆动占位、宽度 = 锯片厚 + 玩家直径），2D 侧视用切片内的摆臂 + 圆盘代理；
  - `moving_block`：在 `lane` ↔ `laneTo` 之间按余弦缓动横移，盒随 x 更新；
  - `crumble`：玩家站在平台上 → `shaking`（0.6s）→ `fallen`（3s 无地面）→ `idle`。
- **「同一障碍只触发一次」**：`PlayerController` 记住上一次命中的盒与 `obstacleId`；同一个障碍只要上一帧或当前帧的胶囊
  还贴着它（命中时的盒或它当前的盒，各加 0.02m 容差）就不重复触发，离开后 latch 解除。
  「上一步就已经在这个障碍里」用**上一步的胶囊 × 上一步该障碍的盒**判断（每步快照 hazard 列表）：
  动态障碍这一步的盒已经移走或移来，用它当前的位置会把「刚被扫到」误判成「早就在里面」而漏掉首次命中。
- **弹跳板**：`trigger` 层；玩家站在触发盒上即按 `jumpPadLaunchSpeed()` 弹起（`jumpsUsed = 1`，仍可二段跳）。
- **高台 `high_platform`**（第二十三批，`obstacles/HighPlatform.ts`；第二十五批单跳可登 + 加长）：可选地形，`passAction = 'none'`（校验器不参与净距配对）；`create` 只推 `platformTops` 支撑盒（厚 0.02m、`maxY = 2.0m`），`boxes: []`，下方照常跑过；`groundHeightAt(x, z, feetY?)` 多层支撑面与 `STEP_DOWN_TOLERANCE = 0.05` 走出边缘下落。台面顶面 2.0m（首跳 2.204m 单跳可落上）、板厚 0.2m（底面 1.8m）、长度 14–18m（缺省 16m）；校验器对高台放宽 `depth` 上限至 `highPlatform.maxLength`。3D 清单在 `straight-weave` / `straight-slide`（中道）与 `straight-saw`（右道）各放一个 14m 高台；3D 与 2D 分别由 `ChunkSpawner.maybeAddPlatform3d` / `maybeAddPlatform2d` 用独立随机流随机投放（第二十四批：3D 首个可放置 chunk 必出、之后 60% 概率随机单车道；2D 50% 概率中道；第二十五批：长度 / 车道随机打乱、0.5m 步进全区间扫描合法位置再随机取点，长平台也能可靠放下；第三十一批：`landingClearance` 升到 2.0m，3D 增加平台末端到落地窗前的自由落体高度检查（防止 1.7m 细铁架等轻障碍藏在平台下把落下的玩家阴到），2D 单中道改为先选「需清障碍最少」的位置再清掉占位与下落走廊内的障碍，避免高台与障碍叠放；清单里 `straight-weave` / `straight-slide` 的 spike 后移、`straight-saw` 高台 z 13→12.5 以让出落地走廊；约束见 `docs/CHUNK_FORMAT.md` §6 / §7）；`DifficultyDirector.thin` 不把高台计入密度候选 / 历史 / 抽稀，只按 `stage` 门楣保留。表现见 `ObstacleView.buildHighPlatform` 与 `obstacleModels.highPlatformGeometries`；**第二十八批修复**：曾用克隆透明材质在玩家位于台面下方 / 附近时淡出（opacity 0.2）以避让 4.2m 追尾相机，但会导致玩家靠近或跳上高台时台面几乎不可见；现移除此淡出逻辑，恢复与其他障碍一致的共享不透明材质，`ChunkView.update(time)` / `ObstacleView.update(time)` 恢复单参；同时把顶面甲板由奶油色改为 `shade(p.platform, 1.28)` 浅蓝色，与奶油色车道形成明显对比，3D 高台始终清晰可见。台面金币由 `PickupManager` 沿台面排布。护盾表现由 `PlayerView` 的棱晶护盾球绘制；磁铁表现为多环磁场组 `magnet-field`（地面脉冲环 + 两个倾斜陀螺环 + 24 枚螺旋向心菱形晶片 InstancedMesh + 柔光 Sprite，使用独立克隆材质 / 加色混合）。
- **规则校验 vs 无头求解**：`ChunkValidator` 只做规则层（参数范围、几何自洽、反应净距、弹跳板落地区）；
  `ChunkSolver` 在一组「进入车道 × 进入状态（落地 / 跳到一半 / 滑到一半）× 三个周期相位」下搜索无伤动作序列
  （深度优先 + 状态记忆），并把求得的序列交给真实的 `PlayerController` + `ChunkWorld` 回放作为第二重验证。
  求解器复用运行时障碍实例（碰撞盒与动态行为完全一致），只重写玩家运动学。
  23 个 chunk 的完整验证约 1.5s，因此只在单测里跑，不在运行时做。

### 6.2 飞行物、拾取物与计分（P6 第二段）

**飞行物**（`src/gameplay/projectiles/`）：

- `ProjectileSpawner`：固定 4 个槽位的对象池。每步先推进在飞的飞行物，再在冷却结束后尝试生成（条件不满足则每 0.2s 重试）。
  生成参数由 `resolveLaunch(playerSpeed, fraction)` 给出：距离 =（弹速 + 玩家速度）× 1.4s，弹速收窄到 20–24.7 m/s（生成距离上限 50m），预警恒为 1.4s（2026-12-16 由 1.2s 提高）。
- **会合区安全**：会合点前 `clearance.before`、后 `clearance.after` 米内，飞行物所在车道不能有固定障碍
  （2D 下一律算所有车道；弹跳板算到落地点），也不能落在换维切点前 2m 到落地安全窗结束之间；
  维度过渡中、受击恢复中、起跑 60m 内不生成。候选顺序：类型随机，车道先试玩家所在车道。数值推导见 `docs/BALANCE.md` §10。
- **接入碰撞（第十八批：碰到即失败死亡）**：`ChunkWorld.attach(source)` 追加与 chunk 无关的碰撞源，重建时与 chunk 障碍一并收集——
  2D 投影（`place` / `projectBox2d`）与固定障碍完全一致。`ProjectileSpawner.collect` 改推 `pushProjectileLethal`
  （缺省退回 `pushLethal`），`ChunkWorld` 收进单独的 `projectileHazards`（`obstacleId` 仍从 `PROJECTILE_ID_BASE` 起）；
  `PlayerController.checkHazards` 在 lethalHazards 之前先扫 `projectileHazards`，任何接触（站立 / 跳跃 / 滑铲、
  是否在受击减速恢复期）都直接 `die('hitProjectile')`，失败慢镜头与 `resultsReady` 规则同 `hitObstacle`；
  结算原因新增 `hitProjectile` → 文案「被导弹击中」。滑铲或跳跃躲开仍然无伤（用户 2026-12-14 躲法不变；2026-12-19 用户要求命中即失败）。
- `Missile.ts`：三种发射高度导弹 `missile_slide` / `missile_run` / `missile_jump` 的判定盒与中心高度纯函数（2026-12-20 第二十批；`Meteor.ts` 已于 2026-12-19 第十一批随陨石功能删除）。判定盒统一高 0.45m、宽 0.44m、长 1.6m，只改竖直位置：滑铲高度 `[0.42, 0.87]`（只能跳）、正常奔跑高度 `[1.25, 1.70]`（滑铲 / 跳都能躲）、第一次跳跃高度 `[2.52, 2.97]`（不要起跳，站立 / 滑铲通过）；生成器在 `PROJECTILE_KINDS` 三者中等概率随机，`clearance` 按各自躲法取 `before 6.5 / 4.3 / 9m`、`after` 均 4.7m。`ProjectileView` 的弹体、激光射线、准星、定位光线全部取 `projectile.y`（= 该类型判定盒中心），无需按类型分支。
- `Warning.ts`：预警数据（`laneX / meetZ / height / leadTime / elapsed`）与进度（`warningProgress`）。表现层 `ProjectileView` 按槽位一一对应绘制（每槽根节点 7 个：group / strip / proxyBand / proxyRay / proxyDot / dot / proxyFlow）：
  3D 下导弹是**与弹体中心同高**的**纤细红白激光**（红线 Line + 0.07m 白金亮芯 + 0.13m 红色柔光，**沿导弹所在车道固定、不追踪角色左右**、按中心线采样贴弯道、**越过会合点朝玩家侧延伸 1.5m**）+ 极淡红命中走廊薄雾（1.5%–6%）+ **贴地警示车道**（角色脚下 → 会合点，透明底细边界线 + 稀疏人字纹，贴地 5cm + polygonOffset）+ 会合点目标组（贴地分段圆环 `warnTargetOuter` + 面向相机的锁定准星外环 `warnReticleOuter` / 随进度扩张内环 `warnReticleInner` + 垂直定位光线 `warnDrop`）；
  2D 下收拢到中道、预警换成切片内侧面同高的半透明光晕代理（`proxyBand`，带白色描边）+ **纤细独立红线**（`proxyRay`，粗 0.075m，与弹体中心同高）+ 亮芯 + **流动箭头带**（`proxyFlow`，0.22m 高，透明底细人字纹朝角色滚动）+ **目标准星**（`proxyDot`，2.05→1.08m 随进度收紧 / 自转 / 脉动），**一直水平射到角色身上（`playerZ`）**，不是止于会合点（会合点在玩家前方约 15m，正在 2D 画面右边界之外）。
  注意 `proxyRayCore` / `proxyBandRay` 是普通子 Mesh（不带 `rotation.y = −π/2`）：父平面已旋转到 ZY 平面，子节点再转一次会变成正对 z 的薄片、侧视下看不见。
  导弹尾翼高度 = 判定盒高度（三种高度都是 0.45m），弹体中心 = 判定盒中心，射线 / 准星 / 定位光线都随 `projectile.y` 升降，「画出来的就是判定的」。

**拾取物与道具**（`src/gameplay/pickups/PickupManager.ts`）：

- 程序化生成（用户 2026-12-14 选择，不写进 chunk JSON）：`generatePickups(chunk)` 按 chunk 序号播种，
  从障碍的通过动作推出四类排法——跳越弧线（沿首跳抛物线；全宽障碍最高点放星星）、弹跳板弧线（最高点放星星）、
  滑铲引导线（低梁 / 激光门 / 上带相位墙 / 悬空移动块下方 0.45m）、变道引导线（高柱前斜向相邻车道），再在最长空地放一条直线。
  高台分支沿台面排一列金币（站在台面上才吃得到）。
- **稀有道具（第二十四批；第二十五批独立出现；第二十九批 3D 保底 + 专属车道；第三十一批运行种子）**：每个 chunk 生成时按 `pickups.specialChance`（**0.3**）掷一次（3D 保底时 force 跳过概率），命中后按 `specialWeights`（宝石 0.40 / 护盾 0.28 / 磁铁 0.32）选一种，**不再替换金币**，放入 `placeSpecialPickup`：3D 按（车道内已有拾取物数量升序，并列优先中道）选一条专属车道（避开有 `high_platform` 的车道），该车道上的其它拾取物会被清空，再把道具单独放在这条车道上（独占整条车道）；2D 单中道在距其它拾取物 ≥ `specialIsolation`（4m）的位置；同时避开障碍碰撞盒 / 同车道障碍占位（断崖 / 崩塌平台 / 高台 / 弹跳板飞行区）并满足 3D 双车道规则；统一放在 `specialHeight = 1.15m`，选与最近拾取物距离最大的合法点。`generatePickups(chunk, { forceSpecial, seed })` 把运行种子混入 chunk 序号播种（`PickupManager.reset(seed)` 每局换种子），同种子可复现；`PickupManager.sync` 维护 3D 保底状态（`first3dSpecialDone` / `chunks3dWithoutSpecial`）：本局首个 3D chunk 必出，之后连续 3 个 3D chunk 未出则下一个强制出；`reset()` 清零。
- 2D chunk 一律生成在中道；最后剔除落在障碍碰撞盒内、彼此小于 1.2m、超出 chunk 的拾取物。
- `PickupManager.sync(chunks)` 随 chunk 出现 / 回收增删；`update(capsule, mode, dt)` 做收集判定（2D 下 x 投影到中道），只收一次；
  `dt` 同时推进磁铁倒计时并在激活时吸附半径内**金币 / 星星**（`activateMagnet` / `magnetRemaining`，`CONFIG.powerUps`：持续 8s、半径 7m、吸附速度 24 m/s；**宝石 / 护盾 / 磁铁等道具不会被吸附或自动收集**）。
  `PickupView` 用五个实例化网格（金币 / 星星 / 宝石 / 护盾 / 磁铁）每帧重写实例矩阵。
- **护盾（第二十四批，`PlayerController`）**：`grantShield()` 授予常驻护盾、无时间限制（第三十批改为一直持续到撞上障碍物，`shieldActive` 不再倒计时；`shieldRemaining` 对有护盾返回 `Infinity`、无护盾返回 0）；护盾期间轻障碍不触发受击减速；导弹 / 致命障碍命中（含实体阻挡 + hazard）时 `breakShield()` 消耗护盾并免死，给予 1.2s 无敌穿透（`advanceForward` 跳过实体阻挡、`checkHazards` 跳过全部障碍伤害，坠落仍结算）；HUD / `PlayerView` 读取 `shieldRemaining / invulnerableRemaining` 显示护盾球与残影（HUD 护盾显示「持续」）。
- **宝石**：`ScoreManager.addGem()`，+200 × 当前倍率，单独计数（`gems`），不增加星星数 / 倍率。

**计分**（`src/gameplay/ScoreManager.ts`，纯类）：距离分按玩家实际前进的米数 × 当前倍率累加；金币 / 星星 / 宝石按收集瞬间的倍率计分；
每 5 颗星倍率 +0.5，封顶 5.0×；总分只增不减。现行 HUD（2026-12-19 极简纸雕风 + 第二十四批道具 + 第三十批护盾常驻）：左上单张卡片显示总分 + 金币 / 星星 / 宝石 + 距离 / 速度，护盾激活时卡片内显示「持续」、磁铁激活时显示剩余秒数（**不显示倍率**），底部中央维度徽章 + 下次切换倒计时；结算页显示金币 / 星星 / 宝石 / 最高倍率等。

**事件**：`pickup.collected`、`player.shieldBreak`、`projectile.spawned`。

### 6.3 难度导演、喘息段与主题变体（P6 第三段）

**难度导演**（`src/gameplay/DifficultyDirector.ts`，无状态，全部是距离的纯函数）：

- `stageAt(distance)` 按距离给出阶段与密度上限 `maxGroups`（组 / `difficulty.densityWindow` = 100m）；
  阶段边界 0 / 500 / 1500 / 2500m，上限 6 / 9 / 12 / 13（2500m 后封顶）。速度全程恒定，阶段不改速度。
- `thin(definition, startZ, history)` 做两件事：
  1. **内容阶梯**：只放出 `stage ≤ 当前阶段` 的障碍（chunk JSON 的 `stage` 字段，缺省 0）。完整 chunk 是最难的变体，
     只校验 / 求解一次；各阶段变体是它的子集，删障碍不会产生新的必死组合，所以自动合法。
  2. **严格滑窗兜底**：候选按「stage 标签升序 → z 由近到远」逐个尝试保留，保留后若任何障碍
     「以它结尾的 100m 窗口 `(z − 100, z]`」内的障碍数超过该位置的上限，就剔除这个候选。
     任意 100m 区间里障碍最多的那个区间都能右移到「右端压在某个障碍上」而不减少障碍数，所以这条检查覆盖所有窗口。
     超限时先剔除本阶段新增的障碍，核心阶梯不动。
  `history` 是已保留障碍的世界 z，由 `ChunkSpawner` 持有（随 `reset` 清空）；结果只取决于生成顺序，与玩家推进节奏无关。
  可选地形 `high_platform` 不进入密度候选 / `history`、不被抽稀，只按 `stage ?? 0 ≤ 当前阶段` 保留（第二十三批）。
- 清单的阶梯（平均每 chunk）：3D 3.00 / 4.87 / 6.87 / 7.87，2D 3.00 / 3.88 / 4.50 / 4.63；
  阶段 0 只简单类型，阶段 1 放开激光 / 移动块 / 相位墙 / 弹跳板 / 崩塌，阶段 2 放开摆锤锯并出现组合，阶段 3 换成更多组合。
  实测曲线与「实际密度低于上限的结构性原因」见 `docs/BALANCE.md` §12。

**喘息段**：`nextBreatherAt(distance)` 给出下一个排期点（500m 的整数倍）；
`ChunkSpawner.draw` 在前沿第一次到达或越过排期点时放一段 35m 无障碍直线（`breatherDefinition`，id `breather`），
前沿在弯道上时先补一段回到直线的衔接 chunk。起点段（`start`）算第 0 段；每个 `[k·500, (k+1)·500)` 段（k ≥ 1）里正好一段。

**主题变体**（`src/gameplay/themeVariant.ts` 的 `applyThemeVariant(definition)`；2026-12-17 起只保留纸雕白昼一套参数）：

- 周期激光：JSON 的 `period` ×（`CONFIG.theme.variant.laserPeriod` 3.0s ÷ `obstacle.laser.period` 2.4s）；常亮激光保持常亮。
- 崩塌平台：JSON 的 `depth`（缺省 7.5m）×（`crumbleLength` 7.2m ÷ 7.5m）并钳制在 `[7.2, 7.8]`。
- 变体在 `ChunkSpawner.append` 创建运行时实例**之前**应用，
  碰撞、表现、拾取物与无头求解用同一份参数；`chunkSolver.test.ts` 对纸雕白昼变体逐个求解，`themeVariant.test.ts` 锁定数值与清单重校验。

实测密度与上限见 `docs/BALANCE.md` §12。

### 6.4 音效与配乐（第二十五批）

- `src/audio/AudioManager.ts`：浏览器 `HTMLAudioElement` 池方案，全部素材 CC0（见 `public/audio/CREDITS.txt`）。BGM 两轨（主菜单 `title-screen.mp3` 循环，游戏 `level1.mp3` 循环）；20 种 SFX 映射为 `SFX_DEFINITIONS`（每项带相对增益与同时播放池大小，金币等高频音效可叠 2–3 个）；`MUSIC_DEFINITIONS` 带音乐增益。
- 自动播放解锁：首次 `pointerdown` / `keydown` 之前只记录目标曲目、不调用 `play()`；解锁后按 `musicTrack` 启动；切轨时暂停旧轨并重置新轨进度；`setPaused` 用于游戏暂停；`setMasterVolume` 实时缩放全部音量。
- App 接入：`onStateChange` 统一 `syncAudioForState`（menu/howto/settings → 标题曲；playing/results → 游戏曲；paused → 暂停；boot → 静音）；玩家 `onJump` / `onLand` / `onStumble` / `onShieldBreak` / `onDeath`、拾取回调、导弹生成、换维预警 / 转场、按钮点击、开局、新纪录分别触发对应 SFX；设置页 `masterVolume` 修改实时调用 `setMasterVolume`。无 `window` 环境（单测）下所有方法安全空转。
- 资源文件：`public/audio/bgm/*.mp3`（标题曲 294KB、游戏曲 1.6MB，80.4s）与 `public/audio/sfx/*.ogg|wav`（20 个短音效，均 6–18KB）。

---

## 7. 关键取舍

| 取舍                 | 选择                                                                                                   | 原因                                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| 过渡实现             | 单台透视相机：转镜沿绕角色圆弧移动，yaw / pitch / projectionMatrix 同时插值；登场只调目标构图 | 参考视频的追尾/侧视机位与「汽车从左侧边缘出场」；3D→2D 0.85s + 0.95s、2D→3D 无转镜 + 1.10s，切点原子切换，避免投影中途登场与角色飞出画面 |
| 视角关系             | 3D 追尾 ↔ 2D 正交侧视，相差约 90°                                                                      | 同一关卡两个正交视角；2D 是真正的平面                                                                  |
| 裁剪平面             | 材质级 localClipping，只裁边柱 / 障碍；保留 `normal·p + constant >= 0` 一侧、两平面取交集；平面对象始终复用；3D 关闭裁剪          | 地面厚度与路侧在 2D 必须保留；避免切换时 shader 重编译；保留侧写反会让 2D 障碍「没显示却撞上」                                           |
| 2D 障碍可见性         | 2D 下会碰撞的障碍必须有可见代理（P6 第一段起所有障碍在 2D 都走代理）；代理填充材质写深度          | 2D 锁中道后三条车道都会撞上；远景层 `transparent` 最后绘制，不写深度会只剩描边                                           |
| 实体类障碍撞上即失败  | 相位墙 / 移动块与立柱一样是 `world` 实体 + `hazard`，接触即「被甩出画面」                         | 实体阻挡 + 只 Stumble 会卡死；与 P3 立柱的规则一致（用户 2026-12-13 确认）                                               |
| 动态障碍的「同一个障碍」| 按 `obstacleId` 判断；「上一步已在里面」用上一步的盒快照                                       | 动态障碍每步生成新盒，按对象引用判断会重复触发或漏掉首次命中                                                             |
| 摆锤锯判定盒          | 圆盘的内接正方形（z 半宽 = 半径 / √2）                                                             | 外接正方形会在圆盘四角产生「没碰到却受击」                                                                               |
| 必死组合的验证        | 规则校验在运行时做；无头求解 + 真实控制器回放只在单测里做                                        | 求解 23 个 chunk 约 1.5s，不适合放进启动路径；清单改动由单测把关                                                         |
| 飞行物接入碰撞        | 作为 `ChunkWorld` 的附加碰撞源，推单独的 `pushProjectileLethal` → `projectileHazards`              | 2D 投影与固定障碍一致；与 `hazard` / Stumble 解耦，任何接触直接 `die('hitProjectile')`（用户 2026-12-19 要求命中即失败死亡） |
| 飞行物 2D 显示        | 2D 下收拢到中道，预警换成切片内侧面的代理                                                       | 用户 2026-12-14 选择；与固定障碍的 2D 规则一致，避免「看不见却会受击」                                                     |
| 拾取物来源            | 程序化生成（按 chunk 障碍推导），不写进 chunk JSON                                               | 用户 2026-12-14 选择；障碍参数在第三段被难度导演 / 主题变体改动时不会失效；剔除规则 + 单测保证不落在障碍里                |
| 难度落地              | 内容阶梯（chunk JSON 每个障碍标 `stage`，阶段 s 只放出 `stage ≤ s` 的障碍）+ 严格滑窗兜底 | 用户 2026-12-14 选定。第一版只做运行时抽稀，实测后段密度远低于上限、难度曲线是平的，且抽稀会留下半截 chunk；阶梯让密度真正逐阶段上升（实测 4.2 / 6.7 / 7.7 / 8.7），子集自动合法，滑窗只兜底保证不超上限 |
| 阶梯的子集性质        | 完整 chunk 是最难的变体，只校验 / 求解一次，各阶段变体是它的子集                                    | 删障碍不会产生新的必死组合，所以四个阶段共用一份 JSON、一次求解；`difficulty.test.ts` 另对抽稀后的 chunk 跑无头求解 |
| 主题变体参数放在玩法侧 | `themeVariant`（原 `themeCycle`，2026-12-17 单主题化改名）在 `src/gameplay/`，`applyThemeVariant` 在创建运行时实例前改写 chunk 定义 | 激光周期 / 崩塌平台长度参与判定，必须与碰撞、拾取物、无头求解用同一份参数；`gameplay` 不得 import `render` |
| 主题变体只改两个参数   | 激光周期等比缩放、崩塌平台长度等比缩放并钳制；不新增判定类型、不改判定盒                      | 用户 2026-12-13 确认范围 = 外观 + 少量参数；钳制保证平台不会长到跳不过去                     |
| 弯道                 | 中心线用三次 Hermite，斜率 ≤ 0.2、单段横移 ≤ 6m；2D / safe 段必须直线                      | 缓弯只做「温和横移」，不引入分叉 / 岔路；渲染、相机、裁剪、碰撞共用一条中心线                    |
| 2D 锁中道的 x 所有权 | `DimensionManager` 管插值，`LaneSystem` 立即归中                                                       | 切回 3D 不弹回旧车道；收束可单测，不依赖渲染                                                           |
| 过渡保护             | 只跳过障碍判定，不跳过坠落 / 实体                                                                      | 「过渡保护」不是无敌；3D→2D 1.95s / 2D→3D 1.25s 覆盖转镜 + 登场 + 0.15s 余量                                       |
| 预警计算             | 距离 ÷ 当前速度，不维护独立计时器                                                                      | 速度连续变化时误差 < 1 帧；少一份状态，易单测                                                          |
| 2D 前视距离          | 2D `ortho 6.2`、距离 16、lookAhead 4.2                                                                 | 角色约 14.5% 屏高、地面在底部 26%、横向约 31%；16:9 下前方可视约 15.2m                    |
| 换维安全             | 构造保证：切点前追加 6.6m 无障碍进场段，切点后剔除落地窗内障碍（不区分车道）；不再扫描、不再兜底硬切 | 扫描选点会留下 best-effort 兜底风险；剔除相交障碍是唯一距离判断，生成器与测试共用           |
| 2D 速度感            | 新增 `SideSpeedLines`（24 条、高度带 y ∈ [6, 8.6]、不挂裁剪平面、不参与判定）+ 虚线 3m / 速度带 6m V 形箭头 | 2D 下原速度参照偏弱；光条高于障碍与二段跳头顶，不遮挡角色与障碍                           |
| 失败前移             | 相机层 `deathLeadScale = 1.2`                                                                          | 2D 身后约 6m、3D 追尾在角色后 10m；玩法 lead 7.5m 仍不变                                               |
| 调试起跑             | dev-only `?startDistance=240`                                                                          | 正式游玩从 0 开始；用于跳过前段直接看下一次切换（P5 起默认轨道是 chunk 内容，不再需要先躲 22 个调试障碍） |
| 主题归属             | 单一主题「纸雕白昼」调色板静态应用（`ThemeManager.applyStatic`）；路侧 / 前景 / 路面细节按绝对 z 摆放；远景 5 层按视差循环平移 | 2026-12-17 起删除主题切换与过渡，不再有跨 chunk 的主题边界                                    |
| 远景视差             | `z0 = cameraZ − L/2 − ((parallax·cameraZ) mod L)`，每层两份副本首尾相接                         | 任意相机位置下前方始终有剪影覆盖；视差系数越大后退越慢                                 |
| 2D 下的路侧与远景   | 路侧整体隐藏（不挂裁剪平面）；远景只看得到 +X 侧                                              | 2D 相机在 -X 侧，侧车道装饰不应占中央切片；远景仍提供速度参照                                          |
| 路面细节贴图         | 纯代码 `DataTexture`，不用 canvas / DOM                                                          | 无头 / 无 DOM 环境也能构建与测试；`v` 取绝对 z 保证跨 chunk 无缝                         |

---

## 8. 调试与验证入口

| 入口                        | 说明                                                                                               |
| --------------------------- | -------------------------------------------------------------------------------------------------- |
| F1                          | **已禁用**（第三十批完全移除调试面板）：`Input` 拦截并 `preventDefault()`，不触发任何功能，也不弹浏览器帮助窗口 |
| `?startDistance=240`        | **仅 dev**：从指定距离起跑，用于验证下一次维度切换；发布构建忽略                                 |
| `?god=1`                    | 仅 dev：不判定障碍（空碰撞世界），用于在浏览器里跑完整条 chunk 轨道                           |
| `?forceNoWebGL2=1`          | 仅 dev：WebGL2 兜底页                                                                              |
| `?autopilot=1` / `?turbo=N` | 仅 dev（P8）：开启自动驾驶（`Autopilot`）；`turbo=N` 每帧连跑 N 个 1/60s 真实固定步（上限 48），用于浏览器 3000m 自测快进 |
| `window.__app.devSnapshot()` | 仅 dev（P8）：只读运行快照（frame / app / player / world / dimension / difficulty / quality.renderStats / effects / audio / autopilot），冒烟与降速脚本据此断言 |
| `scripts/smoke-browser.ts`  | `basic` 页面状态 / 控制台 / 截图；`p4`（自动加 `?god=1&startDistance=240`）两段式换维 / 登场屏位 / 2D 锁中道 / 速度连续（17 项 checks）；`p5`（`?god=1`）chunk 标识变化 / 碰撞体 / 弯道 yaw 摆动 / 3D→2D 切换 / 无异常；`p6`（`?god=1`）每进入一个新 chunk 截一张图，供人工核对 12 类障碍外观；`p6b`（`?god=1`）计分 / 金币 / HUD 文本，飞行物在场时按 Esc 定格截图；`p6c`（`?god=1&startDistance=440`）难度阶段在 500m 切换与喘息段 chunk；`p7` 完整界面流程（17 项 checks，含 `menuNoAppearanceEntry` 与 P8 新增 `effectsAppliedFromSettings`）；`p8` 浏览器实跑 ≥3000m（自动加 `?autopilot=1&skipMenu=1&fx=low&turbo=24`，不开启 god，10 项 checks）。`p5-theme` 已随主题收敛删除。P8 起调试文本由 `devSnapshot()` 拼装（与旧 F1 面板同格式），不再读取 `.debug-panel` |
| `scripts/smoke-throttle.ts` | CPU 降速 6×，验证固定步长钳制（P8 起从 `devSnapshot().frame.logicSteps` 采样） |
| `scripts/sim-run.ts`        | P8 无头整局模拟命令行入口（`node scripts/sim-run.ts --seed 20261228 --distance 3000`）：零渲染、真实玩法系统 + Autopilot，输出 JSON 与堆内存增量 |

浏览器冒烟测试用无头 Chrome + DevTools 协议（零依赖）；无头环境是软件渲染，FPS 不具参考性。

---

## 画质升级（2026-12-18，含同日第二批「画质 2.0」）

用户 2026-12-18 决定：**主题只保留「纸雕白昼」**（删除霓虹折纸 / 水墨宣纸及主题切换）；**角色外观只保留「棱镜 · Prism」**（删除重锚 / 幽狐）；并做**全方位画质提升**（渲染与后期、材质贴图与光照、场景与对象造型、动态特效与界面）；用户同意启用实时阴影与 three 自带后期 addons（不新增 npm 依赖）。

### 渲染管线（`src/render/Renderer.ts`；2026-12-18 第四批改为自适应手写后期链）

- 画质档位（`src/render/QualityGovernor.ts`）：`high / medium / low` 三档；**降档只降不升**（60Hz 下 rAF 看不出余量，避免反复升降重建渲染目标造成卡顿）。初始档位 `pickInitialTier(gpu)` 按 GPU 渲染器字符串（软件渲染 → low；Intel 集显 / Mali / Adreno / PowerVR → medium；其余独显 / Intel Arc / 未知 → high）。`QualityGovernor` 预热 1.5s 后按 0.5s 窗口统计（平均帧 > 22ms 或窗口内 ≥2 帧 > 45ms = 慢窗口），连续 2 个慢窗口降一档；> 0.25s 的超大帧间隔（切后台 / 暂停恢复）丢弃并清窗；`lock(tier)` 给 dev-only `?fx=`。
- 档位预设（`QUALITY_PRESETS`）：

  | 档位   | 像素比上限 | MSAA | 后期链 | 泛光分辨率 | 径向拉伸 | 阴影               | 像素预算 |
  | ------ | ---------- | ---- | ------ | ---------- | -------- | ------------------ | -------- |
  | high   | 2（≤ DPR） | 2x   | 有     | 1/2 分辨率 | 有（3 采样） | 2048²、每帧    | 6.0M     |
  | medium | 1.25       | 0    | 有     | 1/4 分辨率 | 关       | 1024²、隔帧        | 2.1M     |
  | low    | 1          | 0    | 无（直接渲染到屏幕） | — | — | 不更新（初始即低档时关投影 / shadowMap） | 2.4M |

- 后期链（取代原 `EffectComposer → RenderPass → UnrealBloomPass(5 级 mip) → ShaderPass → OutputPass`，不再依赖 `UnrealBloomPass`）：场景 → 离屏 HalfFloat 目标（high 带 MSAA 2x）→ 亮部提取（4 点下采样 + `smoothstep(0.78, 1.06, luma)` 软阈值，1/2 或 1/4 分辨率）→ 可分离高斯模糊 H / V（5 次采样线性近似 9 抽头）→ **单次合成**（泛光 ×0.36 叠加 + 饱和度 1.08 + 亮暖暗冷 + 纸纤维颗粒 0.022 + 暗角 0.58 + 高速径向拉伸 3 采样（仅 high）+ 受击红晕 + P8 色差脉冲 `uChromatic` + 手写 `NeutralToneMapping`（exposure 1.05，与 three 公式一致）+ sRGB）。（P8 起恢复 `webgl.info.autoReset = false` 并在 `Renderer.render` 开头 `info.reset()`，用于输出每帧 `renderStats`（sceneCalls / sceneTriangles / calls / triangles / lines / points，含阴影与后期 pass 总计）；F1 面板不回归，仅 `devSnapshot()` 与冒烟脚本读取。）
- `setGradeState({ speed, damage, chromatic })`（2026-12-18 第四批修复，P8 扩展）：原实现写的是 `UniformsUtils.clone` 出来的对象且被 `ShaderPass` 再克隆一次（值从未生效）；现在直接写合成材质的 `uSpeed` / `uDamage` / `uChromatic` uniform。`App.render` 用 `speedRatioAt(cameraSpeed)`（仅 playing 且未开「减少动态效果」）、`player.hurtFlash > 0` 与 `effects.chromaticLevel` 做 `damp` 指数平滑后每帧下发，重开 `damageFx` 清零。
- 实时阴影：`PCFShadowMap`（three r187 已移除 PCFSoftShadowMap）；**`shadowMap.autoUpdate = false`**，由 `App` 按档位节奏调用 `Renderer.requestShadowUpdate()`（high 每帧 2048² / medium 隔帧 1024² / low 不更新且 `sun.shadow.intensity = 0`；若开局即 low 则 `sun.castShadow = false` + `shadowMap.enabled = false`，避免空采样）；`App.applyShadowQuality(preset)` 处理贴图尺寸切换（释放旧贴图）与回调；太阳方向光正交 ±26m（2048² 每纹素约 2.5cm）、near 1 / far 120、bias −0.0006 / normalBias 0.04；`App.render` 把光位设为「锚点 + (16, 30, −4)」、目标「锚点 + (0, 0, 14)」（锚点 = `centerline(cameraZ)`，z = `cameraZ − 4` / `+14`）。
- 补光（画质 2.0；第十六批调暖调亮）：`SceneBuilder` 新增 `fill` 冷色方向光（`0xb8d2ff`、强度 0.52，从左前上方照、不投影），压低阴影面死黑，形成冷暖对比。
- 接收 / 投射阴影：路面顶面 `receiveShadow`；路侧 17 类 + 前景 7 类 `castShadow + receiveShadow`；边柱 `castShadow`；3D 障碍真实几何 `castShadow + receiveShadow`（贴地洞面、多配色装饰件 `style.paper` 与 2D 代理除外）；角色（GLB / 程序化）`receiveShadow`，**实时阴影改由 layer 1 低面数胶囊代理投射**（`SceneBuilder` 阴影相机 `layers.enable(1)`，主相机仍只看 layer 0；代理随滑铲压扁）；金币 / 星星 / 道具不投射阴影（P8）。
- blob 接触阴影（`BlobShadow`）：64×64 径向渐变软边 `DataTexture`，角色脚下不透明度 0.06–0.30 随离地高度衰减，色调跟随外观。
- dev-only `?fx=high|medium|low|nobloom|nomsaa`（发布构建恒为 auto）：前三者锁定档位，`nobloom` / `nomsaa` 在 high 基础上关泛光 / MSAA，用于冒烟与排查；无头 SwiftShader 自动落 low。
- 像素预算：`applyCanvasScale` 取 `min(devicePixelRatio, pixelRatioCap)`，若内部像素超预算则按 `sqrt(budget / (w·h))` 收敛（下限 0.5），避免 4K / 超宽屏在高分屏上像素爆炸。

### 主题与场景（纸雕白昼）

- 天空：`surfaceTextures.createPaperSkyTexture()` 512² 多段晴空渐变（暖米白天际线 → 浅青 → 晴蓝 → 深天青）+ 右上暖阳光晕 / 16 瓣放射光芒 / 日轮 + 两层卷云带 + 九朵立体层叠剪纸云（冷蓝紫投影 / 亮白顶光 / 暖色底缘）+ 五只纸鸟 + 纸纤维颗粒，作为 `scene.background`（3D / 2D 都使用）。
- 调色板：背景 `0xcfe3ea` / `sky2d` `0xf3ead8` / 雾 `0xf6e7cf`（3D 48–185；2D 按 `blend2d` 压近到 20.4–44m）/ 半球光 1.08（天 `0xe2f0ff` / 地 `0xe0c9a0`）/ 太阳光 2.7（`0xfff0cf`）/ 补光 `0xb8d2ff` 0.52；路面顶 `#ffffff`（纸砖贴图供色）、侧 `0xb9a98c`、草地 `0xffffff`（草坪贴图）、路缘 `0xf6ead2`、虚线 `0x2f5d8a`、速度带 `0xd98f63`、边轨 `0xc2452d`、边柱 `0x2f5d8a`。
- 路面贴图：`createRoadTexture` 256² 暖奶油纸砖（4m 平铺）+ `createMeadowTexture` 512² 分层草坪与野花 + `createOuterFieldTexture` 512² 拼布农田 / 纸河（360m 平面，2D 隐藏）+ `createFloorStrataTexture` 128² 纸层剖面；`surface` 拼贴 overlay 只铺 8m 赛道内、opacity 0.22。
- 路侧 17 类多色纸雕元素 + 前景 7 类（花丛 / 草丛 / 栅栏 / 蘑菇 / 灌木 / 岩石 / 向日葵）；远景 6 层（offset 68 / 58 / 49 / 41 / 34 / 27m，视差 0.10 / 0.24 / 0.40 / 0.56 / 0.72 / 0.86，含树线剪影层；2D 纵向缩放 0.36）+ 10 朵 3D 纸云 InstancedMesh；速度带为 V 形纸雕箭头（周期 6m、横跨赛道 86%）；2D 下路侧 / 前景重排到 +x 当纸雕街景并换降饱和 + 暖白混合变体（见 §5 / 第十九批）。
- 障碍、拾取物、飞行物材质沿用调色板语义色（第二十一批：3D / 2D 障碍色全部避开车道暖米 / 赭橙 / 砖红 / 藏青色系，见 `obstaclePalette.ts` 与 `docs/BALANCE.md` §10）；拾取物升级为车削圆边硬币与带倒角立体五角星（MeshStandard 自发光，泛光下有高光）。
- 角色 GLB：`art-source/blender/build_characters.py` **只导出棱镜**（2026-12-19 第八批 v8 美术升级：象牙白折纸机能开襟短夹克（`open_loft` 壳面 / 门襟折边 / 低立领 / 垂帽 / 双燕尾 / 肩育克）+ 深靛蓝拼袖与束脚长裤 + 动漫风脸型（杏眼 / 弧眉 / 微笑唇 / 腮红面片）+ 深靛蓝层次长发 + 露指手套与半握四指 / 拇指 + 象牙白 / 靛蓝拼色运动鞋 + 棱晶翼饰；**当前为 12 个网格节点** `prism_torso / prism_head / prism_arm_l,r / prism_forearm_l,r / prism_leg_l,r / prism_shin_l,r / prism_foot_l,r`（v13 已移除 4 段披帛 `prism_ribbon_*`），节点原点在关节枢轴；全部带 UV 并由 `prism_textures.py` 程序化生成 7 材质（primary / secondary / front_accent / back_accent / skin / hair / eye）× baseColor / emissive / ORM / normal 共 28 张内嵌 JPEG 贴图；高 1.88m / 14292 三角面 / 7 材质 / 约 1.74MB），仍满足 1 unit = 1m、脚底原点、面朝 +Z、无 root motion、贴图零外链。

### 动态表现与界面

- `PlayerView` 程序化动画与材质增强（2026-12-19 第五批重写步态，仅表现、不参与判定）：
  - **骨骼姿态**：按节点名重挂 12 节点层级（躯干 → 头 / 上臂 → 前臂；腿 → 小腿 → 脚踝；v13 已移除披帛节点），平滑混合权重（`runBlend / airBlend / slideBlend / moveBlend`）摆出：单腿周期步态 `legGait(u)` 用关键帧三次 Hermite 周期采样 `sampleCycle`（u=0 脚跟着地；支撑相 21%：髋 -0.64→+0.62、膝 0.42→0.64→0.18、脚掌世界角 -0.22→0→+0.66；摆动相提膝峰值 1.76；`RUN_CADENCE = 16` ≈ 5.1 步/秒）、**支撑期骨盆高度由支撑腿长度反推** `gaitVerticalOffset(u)`（鞋底支撑相贴地，腾空段缓动 + 0.055m 抬升）、脚踝按「世界脚掌角度」滚动、对侧摆臂（摆臂 / 前臂逐级相位滞后；v7 修正：上臂 `-0.04 ± 0.48·cos`、屈肘 `1.42 ∓ 0.34·cos - 0.05·cosFore`，前摆手到胸高、后摆手落髋侧、肩内收 `±(0.035+0.02·cos)`，腾空手臂收敛至外展 0.12 / 肘 -0.95 ~ -1.2）、躯干前倾 0.24 + 肩髋反向扭转 0.19 + 头部反向补偿、重心左右摆动 0.022m、腾空分腿配平、落地屈膝 + 脚踝抵消保持脚掌贴地、**滑铲（第十二～十四批定稿：天天酷跑式前倾低姿）**：整体下沉 0.58m、躯干前倾 1.12 rad（约 64°，不后仰）、抬头看路（`headX -1.02`）、左腿前伸脚跟着地脚尖上翘（`-1.42 / 0.30 / 0.44`）、右腿折叠收起膝盖离地靴底平贴（`-1.25 / 2.60 / -1.35`）、双臂顺前倾躯干向后下方拖曳（肘弯 35–45°）、整身绕 Y 侧转 -0.12 / 绕 Z 侧倾 0.08、待机垂臂呼吸环顾、变道侧倾（原有 `leanZ`）、受击后仰。
  - **材质**：`injectRimLight` 用 `onBeforeCompile` 在 `<opaque_fragment>` 前把 `uRimColor · pow(1 − max(dot(normal, viewDir), 0), 2.6) · uRimStrength` 加到 `outgoingLight`（主体用 `palette.primary`、核心 / 棱翼用 `palette.accent`；受击闪红时压到 0.15×）；核心 / 棱翼自发光呼吸（`baseIntensity × (1 + 0.32 / 0.28 · breathe)`）。
  - **棱镜特效**：加色柔光 Sprite（64² 径向平方衰减，呼吸脉动 opacity 0.22–0.32）+ **5 枚**绕身浮游八面体晶片（`OctahedronGeometry(0.085)`，轨道半径 0.6m 上下 ±0.08、高度约 0.98m 上下 0.34m 浮动并自转，样式各异）；**地面光环**（`RingGeometry(0.46, 0.68)` 贴地加色，呼吸 + 随速度增强、滑铲略收）；**速度拖尾**（贴地前宽后窄飘带：自定义 4 顶点几何 + 64 行 `DataTexture` 渐隐，随移动 / 速度显现、腾空减弱）；**落地冲击环**（`RingGeometry(0.42, 0.56)` 固定落地点 0.34s 放大 0.7→2.4 倍并淡出）。`aura` 组只跟随脚底位置、不随身体压缩变形。
- `ParticleFx`（`src/render/ParticleFx.ts`）：InstancedMesh 池 128 片纸屑，事件 `coin / star / land / hit`（金币 7 / 星星 12 / 落地 6 / 受击 10），重力 11 m/s²；由 App 的拾取回调、落地检测、`onStumble` 触发，`render` 中推进。
- `AmbientPaper`（`src/render/AmbientPaper.ts`，画质 2.0）：InstancedMesh 48 片小纸瓣（0.16×0.10m，奶油 / 白 / 浅粉 / 浅黄 / 淡青 6 色实例色），围绕相机锚点包裹盒（相对 z −10..+38m、x ±14m、y 0.35–6.6m）缓慢下落（0.28–0.70 m/s）、横向摆动、三轴自转；锚点前进时纸瓣相对后移并循环，重开 / 瞬移（位移 > 4m）自动重铺。
- 速度线：暖白 `0xfff6e2`、普通混合；3D 风线 P8 起 88 条、长 2.2–5.4m、不透明度 0.09–0.32，整体与逐条正弦脉动；2D 侧视 24 条 opacity 0.10–0.34 并随距离脉动；「减少动态效果」开启时冻结脉动并收短 3D 风线 0.82×。
- 界面主题（`base.css` / `hud.css` / `screens.css`）：米白纸面 `#f3ead8`、墨色字 `#2b2118`、朱红 `#c2452d`、藏青 `#2f5d8a`；HUD 改米白半透明纸片 + 墨色字并补全维度倒计时 / 速度行样式；主菜单（含当前外观摘要）/ 说明 / 设置 / 暂停 / 结算改纸面卡片风（主按钮朱红渐变；2026-12-18 单外观后已无外观选择界面）。

### 卡帧修复与逐帧热点（2026-12-18 第四批）

- **实测**：本机集显 Intel UHD Graphics（headed Chrome，1266×626 CSS / DPR 1.5）改前默认 high 仅 **24.9 FPS**（p50 38ms / p95 48.8ms；氛围：`nobloom` 34.5 / `nomsaa` 37.4 / 无后期 69.5）；改后自适应 **auto → medium 80.9 FPS**（p50 12.1ms / p95 18.6ms），强制 low 117 FPS；ego lite（1377×751 / DPR 1.65）默认 medium（当时 F1 面板实测 `画质 medium | 像素比 1.25`，该面板已于第三十批移除）。无头软件渲染（SwiftShader）自动落 low。
- **HUD 去掉 `backdrop-filter`**：`hud.css` 5 个面板原带 `backdrop-filter: blur(4px)`（覆盖逐帧变化的 WebGL 画布，合成器每帧回读模糊很贵）→ 改更高不透明度纸面底色（86% / 90% 等）+ 边框 + 投影；`Hud.update` 只在值变化时写 DOM（`setText` / 缓存 `lastIs2d / lastFlashOpacity / lastLane / lastWarning`；闪光在 0 时不再每帧写样式）。
- **逻辑步热点**：`PickupManager.sync(chunks, revision)` 传 `spawner.revision`，版本未变直接返回（原每个 1/60s 逻辑步都新建 `Set` + `flatMap` 列表）；`PickupView` 无拾取物时不重传实例矩阵（原每帧上传 512 × 16 float）；`ChunkView.setView2d` 只在值变化时遍历槽位（原每帧对所有障碍设可见性 / 触发 `update(0)` 复位）；`Renderer.setGradeState` 修复失效 uniform（见上）。
- **验证**：`tests/unit/render/qualityGovernor.test.ts` 锁定三档预设 / GPU 初档 / 连续慢窗降档 / 高帧不降 / 预热期忽略 / 卡顿帧计慢窗 / 超大间隔丢窗 / `lock` 锁定 / medium→low；`docs/PHASES.md` 头部「当前进度与交接」记录第四批验收数据。

---

## 9. P8：受击反馈、性能优化与完整自测（2026-12-28）

### 9.1 受击与速度表现（纯表现层，不参与判定）

- `src/render/Effects.ts`：`trauma`（0..1，受击 0.45 / 护盾破碎 0.55 / 死亡 0.75 叠加，每秒衰减 3.4）→ `trauma² × (确定性三角噪声)` 得到相机局部右 / 上位移（最大 0.11 / 0.08m）与绕视线滚转（0.018 rad）；`chromatic`（0..1，每秒衰减 5.2）→ `Renderer` 合成着色器 `uChromatic`，在画面边缘按 `dir · 0.006 · uChromatic · (0.35 + edge)` 做红 / 蓝通道分离采样。`App.render` 在 `CameraRig.update` 写入理想机位后调用 `effects.update(frameDelta)` 与 `effects.applyTo(camera)`；下一帧 `CameraRig` 重新写入理想位姿，不累积漂移。
- 设置开关（`Settings.screenShake / reduceMotion`）：`App.applyRuntimeSettings` 在构造首帧与每次 `changeSetting` 时调用——`effects.setOptions`（关屏幕震动或开减少动态效果立即清零震动；减少动态效果下色差脉冲恒 0）、`speedLines.setReduceMotion` / `sideSpeedLines.setReduceMotion`（冻结脉动，3D 风线收短 0.82×）；`App.render` 中减少动态效果时速度径向拉伸目标恒为 0。
- `AudioManager`：解锁后创建 WebAudio 循环 2s 白噪声 → bandpass(760Hz, Q 0.65) → 增益（`speedLevel × masterVolume × 0.055`，`setTargetAtTime` 0.12s 平滑）；`setSpeedLevel` 由 `App.render` 每帧写入（`active && !dead ? speedRatio : 0`）；暂停 / 切后台静音；`playRecover()` 用 triangle 振荡器 392→784Hz 0.28s 上升双音（受击恢复时由 `App` 触发）。

### 9.2 性能优化（首段三档与全程中位数均 < 150 draw call、< 100k 三角面）

- `ChunkView`：`createPairedStripGeometry` 把近 / 远侧壁、双侧草地、双侧路缘、双侧边轨各合并成 1 个几何（2 条带共享一套三角索引，每槽位 10 → 6 次绘制）；`decoDashes / decoBands / decoPosts` 为跨槽位共享的 3 个 InstancedMesh（`appendAlong` 写入）；路侧 17 类 / 近景 7 类改为每类元素一个 `THREE.BatchedMesh`（3D 原色一套 + 2D 降饱和一套，同一材质每套 1 次 multi-draw）；`rebuildScenery` 按 `update(time, anchorZ?)` 的可见范围（3D：anchor+132m / anchor−12m；2D：anchor+30m / anchor−16m）重建实例并隐藏范围外障碍，相机前进 ≥4m 才重排；`setView2d` 只切换两套批次可见性；路面槽位整段裁剪（3D：anchor+150m / anchor−20m；2D：anchor+34m / anchor−20m，超出雾外 / 相机身后 / 正交视野的槽位不提交绘制；锚点是角色 z，3D 相机在锚点身后 10m、画面下缘看到锚点身后约 4m 的地面，故 3D 身后阈值取 20m 覆盖稳定 / 登场 / 转镜各阶段的可见范围）；起点 chunk（index = 0）被同步到时按其起点生成 40m 直线路面补丁（`APRON_LENGTH`），仅起点在可见后界内时显示，避免菜单 / 起跑时相机身后露出底层田野。
- `ThemeManager`：`pairBackdropGeometry` 把每层远景几何复制成「左右两侧 × 前后两份」共 4 份合入 1 个几何，每层 1 个网格（远景 24 → 6 次绘制）。
- `PlayerView` / `SceneBuilder`：角色 GLB 网格 `castShadow = false`，由 layer 1 低面数胶囊（`CapsuleGeometry(0.3, 1.08, 2, 6)`，滑铲时 `scale.y 0.5`、补偿下沉）投射实时阴影；阴影相机 `layers.enable(1)`；光环 5 枚浮游晶片合并为 1 个 `InstancedMesh`（每帧写实例矩阵，5 → 1 次绘制）。
- `ObstacleView`：`style.paper` 装饰件不投射阴影；装饰件收集到 `root.userData.accentMeshes`，3D 下距相机锚点 > 78m 隐藏（远距 LOD；动态控制可见性的崩塌平台装饰 / 相位墙装饰除外）。`PickupView`：金币 `LatheGeometry` 段数 16 → 10、不投射阴影、按玩家前后（−16 / +104m）裁剪绘制、空类型 `InstancedMesh` 直接隐藏（`visible = count > 0`）。`paperKit.ballPart`：半径 ≤ 0.45m 的小球自动 `detail 0`（20 面）。
- 实测（无头 Chrome SwiftShader，1280×720，`?skipMenu=1&god=1&fx=...`，含阴影 / 后期，首段三次采样中位数）：low 115 draw / 87.1k 三角面；medium 122 / 95.5k；high 124 / 96.8k。3000m 全程实跑（low，`--scenario p8` 两次各 63–67 次采样）：中位 121–128 draw / 74.5–77.5k 三角面，飞行物预警在场时瞬态峰值 164–172；2D 平均 121 / 峰值 148。

### 9.3 无头模拟与自动驾驶（dev-only）

- `tests/sim/simulateRun.ts`：固定 60Hz 步长，按 `App.fixedUpdate` 顺序驱动真实系统（`ChunkSpawner` / `ChunkWorld` / `DimensionManager` / `PlayerController` / `RunManager` / `ProjectileSpawner` / `PickupManager` / `ScoreManager`）与 `Autopilot`；换维登场期复现 `entrance` 的相对位移 + 缓拍速度覆盖（按 16:9 宽高比推算 `entranceRelative2d/3d`）。
- `src/app/Autopilot.ts`：`ChunkSolver.solveChunk` 的 `live` 入口从真实玩家状态（x / y / vy / 跳跃次数 / 滑铲计时 / 变道插值 / 土狼时间）求解剩余路段；`withLookahead` 拼接下一段同维度 chunk 的障碍（z 偏移）；`desiredPlanConstraint` 把会合点在本段 / 前瞻段内的导弹作为 `missile` 约束（±0.62m 会合窗口，高度阈值留余量）；求解顺序：带约束严格解 → 无约束严格解 → 允许落坑救回解；导弹规避 `buildMissilePolicy` 用与 `PlayerController` 一致的固定步运动学（输入 / 滑铲计时 / 重力 / 落地）预演生成整段动作序列，进入会合前净空区（`clearance.before / speed`）后由 evasion 队列逐帧执行，执行完丢弃旧计划按真实状态重规划；3D 下按 `projectedLane` 判断导弹是否会落到玩家车道。
- `ChunkSolver`：`forbidBelowGround`（禁止 y < −0.02 的落坑路径）、`missile`（`SolverMissileConstraint`）、每候选动作前 `prepareObstacles` 重新恢复崩塌平台状态；`CrumbleObstacle.restore` 修复 `-1` 哨兵与逐帧计时偏差（按整步数重放 `timer += dt`）。
- `scripts/sim-run.ts` 用 vite `createServer({ server: { middlewareMode: true } })` + `ssrLoadModule('/tests/sim/simulateRun.ts')` 加载 TypeScript 模块（零新增依赖）。

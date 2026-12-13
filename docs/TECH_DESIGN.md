# 技术设计（TECH_DESIGN）

> 《折界跑酷 / Dimension Dash》的架构说明与关键实现取舍。
> P5 第一段已落码（chunk 数据管线 + 中心线缓弯，占位外观）；主题外观、计分、UI、音效在本文件增量补充。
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
| `app/`      | 装配、固定步长循环、输入、事件总线、调试面板、存档（P7） | 不写具体玩法规则                                     |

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
→ 相机（3D/2D 混合）→ 速度风线 → HUD → 渲染 → 调试面板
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
| `rotateDuration` / `entranceDuration` | 3D→2D 0.85s / 1.30s；2D→3D 无转镜 / 1.10s                                             |
| `elapsed`                         | 0→转镜 + 登场；`phase` 由此判定 `stable` / `rotate` / `entrance`                         |
| `rotateProgress` / `entranceProgress` | 各自 **SmoothStep** 0→1：转镜驱动相机圆弧与投影，登场进度供面板 / 测试                |
| `entranceTime`                    | 登场 **线性** 0→1：驱动缓入缓出速度曲线与缓拍锚点（中段镜头 / 跑道 30%）的推进进度        |
| `protectionElapsed`               | 0→`max(0.5s, 转镜 + 登场 + 0.15s)`（3D→2D 2.30s / 2D→3D 1.25s）；期间 `obstacleChecksEnabled = false` |
| `convergeElapsed`                 | 0→0.15s；2D 锁中道时 x 从切换瞬间位置收束到 0                                            |

转镜结束是**切点**：`cutReached` / `consumeCut()` 只返回一次 true，由 `App` 原子切换切片裁剪、
3D 网格 / 2D 代理可见性与 HUD 徽章；`flash` 为切点三角包络（前 0.10s / 后 0.15s）。
转镜进度 `rotateProgress` 仅在转镜阶段从 0 增到 1，登场 / 稳定态直接 0 / 1；
`App` 用它派生的连续量（如风线淡出）计算风线强度，不再驱动投影或裁剪。

### 3.3 StateMachine（P7 计划）

Boot → Menu → Appearance → Playing → Paused → Results。P4 不引入，避免与现有
P2 最小暂停 / P3 临时结算重复实现；P7 接入时把 `App.paused` 与 `resultsShown` 收编。

---

## 4. 碰撞层与矩阵（P3 落码）

`core/collision/layers.ts` 定义 6 个环境层：

| 层        | 2D  | 3D  | 语义                                 |
| --------- | --- | --- | ------------------------------------ |
| `world`   | ✓   | ✓   | 实体阻挡：地面、天花板、低梁、立柱   |
| `hazard`  | ✓   | ✓   | 命中触发 Stumble（立柱则接触即失败） |
| `trigger` | ✓   | ✓   | 触发区域（P6 起）                    |
| `pickup`  | ✓   | ✓   | 金币 / 星星（P6）                    |
| `phase2d` | ✓   | —   | 2D 相位墙（P6，下带 / 上带）         |
| `phase3d` | —   | ✓   | 3D 相位墙（P6）                      |

矩阵不是「层 × 层」互斥表，而是「该层在哪个维度激活、命中后的语义」。
`solid / hazard / lethal` 三个列表由 chunk 运行时（`ChunkRuntime` 预计算、`ChunkWorld` 按当前模式合并）按层规则拆出；
`?track=debug` 时仍由 P3 的临时调试轨道提供。
**碰撞层与维度切换解耦**：P4 切换维度时只切输入与相机，不改碰撞层的激活集合；
`phase2d / phase3d` 的激活在 P6 实现。

---

## 5. 维度系统（P4）

### 5.1 排期：ChunkSpawner（P5 起；原 `DimensionDirector` 已删除）

排期与生成是一体的：没有独立的「维度导演」。`ChunkSpawner.update(playerZ)` 维护玩家周围的 chunk
（前方 `chunk.lookAheadDistance = 190m`、身后 `recycleBehindDistance = 40m`），并负责换维排期。
生成前沿永远不越过「下一次未定案切点的候选边界」，所以暂存的目标模式内容一定还没进入玩家视野，丢弃它不会造成画面跳变。

- 距上一次切换（或起点）取 **60–90m 随机整数**（`dimension.minInterval / maxInterval`）；
  候选切点 = `锚点 + 间隔` 之后的**第一个真实 chunk 边界**（真实长度 20–40m，不再是 P4 的 20m 虚拟边界）。
- **切点必须落在出口斜率为 0 的直线边界**：2D / safe 段必须直线，弯道中途切换会留下折角。
  前沿到达候选边界时出口斜率不为 0，就先补一段衔接 chunk（`connectorDefinition`：入口斜率 = 上一段出口斜率、
  出口斜率 0、无障碍）回到直线，并记为 `deferred`。
- 切换点安全性（落地安全窗 `switchSafety.ts`）：到达候选边界后，用**目标模式**暂存覆盖安全窗的 chunk
  （不进激活列表、不参与碰撞与渲染），把暂存内容里的障碍列表交给 `isSwitchLandingSafe(boundary, mode, obstacles)`。
  安全窗长度 = `速度 × 保护时长 + 速度 × switchReactionLead(0.6s)`（3D→2D ≈ 29m、2D→3D ≈ 18.5m）；
  相关车道按目标模式取（2D 全车道 / 3D 仅全景与中道），覆盖 `gap / low_bar / pillar / iron_frame / guardrail`。
  判定直接用与模式无关的障碍列表，不用随模式变化的运行时投影。
  - 安全：提交暂存内容、记录切点（`normal`；经过补衔接或后移则为 `deferred`）；
  - 不安全且扫描距离 `< maxSafetyScanDistance`（60m）：丢弃暂存，按当前模式再补一个 chunk，推进到下一个真实边界重试；
  - 不安全且扫描超限：在当前边界**强制切换**（`bestEffort`）。
- 保护期物理语义保持不变：过渡保护期间仅跳过 hazard / lethal，**坠落（断崖）与被 world 实体阻挡仍结算**；
  掉坑 / 卡墙由落地安全窗选点规避，best-effort 兜底时仍可能坠死 / 被挡（可接受）。
- 起始 3D，第一次切 2D，之后交替；固定种子（`20261213`）保证同一次启动 / 重开可复现——
  生成事件序列（补 chunk / 暂存 / 丢弃 / 提交）与玩家推进节奏无关。
- `upcomingSwitch` 返回下一个已定案切点 `{ distance, mode, adjustment }`（候选边界还没生成到时为 `null`）；
  `consumeSwitch(distance)` 到达切点返回目标模式且只返回一次。预警由 `App` 按
  `(plan.distance − z) / run.speed ≤ warnLeadTime(1.5s)` 判定，不额外维护计时器。
- 清单在构造时校验一次（`validateChunk`）：不合规的 chunk 记 `console.error` 并跳过；
  池里没有入口斜率匹配的 chunk 时回退到衔接 chunk；`empty: true`（`?track=debug`）只生成无障碍直线 chunk。
- **没有任何手动切换入口**：输入层只映射 W/S/A/D/Esc/R，调度器是唯一的切换来源。

### 5.2 过渡与输入：DimensionManager

| 项        | 值                                                                                                           |
| --------- | ------------------------------------------------------------------------------------------------------------ |
| 过渡时长  | **两段式**：3D→2D 转镜 **0.85s** + 登场 **1.30s**；2D→3D 无转镜 + 登场 **1.10s**，转镜 SmoothStep、登场锚点用线性 `entranceTime` |
| 过渡保护  | `max(0.5s, 转镜 + 登场 + 0.15s)`（3D→2D 2.30s / 2D→3D 1.25s），期间 `PlayerController` 跳过 hazard / lethal 判定 |
| 2D x 收束 | 0.15s，从切换瞬间的 x 收束到 0，之后锁 0                                                                     |
| 2D 变道   | A/D 无效；`LaneSystem.snapToCenter()` 立即归中                                                               |
| 切回 3D   | x 保持 0，登场（1.10s）结束后开放 A/D                                                                 |
| 速度      | 不重置；`RunManager` 不感知维度，全程恒定 10 m/s，切换前后速度连续                                             |

实现细节：

- 切到 2D 的同一逻辑步：`beginSwitch('2d', lanes.x)` 先捕获收束起点，再 `lanes.snapToCenter()`。
  因此 `LaneSystem` 立刻回到中道，而玩家可见的 x 由 `DimensionManager.constrainLaneX()` 插值，
  切回 3D 时不会突然弹回旧车道。
- 过渡保护不是受击无敌：只跳过障碍判定，坠落（脚下无地面）仍然结算；
  同一个逻辑步里被实体挡住时，位置照常夹停。

### 5.3 相机：追尾 3D ↔ 正交侧视 2D（方案 A）

**一台 `PerspectiveCamera`，其 `projectionMatrix` 在透视与正交之间插值**：
3D 是角色后方 10m、高 4.2m 的追尾相机（FOV 52°，注视前方 18m），2D 是 -X 方向、
正交半高 5.3、距离 16 的侧视。换维拆成两段：`rotate`（转镜）→ `entrance`（目标模式内登场），
切点 = 转镜结束帧。转镜阶段相机沿**绕角色的圆弧**从源姿态转到目标姿态，视线 yaw / pitch 与投影矩阵
同步插值，转镜结束时投影精确到达 0 / 1；登场阶段投影已固定，只调整目标模式的构图。
相机路径在房间近侧上方，不穿墙。

**两种登场（缓拍，中段 30%）**：登场阶段镜头与跑道按「缓入缓出」曲线推进——前 0.22s 由 100% 平滑降到 30%、
中段保持、末 0.28s 平滑回到 100%，因此切点与结束帧的镜头速度都与正常前进连续（无急刹 / 猛加速）；
角色按脚本速度跑（`relative / entranceDuration + 缓拍比例 × run.speed`），结束帧精确落在稳定构图，
随后角色、跑道、镜头同速：
- **3D→2D**：转镜终点把角色放在画面左边缘约 6%（前视距离由宽高比反推
  `edgeLookAhead = orthoSize × aspect × (1 − 2 × entranceScreenX2d)`，16:9 约 8.29m）；
  登场锚点 `z − (edgeLookAhead − side.lookAhead) × entranceTime` 推进，角色跑到前视
  `side.lookAhead = 3.6m` 的相对位置，稳定在屏幕左侧约 32%（16:9）。
- **2D→3D**：无转镜，切换瞬间相机即在角色身后 `entranceBehind3d = 2.5m`、朝 +Z（瞬时投影 / 机位切换由切点闪光遮盖），角色在镜头前方但纵向出画（屏位 `--`）；
  登场锚点 `z − (chase.distanceBehind − entranceBehind3d) × entranceTime` 推进，相机相对角色退到
  `z = 角色 z − 10m` 的追尾位，角色从画面下缘进入并稳定在屏幕中央 50%±3%。

| 项          | 值                                                                                                        |
| ----------- | --------------------------------------------------------------------------------------------------------- |
| 3D 投影     | Perspective，FOV 52°（16:9 水平约 80°）                                                                   |
| 3D 相机     | `(0, 4.2, cameraZ − 10)`，注视 `(0, 1.2, cameraZ + 18)`                                                   |
| 2D 投影     | Orthographic，半高 5.3                                                                                    |
| 2D 相机     | `(-16, 3, cameraZ + 3.6)`，注视 `(0, 3, cameraZ + 3.6)`                                                   |
| 2D 视口     | lookAhead 3.6m：角色稳定在画面左约 32%                                                                    |
| 3D→2D 登场  | 切点角色 6%（edgeLookAhead 约 8.29m）；缓拍锚点推进，前视 8.29 → 3.6m，角色 6% → 32%                     |
| 2D→3D 登场  | 切点相机 `(0, 4.2, 角色 z − 2.5)` 朝 +Z，角色纵向出画（屏位 `--`）；缓拍推进到追尾位，下缘 → 50%±3%      |
| 缓拍比例    | 登场速度曲线：前 `entranceSlowRampIn = 0.22s` 缓入、中段 `entranceSlowFactor = 0.3`、末 `entranceSlowRampOut = 0.28s` 缓出；切点 / 结束帧速度均为 100% |
| 过渡        | 3D→2D 转镜 0.85s + 登场 1.30s；2D→3D 无转镜 + 登场 1.10s，转镜 SmoothStep、登场锚点线性             |
| 近 / 远平面 | 0.1 / 400                                                                                                 |
| 裁剪 / 闪光 | 切点原子切换裁剪（3D 关闭 → 2m）；切点闪光为三角包络（前 0.10s / 后 0.15s）+ 「降维 / 升维」        |

透视矩阵与正交矩阵在 `CameraRig` 里预先算好（`Matrix4.makePerspective` /
`makeOrthographic`）。**只有转镜阶段的中间值**才按 rotateProgress 逐元素 lerp 并写入
`camera.projectionMatrix` / `projectionMatrixInverse`；转镜结束与登场 / 稳定态直接使用精确的
透视或正交矩阵。这样 2D 端是真正的正交平面：地面顶面收成一条边、障碍代理压平；3D 端是真正的透视追尾。

> 逐元素混合会让「角色所在深度」的缩放先变小、到端点再快速放大（角色看起来从画面下方冒出再弹回）。
> 因此转镜中间值会按角色所在深度重新归一化 x / y 缩放：参考深度处的缩放随 rotateProgress 线性变化，
> 角色屏高全程约 17%、脚底稳定在地面上方约 18%–22%。投影精确到 0 / 1 时不做归一化
> （失败慢镜头下角色可能在相机身后）。

**为什么 2D 是正侧视而不是沿 +Z 正对**：这是一款沿 +Z 前进的跑酷。若 2D 沿 +Z 看，
障碍会与角色在屏幕上重叠、无法判断距离；正侧视（屏幕右 = +Z）才能用横向位置表达「还有多远」。
3D 是车后追尾，看到三条车道与前方障碍，和 2D 侧视相差约 90°。

**过渡时间线**：

| 阶段 / 进度       | 发生什么                                                                 |
| ----------------- | ------------------------------------------------------------------------ |
| rotate 0→1（3D→2D 0.85s / 2D→3D 无转镜） | 相机沿圆弧转到目标姿态，yaw / pitch 与投影同步插值；风线在转镜内淡出 |
| 切点（rotate=1）  | 投影精确到 0 / 1；裁剪（3D 关闭 ↔ 2m）、3D 网格 / 2D 代理可见性、HUD 徽章原子切换；闪光开始收尾 |
| entrance 0→1（3D→2D 1.30s / 2D→3D 1.10s） | 投影固定，镜头 / 跑道按缓入缓出曲线推进（0.22s 降到 30% → 平台 → 0.28s 回到 100%，切点 / 结束无缝）：3D→2D 前视 edgeLookAhead → 3.6m（屏位 6%→32%）；2D→3D 相机从角色身后 2.5m 退到追尾位（屏位 `--`→50%）；结束帧精确对齐稳定构图 |
| 闪光              | 切点前 0.10s 升到 1、切点后 0.15s 收到 0（三角包络）                     |

**失败慢镜头**：玩法 `player.lead` 上限仍是 7.5m（`docs/BALANCE.md` §5.4），2D 身后约 6m、
3D 追尾在角色后 10m；相机层按 `deathLeadScale = 1.2` 放大前移量（9m），即可在 lead 走满前
把角色甩出画面。玩法数值与 F1 的「落后」不变，结算仍等 lead 走满并停留 `resultsDelay` 后才出现。

### 5.4 场景：chunk 视图（P5 第一段，占位外观）

P4 的体素房间（`TrackView` + `CorridorView`）已删除，P5 起场景完全由 chunk 驱动：`ChunkView` 按
`chunk.index % 16` 复用槽位，每个槽位是一段沿中心线铺设的路面 ribbon 加实例化装饰，障碍由
`ObstacleVisualFactory` 创建。主题化外观、路侧元素与远景在 P5 第二段补。

| 元素     | 做法                                                                                           |
| -------- | ---------------------------------------------------------------------------------------------- |
| 路面顶面 | 固定顶点数的 ribbon（每 `sampleStep = 2m` 一行），按 chunk 的中心线与切线重写顶点，法向偏移保证等宽；不重新分配几何体 |
| 地板侧壁 | 近 / 远两侧各一条 ribbon（`floorWidth = 30m` 两侧，从地面到 `floorThickness`）；2D 侧视下近侧侧壁是地面厚度的主要表现 |
| 边轨     | 赛道两侧各一条细 ribbon（`trackWidth` 边缘内缩 0.05m）                                          |
| 车道虚线 | `InstancedMesh`，周期 4m，沿**绝对 z** 摆放；相邻 chunk 在边界处斜率相同 → 无缝衔接          |
| 速度带   | `InstancedMesh`，周期 6m，横跨赛道                                                             |
| 边柱     | `InstancedMesh`，周期 12m，赛道外沿；挂裁剪平面                                                |
| 障碍     | `ObstacleVisualFactory`：共享单位盒 / 单位平面与材质，创建只分配 `Object3D`；根节点放在「中心线 x + 车道偏移」并绕 Y 旋转中心线切线角，碰撞中心与显示严格对齐 |

**2D 投影与材质级 localClipping**：`renderer.localClippingEnabled = true`，
`CameraRig` 持有两个法线 ±X 的 Plane，但只赋给**车道装饰与障碍**材质
（虚线 / 速度带 / 边柱 / 边轨 / 障碍）。路面顶面与地板侧壁**不赋裁剪平面**，所以 2D 侧视仍能看到完整地面厚度。

- 碰撞投影在数据侧完成：`projectBox2d` 把车道障碍的 x 收到中央车道宽（全宽障碍保持原样），
  `ChunkRuntime` 同时预计算 3D / 2D 两套盒，`ChunkWorld.setProjected2d(true)` 只切换取哪一套。
- 显示由 `ObstacleVisual.setView2d` 切换：全宽横梁 / 侧车道障碍在 2D 隐藏真实网格、显示全亮扁平面代理
  （轻障碍拼出「低栏 / 细高框」轮廓并加白色描边，最小可视 z 厚度 0.5m）；中央道障碍直接用真实几何。
- 裁剪中心跟随中心线（`setClipLimit(halfWidth, centerline(cameraZ))`）：3D 下半宽取到
  `clipOpenHalfWidth` 以上即关闭（常量 `1e6`），2D 下为 `sliceHalfWidth = 2m`；
  平面数量始终为 2，切换不触发 shader 重编译。

**2D 可视范围（附录 A13 重定义）**：

```text
3D 追尾：FOV 52° / 相机在角色后 10m、高 4.2m / 注视前方 18m
2D 正交：ortho 半高 5.3 / 距离 16 / lookAhead 3.6
角色 1.8m ≈ 17% 屏高；地面线在底部约 22%；角色横向约 32%
```

2D 是纯正交平面：地面顶面、车道虚线、速度带都收成一条边，障碍代理与边柱压成平面轮廓。
3D 追尾用透视提供近大远小和前方纵深。

### 5.5 2D 切片与速度风线（实现细节）

- **裁剪**：两个裁剪平面（法线 ±X）由 `CameraRig` 持有，但通过 **材质级 localClipping** 使用：
  `renderer.localClippingEnabled = true`，只有车道装饰与障碍材质挂 `clippingPlanes`。
  路面顶面与地板侧壁不挂，所以 2D 侧视仍能看到完整地面厚度。
  裁剪中心跟随中心线（`constant = halfWidth + centerline(cameraZ)`）；
  3D 时半宽取 `1e6`（关闭裁剪），2D 时 2m；平面数量始终为 2，切换不触发 shader 重编译。
  裁剪半宽随 blend 从「关闭」收到 2。
- **速度风线**：位于两侧 `x ±4.3–6.2`，按 blend 连续淡出（不是 `visible` 硬开关）。
- **2D 速度参照**：边柱（12m）+ 速度带（6m）+ 近侧地板侧壁；
  正交下地面顶面与车道虚线不可见；P5 第二段补路侧与远景，P8 再补 2D 专用风线与视差。
- **2D 投影与可读性代理**：A/B/C 三车道的横向障碍在 2D 下都投影到中央道：
  `ChunkWorld.setProjected2d` 在 3D / 2D 两套预计算盒之间切换，碰撞数组与显示代理共用同一份投影。
  全宽横梁 / 侧车道障碍在 2D 隐藏真实网格，显示全亮扁平面代理；中央道障碍直接用真实几何。
  断崖是地面顶面上的洞，2D 正交侧视下顶面收成一条边，洞与红色前后沿都不可见，因此在近侧
  地板侧壁加一块朝 -X 的单面黑色断面 + 红色上沿 / 竖边。P6 的 ObstacleView 沿用这套规则。
- 侧车道装饰与障碍在 P5 / P6 继续走同一套投影约定。

### 5.6 HUD 与预警

- 底部中央 `3D 视角 / 2D 视角` 两个标签叠放，在切点原子翻转（`dimensionBlend` 直接 0 / 1）。
- 换维期间全屏青白闪光 + 居中「降维 / 升维」，以切点为中心的三角包络（前 0.10s / 后 0.15s）；不做水彩 / 整体变色。
- 切换前 1.5s 在徽章上方出现琥珀色脉冲文案「即将切换 2D / 3D」；
  预警按当前速度把剩余距离换算成时间（`(plan.distance − z) / run.speed ≤ 1.5s`），不额外维护计时器。
- 车道指示移到左下，给底部中央的维度徽章让位（P7 换成完整 HUD 布局）。

---

## 6. Chunk 系统（P5 第一段已落码）

数据流：`data/index.ts` 清单 → `validateChunk`（构造时校验一次）→ `ChunkRuntime`（中心线 + 3D/2D 两套碰撞盒）
→ `ChunkWorld`（按当前模式合并成 `CollisionWorld`）→ `PlayerController` / `ChunkView` 只读。

- **生成**：`ChunkSpawner` 维持玩家前方约 190m（`chunk.lookAheadDistance`，约 5–9 个 chunk）、
  身后 40m 回收（`recycleBehindDistance`，至少留 1 个 chunk）。选池规则：同模式、不重复上一个 id、
  入口斜率与上一段出口斜率相同（C1 连续）；没有匹配项时回退到衔接 chunk。
- **中心线**：chunk 局部 `z ∈ [0, length]`，`x(t)` 为三次 Hermite（`t = z / length`），
  端点切线斜率取 `entrySlope / exitSlope`。`centerlineX(z)` 在 chunk 边界处连续、斜率连续；
  渲染、相机、裁剪、风线与碰撞全部走同一条中心线：`worldX = centerlineX(z) + laneOffset`。
  斜率上限 `maxSlope = 0.2`（约 11.3°）、单段横移上限 `maxShift = 6m`；**2D / safe chunk 禁止带 `curve`**。
- **碰撞**：障碍坐标是「相对中心线的车道偏移 + 世界前进轴 z」，`obstacleGeometry` 一次算出 3D 与 2D 两套盒
  （2D 把车道障碍收到中央车道宽），玩家碰撞只读 `ChunkWorld` 的 `groundHeightAt / solids / hazards / lethalHazards`。
  断崖（`gap`）表现为 `groundHeightAt` 的空窗，不进碰撞列表。
- **换维**：切点吸附到真实 chunk 边界，且必须落在出口斜率为 0 的直线边界（否则先补衔接 chunk）；
  落地安全窗用目标模式暂存内容里的障碍列表判定。详见 §5.1。
- **可复现**：固定种子；同种子下生成事件序列与玩家推进节奏无关，重开回到同一条轨道。
- **空轨模式**：`new ChunkSpawner({ manifest, empty: true })` 只生成 20m 无障碍直线 chunk（`?track=debug` 用）。
- 第二段（未做）：三种主题外观、路侧元素、远景与路面细节；对象复用（当前每个 chunk 新建运行时，
  回收靠数组移出；`ChunkView` 槽位复用几何体）。

JSON 字段、校验规则与当前清单见 `docs/CHUNK_FORMAT.md`。

---

## 7. 关键取舍

| 取舍                 | 选择                                                                                                   | 原因                                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| 过渡实现             | 单台透视相机：转镜沿绕角色圆弧移动，yaw / pitch / projectionMatrix 同时插值；登场只调目标构图 | 参考视频的追尾/侧视机位与「汽车从左侧边缘出场」；3D→2D 0.85s + 1.30s、2D→3D 无转镜 + 1.10s，切点原子切换，避免投影中途登场与角色飞出画面 |
| 视角关系             | 3D 追尾 ↔ 2D 正交侧视，相差约 90°                                                                      | 同一关卡两个正交视角；2D 是真正的平面                                                                  |
| 裁剪平面             | 材质级 localClipping，只裁车道装饰 / 障碍；平面对象始终复用；3D 关闭裁剪          | 地面厚度与路侧在 2D 必须保留；避免切换时 shader 重编译                                           |
| 弯道                 | 中心线用三次 Hermite，斜率 ≤ 0.2、单段横移 ≤ 6m；2D / safe 段必须直线                      | 缓弯只做「温和横移」，不引入分叉 / 岔路；渲染、相机、裁剪、碰撞共用一条中心线                    |
| 2D 锁中道的 x 所有权 | `DimensionManager` 管插值，`LaneSystem` 立即归中                                                       | 切回 3D 不弹回旧车道；收束可单测，不依赖渲染                                                           |
| 过渡保护             | 只跳过障碍判定，不跳过坠落 / 实体                                                                      | 「过渡保护」不是无敌；3D→2D 2.30s / 2D→3D 1.25s 覆盖转镜 + 登场 + 0.15s 余量                                       |
| 预警计算             | 距离 ÷ 当前速度，不维护独立计时器                                                                      | 速度连续变化时误差 < 1 帧；少一份状态，易单测                                                          |
| 2D 前视距离          | 2D `ortho 5.3`、距离 16、lookAhead 3.6                                                                 | 角色约 17% 屏高、地面在底部 22%、横向约 32%                                                            |
| 失败前移             | 相机层 `deathLeadScale = 1.2`                                                                          | 2D 身后约 6m、3D 追尾在角色后 10m；玩法 lead 7.5m 仍不变                                               |
| 调试起跑             | dev-only `?startDistance=240`                                                                          | 正式游玩从 0 开始；用于跳过前段直接看下一次切换（P5 起默认轨道是 chunk 内容，不再需要先躲 22 个调试障碍） |

---

## 8. 调试与验证入口

| 入口                        | 说明                                                                                               |
| --------------------------- | -------------------------------------------------------------------------------------------------- |
| F1                          | 调试面板：FPS、绘制调用、FOV、yaw / pitch、距离 / 速度 / 车道、x、维度 / 混合、切换点、预警 / 保护、当前 `chunk <id>` / 碰撞体数 |
| `?startDistance=240`        | **仅 dev**：从指定距离起跑，用于验证下一次维度切换；发布构建忽略                                 |
| `?track=debug`              | 仅 dev：改用 P3 的 22 个调试障碍固定轨道（`ChunkSpawner` 空轨模式）；默认是 chunk 内容            |
| `?god=1`                    | 仅 dev：不判定障碍（空碰撞世界），用于在浏览器里跑完整条 chunk 轨道；P6 随调试轨道一起删除       |
| `?forceNoWebGL2=1`          | 仅 dev：WebGL2 兜底页                                                                              |
| `scripts/smoke-browser.ts`  | `--scenario p3 / p3-pillar / p4 / p4-2d`（自动加 `?track=debug`）；`--scenario p5`（自动加 `?god=1`）校验 chunk 标识变化 / 碰撞体 / 弯道 yaw 摆动 / 3D→2D 切换 / 无异常 |
| `scripts/smoke-throttle.ts` | CPU 降速 6×，验证固定步长钳制                                                                      |

浏览器冒烟测试用无头 Chrome + DevTools 协议（零依赖）；无头环境是软件渲染，FPS 不具参考性。

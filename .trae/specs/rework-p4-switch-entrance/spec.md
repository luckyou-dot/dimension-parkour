# P4 换维镜头衔接与角色登场 Spec

## Why

P4 目前用一条连续的 `blend2d` 同时驱动相机旋转、投影混合和 3D→2D 登场，导致换维没有清晰的「衔接」节奏；3D→2D 的登场峰值发生在投影混合中途，固定 15m 前视会把角色甩出画面；2D→3D 完全没有「从镜头后方追上来」的登场。用户要求本轮先把换维镜头与登场动画做好，其余问题暂缓。

## What Changes

- 换维拆成**两段式**：`rotate`（快速转镜）→ `entrance`（目标模式内角色登场），不再用一条 blend 同时承担所有表现。
- 3D→2D：转镜结束时角色出现在**画面左边缘**，登场阶段滑到**左侧 1/3**。
- 2D→3D：**取消转镜**——切换瞬间（`rotateDurationTo3d = 0`）瞬时切入相机在**角色身后 2.5m** 的 3D 构图（角色在镜头前方但纵向出画，屏位 `--`，瞬时投影 / 机位切换由切点闪光遮盖）；随后登场阶段（1.10s）镜头 / 跑道按**缓入缓出曲线（中段 30%）**缓拍，角色按脚本速度跑，追到追尾位并落到**画面中央**。
- **缓拍登场**：登场期间镜头、跑道和背景不是定格，而是按缓入缓出曲线放缓（中段 30%，两端回到 100%）；只有角色按脚本速度跑，切点与结束帧速度连续，结束帧无缝接回正常前进（三者同速）。
- 投影矩阵、切片裁剪、3D 网格 / 2D 代理的可见性在**转镜结束的切点原子切换**，并用切点闪光遮盖。
- F1 面板新增 `转镜` / `登场` / `屏位`，用于单测和 smoke 验证登场路径。
- **BREAKING**：`DimensionManager` 过渡语义由单一 `blend2d` 改为 `rotate` / `entrance` 两阶段，`CameraRig.update` 入参同步调整。

本规格**不包含**：恒定起步速度、切换安全窗、2D 障碍代理几何 / 碰撞来源重构、其它场景 bug。这些已确认的方向记录在文末「后续待办」，本轮不实现、不改动现有行为。

## Impact

- 受影响能力：换维镜头、角色登场、换维保护时长、调试面板、smoke 验证。
- 受影响代码：`src/app/config.ts`、`src/gameplay/DimensionManager.ts`、`src/render/CameraRig.ts`、`src/app/App.ts`、`src/app/DebugPanel.ts`、`src/render/DebugTrackView.ts`（仅可见性时机）、对应单测、`scripts/smoke-browser.ts`、`docs/PHASES.md`、`docs/BALANCE.md`、`docs/TECH_DESIGN.md`。

## ADDED Requirements

### Requirement: 两段式换维

系统 SHALL 把每次换维拆成 `rotate` 与 `entrance` 两个阶段，阶段由 `DimensionManager` 统一驱动，相机 / 视图只读阶段状态。

| 方向 | 转镜 | 登场 | 保护总时长（含 0.15s 余量） |
| --- | --- | --- | --- |
| 3D→2D | 0.55s | 1.00s | 1.70s |
| 2D→3D | 无（0s） | 1.10s | 1.25s |

- `rotate` 阶段：相机从源姿态沿绕角色的圆弧转到目标姿态，投影从源投影过渡到目标投影；转镜结束时投影必须精确到达 0 或 1，登场阶段不再混合投影。
- **2D→3D 转镜时长 = 0**：切换瞬间直接进入 `entrance`（跳过 `rotate`），相机瞬时切到角色身后 2.5m 的 3D 构图、投影瞬时由正交切到透视，以上瞬时切换由切点闪光遮盖；`rotateProgress` 在转镜时长为 0 时恒为 1，不得出现除零 / NaN。
- `entrance` 阶段：投影已固定为目标模式，构图参数保持切点值；镜头 / 跑道按缓入缓出曲线（中段 30%）推进缓拍锚点，角色按脚本速度跑，结束帧精确回到稳定构图。
- 切点 = 转镜结束、登场开始的那一帧；`cutReached` 必须只触发一次。

#### Scenario: 阶段顺序
- **WHEN** 触发任意方向换维
- **THEN** 面板依次显示 `转镜 → 登场 → 无`，`混合` 在切点后直接为 0 或 1，不出现长时间中间值。

### Requirement: 缓拍登场（中段 30%，缓入缓出）

登场阶段 SHALL 让镜头、跑道和背景按缓入缓出曲线推进：中段约为当前速度的 30%（`config.camera.entranceSlowFactor`），两端平滑回到 100%，只有角色按脚本速度跑，使切点 / 结束帧速度连续、结束帧与稳定构图精确对齐。

- 线性进度：`entranceTime = (elapsed − rotateDuration) / entranceDuration`（0→1，**非** SmoothStep）。
- 速度曲线：前 `entranceSlowRampIn = 0.22s` 由 100% 平滑降到 30%、中段保持、末 `entranceSlowRampOut = 0.28s` 平滑回到 100%；切点与结束帧速度均为 100%，不允许急刹 / 猛加速。
- 缓拍锚点：`cameraZ = 角色 z − relative × entranceTime`，其中 `relative` 在 3D→2D 为 `edgeLookAhead − side.lookAhead`，在 2D→3D 为 `chase.distanceBehind − entranceBehind3d`。
- 角色脚本速度：`relative / entranceDuration + 缓拍比例 × run.speed`；登场结束后恢复 `run.speed`。
- 登场期间仍处于过渡保护窗口，障碍判定关闭。

#### Scenario: 速度与接回
- **WHEN** 任意方向登场进行中
- **THEN** 镜头 / 跑道速度由 100% 平滑降到约 30% 再平滑回到 100%，角色相对赛道向前跑；切点与结束帧无速度跳变，登场结束帧角色、跑道、镜头恢复同速。

### Requirement: 3D→2D 左边缘缓拍登场

系统 SHALL 在 3D→2D 的切点把角色放在画面左边缘，并在登场阶段缓拍滑到左侧 1/3。

- 登场起始前视距离由**当前宽高比**计算：`edgeLookAhead = orthoSize × aspect × (1 − 2 × 0.06)`，使角色屏幕横向落在 **6% ± 1%**，且必须仍在画面内。
- 登场锚点按 `edgeLookAhead − side.lookAhead` 的 relative 从切点推进到稳定位（镜头 / 跑道 30% 速度），角色按脚本速度跑到前视 `side.lookAhead = 3.6m` 处，落在 **32% ± 3%**。
- 登场阶段角色横向单调向右；脚底屏幕高度保持 18%–24%，角色屏高保持 14%–19%，不允许上下跳或飞出画面。
- 转镜阶段角色从当前构图连续移到左边缘，不得中途反向。

#### Scenario: 登场起点
- **WHEN** 3D→2D 到达切点
- **THEN** 角色完整可见，屏幕横向为 6% ± 1%，不是 15m 前视导致的画面外位置。

#### Scenario: 登场落位
- **WHEN** 3D→2D 登场结束
- **THEN** 角色稳定在画面左侧 32% ± 3%，脚底与屏高仍在 2D 构图区间。

### Requirement: 2D→3D 身后 2.5m 缓拍登场（方案 A）

系统 SHALL 优先实现方案 A：切点相机在角色身后 2.5m（角色纵向出画），登场时镜头按缓入缓出曲线（中段 30%）后退，角色从画面下缘追上来到中央。

- **本方向不做转镜**：`rotateDurationTo3d = 0`，切换瞬间直接进入 `entrance`；相机从 2D 侧视正交瞬时切到角色身后 2.5m 的透视构图，投影也瞬时切换，均由切点闪光遮盖，不存在绕角色的旋转过程。
- 切点相机位置：`x = 0`、`y = chase.height`、`z = 角色 z − entranceBehind3d`，`entranceBehind3d = 2.5m`，朝向 +Z，俯角使用追尾俯角；此时角色在镜头前方但纵向出画（投影 y < −1），`屏位` 显示 `--`。
- 登场锚点按 `chase.distanceBehind − entranceBehind3d` 的 relative 从切点推进到稳定位（镜头 / 跑道 30% 速度），角色按脚本速度跑；相机相对角色退到 `chase.distanceBehind`，角色从画面下缘进入，最终稳定在屏幕横向 **50% ± 3%** 的追尾构图。
- 结束帧必须与稳定追尾构图精确对齐，角色、跑道、镜头恢复同速。
- 不允许反向播放 2D 登场（不能先甩到左边缘）、不允许瞬移或二次弹跳。
- 若实机出现相机穿过角色头顶的可见穿模帧，允许登场起始加 1.0–1.5m 横向偏移并在登场结束回 0；不得改变最终构图。
- 方案 A 经用户实机审查若仍不接受，再切换到方案 B（固定追尾 + 角色从下缘滑入），方案 B 不在本规格实现。

#### Scenario: 切点出画
- **WHEN** 2D→3D 到达切点
- **THEN** 屏幕内看不到角色（纵向出画，`屏位 --`），相机在角色身后约 2.5m，看向前方赛道。

#### Scenario: 追上来到居中
- **WHEN** 2D→3D 登场进行中
- **THEN** 镜头 / 跑道按缓入缓出曲线（中段 30%）后退，角色从画面下缘出现并平滑上浮，登场结束时横向为 50% ± 3%，位于画面下方中央。

### Requirement: 切点原子切换与闪光

系统 SHALL 在切点同一帧完成以下切换，切点前后不允许出现半 3D / 半 2D 的混合画面：

- 投影矩阵从源投影到达目标投影（转镜结束时已完成）。
- 切片裁剪：转镜阶段保持 3D 的 4.5m，切点收窄到 2D 的 2m。
- 3D 障碍网格隐藏、2D 障碍代理显示（只改可见性时机，不重做代理几何）。
- HUD 维度徽章从源模式切到目标模式。

切点闪光以切点为中心形成三角包络：切点前约 0.10s 起亮、切点后约 0.15s 收掉；闪光不得遮挡整个登场阶段。

#### Scenario: 无残影
- **WHEN** 转镜阶段尚未到切点
- **THEN** 画面仍是源模式（3D 网格可见、2D 代理不可见）。

#### Scenario: 切点连续
- **WHEN** 切点帧
- **THEN** 相机位置与朝向连续，只有投影 / 可见性 / 徽章在闪光覆盖内切换。

### Requirement: 调试面板与可验证性

系统 SHALL 在 F1 面板暴露换维阶段：

- `转镜`：`无` / `转镜` / `登场`。
- `登场`：0–100%（登场阶段进度）。
- `屏位`：角色屏幕横向百分比（1 位小数）；角色纵向出画（不可见）时显示 `--`。
- 现有 `维度` / `混合` 字段保留；`混合` 在转镜结束时直接变为 0 或 1。

#### Scenario: smoke 校验
- **WHEN** 运行 `node scripts/smoke-browser.ts --scenario p4 --wait 500`
- **THEN** 能抓到 `转镜 → 登场 → 稳定` 三态，并校验 3D→2D 登场起点 ≤ 10%、终点 29–33%；2D→3D 切点 `屏位 --`、登场终点 47–53%，控制台无异常。

## MODIFIED Requirements

### Requirement: 换维期间的输入与保护

- 从 `beginSwitch` 起立即锁变道，直到登场结束；2D 锁中道与 x 收束规则不变。
- 障碍判定从 `beginSwitch` 起关闭，保护覆盖 `rotate + entrance + 0.15s` 后恢复。
- 碰撞投影来源保持现状（`beginSwitch` 时切到目标模式）；由于保护覆盖整个换维，转镜期间不会产生判定误差。本规格不改碰撞来源。

### Requirement: 2D 切片与速度风线

- 切片半宽只在切点从 4.5m 收到 2m，转镜阶段不再提前收窄。
- 速度风线、速度曲线、受击恢复均保持现状，不因换维改动。

## REMOVED Requirements

### Requirement: 单一 blend 驱动的 3D→2D 登场 bump

**Reason**: 登场峰值发生在投影混合中途，固定 15m 前视会把角色甩出画面，无法稳定实现「左边缘 → 1/3」。

**Migration**: 删除 `entranceBump` 与 `blendStages.entranceLookAhead`；改用转镜结束后的纯 2D 登场。`blend2d` 不再作为唯一过渡信号。

## 后续待办（本规格不实现）

- 恒定 11 m/s：用户已确认开局即同速，删除 8.5→14 提速；等换维稳定后单独实现。
- 切换安全窗：用户已选「扫描安全点切换」；等换维稳定后单独实现。
- 2D 障碍显示 / 投影异常：代理几何与碰撞 AABB 统一来源、侧道投影一致性，后续单独修复。
- 2D→3D 方案 B：固定追尾 + 下缘滑入，仅在方案 A 实机效果不被接受时启用。

> 上述前三项（恒定 11 m/s、切换安全点、2D 障碍显示修复）已在下方「P4 收尾补充（2026-12-12）」中实现；方案 B 仍不实现。

---

## P4 收尾补充（2026-12-12，本规格新增范围）

### Why

换维镜头与登场已完成。此前「后续待办」中延后的三项（全程恒定 11 m/s、切换点扫描安全点、2D 障碍显示 / 投影异常修复）现在处理；并顺带清理 P4 十余轮迭代留下的弃用 / 冗余代码。截图显示 2D 侧视下轻障碍（护栏杆 / 细铁架）因代理过小退化成小点 / 细线，需要「可读性占位」修复。

### What Changes

- **2D 轻障碍可读性占位**（临时，P6 ObstacleView 接管前）：`DebugTrackView` 的 2D 代理把**护栏杆**画成「低栏 + 两根立柱」、**细铁架**画成「细高框架」，两者给最小可视厚度 ≈ 0.5m 并加高对比描边，保证 2D 侧视清晰可读；碰撞与投影不变（仍 A/B/C 归中道、可跳 / 可过）。
- **全程恒定 11 m/s**：`CONFIG.run` 去掉 8.5→14 提速曲线，改为常量 11 m/s；速度感表现（风线）改用固定参考区间，恒定速度下强度稳定、不消失。
- **切换点扫描安全点**：`DimensionDirector` 支持注入「该距离是否安全」谓词；排期吸附到边界后若落在障碍附近，则沿 20m 边界向前扫描到安全点（有最大扫描距离上限，超出则强制切换）。App 用当前障碍源（P4 = `DEBUG_OBSTACLES`）提供谓词；缺省恒真 → 行为不变。
- **代码整理（行为不变）**：删除 `CameraRig.blend2d`（与 `projectionBlend` 重复）；删除 `DimensionManager` 生产未用的 `fromMode / blend2d / laneConverged / laneLocked`；合并重复的 `DimensionPhase` 类型为单一来源；HUD 维度徽章改回切点原子切换并移除失效的 `hudFadeStartBlend / hudFadeEndBlend` 配置；清理与现状不符的过时注释。
- **BREAKING（内部 API）**：移除上述 getter、重复类型定义与 `hudFade*` 配置键；相应单测同步调整。

### Impact

- 受影响能力：2D 障碍显示、速度曲线、切换排期、HUD 徽章、内部代码整洁度。
- 受影响代码：`src/render/DebugTrackView.ts`、`src/app/config.ts`、`src/gameplay/RunManager.ts`、`src/gameplay/DimensionDirector.ts`、`src/app/App.ts`、`src/gameplay/DimensionManager.ts`、`src/render/CameraRig.ts`、`src/ui/Hud.ts`、对应单测（`speedCurve / stumble / dimensionDirector / dimensionManager / cameraRig`）、`scripts/smoke-browser.ts`、`docs/*`。

### ADDED Requirements

#### Requirement: 2D 轻障碍可读性占位

系统 SHALL 在 2D 侧视下把轻障碍（护栏杆、细铁架）渲染成清晰可读的占位轮廓，而不是退化成小点 / 细线。

- 护栏杆：画成低栏（横杆 + 两根立柱），轮廓覆盖自地面（y=0）到栏顶（y≈0.71）的高度，最小可视厚度 ≥ 0.5m，带高对比描边。
- 细铁架：画成细高框架，全高 1.7m，最小可视厚度 ≥ 0.5m，带高对比描边。
- `low_bar` / `pillar` 的 2D 代理保持现状；显示与碰撞仍共用 `projectBox2d` 投影（A/B/C 归中道、宽度取车道宽）。
- 仅改 `DebugTrackView` 的代理几何，不改碰撞、投影或玩法；P6 正式 `ObstacleView` 会重用同一投影 / 代理规则。

##### Scenario: 2D 侧视可读性
- **WHEN** 处于稳定 2D 且前方存在护栏杆 / 细铁架
- **THEN** 屏幕上能看到清晰的「低栏 / 细高框」轮廓（不再是约 0.14m 小点或细线），角色仍可通过跳跃穿越护栏杆或直接通过铁架。

#### Requirement: 全程恒定 11 m/s

系统 SHALL 让角色从 0m 到任意距离始终保持 11 m/s。

- `speedAtDistance(distance)` 对任意距离返回常量 11。
- 速度感（风线）以固定参考区间换算，恒定速度下强度稳定、不消失。
- Stumble 减速 / 恢复逻辑保持现状（目标速度改为恒定的 12）。

##### Scenario: 恒定速度
- **WHEN** 在起跑（约 0m）与 3000m 处采样运行速度
- **THEN** 两者均为 11 m/s，速度风线正常显示。

#### Requirement: 切换点扫描安全点

系统 SHALL 仅在安全点触发换维。

- `DimensionDirector` 支持注入 `isSafeSwitchPoint(distance: number): boolean`；缺省恒真，行为与现在一致。
- 排期吸附到虚拟边界（20m）后，若该点不安全，则每次前进一个虚拟边界继续扫描，直到安全或达到 `maxSafetyScanDistance`；超出上限则强制使用当前候选点（避免无限推迟）。
- App 用当前障碍源提供谓词：P4 使用 `DEBUG_OBSTACLES`，判定为「候选边界与任一障碍中心的距离 ≥ `switchSafetyClearance` 即安全」。
- 谓词必须在固定种子下确定性运行，保证单测 / 冒烟可复现。

##### Scenario: 不安全点前移
- **WHEN** 规划边界附近存在障碍
- **THEN** 切换点前移到下一安全边界；**WHEN** 未注入谓词（默认恒真）**THEN** 排期与旧行为完全一致。

### MODIFIED Requirements

#### Requirement: HUD 维度徽章

- 徽章按切点原子切换（直接切到目标模式），不再依赖 0.4–0.6 的连续交叉淡入；移除 `hudFadeStartBlend / hudFadeEndBlend`。切换后可见结果与现状一致（3D / 2D 标签在切点翻转、闪光不变）。

### REMOVED Requirements

#### Requirement: 速度关键帧提速曲线

**Reason**: 改为全程恒定 11 m/s。
**Migration**: `CONFIG.run` 改为常量 11（去掉 `speedKeyframes`）；`speedAtDistance` 返回常量；速度感参考区间抽为固定配置；`speedCurve.test.ts` / `stumble.test.ts` 改为断言恒定速度。

#### Requirement: 死代码 getter 与重复类型

**Reason**: P4 迭代遗留、生产代码未引用。
**Migration**: 删除 `CameraRig.blend2d`（用 `projectionBlend`）、`DimensionManager.fromMode / blend2d / laneConverged / laneLocked`；`DimensionPhase` 统一为单一来源；同步更新 `cameraRig.test.ts` / `dimensionManager.test.ts`。

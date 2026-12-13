# 换维安全距离保证 + 速度感加强 Spec

## Why
两个实机体验问题：

1. **换维时前方障碍物太近、反应不过来**：现有「落地安全窗」只用于**选点**，扫描 60m 找不到安全点时会 **best-effort 兜底硬切**；而且切点前一刻可能还在躲障碍，紧接着就换维。
2. **速度感偏慢**：恒定 10 m/s、3D 追尾 FOV 固定 52°、风线强度只有约 0.27（`speedRatioAt(10) ≈ 0.27`）、2D 下风线完全淡出，路面参照（虚线 4m / 速度带 6m）也偏疏。

## What Changes
- **切点后净空由「选点」改为「构造」**：暂存（pending）的目标模式内容中，凡与落地安全窗 `[切点, 切点 + 安全窗长度]` 相交的障碍一律剔除（不区分车道，含 gap / low_bar / pillar / iron_frame / guardrail），再提交为激活 chunk；取消 best-effort 兜底与 60m 安全扫描。
- **新增切点前净空**：候选边界前 `run.speed × dimension.switchApproachLead`（默认 1.0s，11 m/s 下约 11m）范围内若有障碍，则在该边界补一段等长的无障碍直线进场段，切点推进到该段末端（记为 deferred）；进场段本身无障碍，因此最多推迟一次。
- **HUD 预警三态收敛为两态**（普通 / 已自动避让），删除「前方复杂」文案与颜色。
- **2D 视野拉远**：`camera.side.orthoSize` 5.3 → 6.2、`camera.side.lookAhead` 3.6 → 4.2，角色仍稳定在画面横向约 31%，16:9 下方前方可视由约 13.0m 增至约 15.2m（角色屏高约 17% → 14.5%）。
- **速度 10 → 11 m/s**；速度感参考区间改为 `[stumble.minSpeed, run.speed]`（巡航时 `speedRatioAt = 1`）；风线更密（44 → 64）、更长（1.8–4.2m → 2.4–6.0m）、更亮（maxOpacity 0.45 → 0.6）；3D 追尾 FOV 52° → 58°；路面虚线周期 4 → 3m、速度带周期 6 → 4m；2D 新增画面上部的侧视速度线（3D 下淡出）。
- **玩法规则不变**：跳跃 / 滑铲 / 碰撞 / Stumble / 计分不变；过渡保护语义不变（只跳过 hazard / lethal，坠落仍结算）；障碍间距常量（`clearanceAfterJump` / `clearanceAfterSlide`）不随提速调整。

## Impact
- Affected specs: `add-safe-switch-guard`（MODIFIED：安全窗由选点改为构造；REMOVED：best-effort 兜底与安全扫描）、`rework-p4-switch-entrance`（MODIFIED：2D 侧视构图常量）。
- Affected code: `src/app/config.ts`、`src/gameplay/chunks/ChunkSpawner.ts`、`src/gameplay/chunks/SafeChunks.ts`、`src/gameplay/switchSafety.ts`、`src/gameplay/RunManager.ts`、`src/render/CameraRig.ts`、`src/render/SpeedLines.ts`、`src/render/ChunkView.ts`、`src/app/App.ts`、`src/ui/Hud.ts`、`src/ui/texts.ts`、`tests/unit/*`、`scripts/smoke-browser.ts`、`docs/*`。
- **取舍（需知悉）**：每次换维前后都会有一段无障碍区——3D→2D 约 11 + 32 = 43m、2D→3D 约 11 + 20 = 31m，而换维间隔为 60–90m，赛道整体障碍密度会明显下降、节奏更宽松。如需保持密度可后续调整 `dimension.minInterval / maxInterval`；本轮不改。

## ADDED Requirements

### Requirement: 切点后落地净空由构造保证
系统 SHALL 在定案切点时，把暂存的目标模式内容中所有与落地安全窗 `[切点, 切点 + 安全窗长度]` 相交的障碍剔除（不区分车道；按障碍沿 z 的厚度 ± 玩家半径判定相交），再提交为激活 chunk。安全窗长度仍为 `run.speed × (switchProtectionDuration(mode) + switchReactionLead)`，不写死米数。

#### Scenario: 窗内障碍被剔除
- **WHEN** 暂存内容在落地窗内含 gap / low_bar / pillar / iron_frame / guardrail
- **THEN** 提交后的激活 chunk 在该窗口内没有任何障碍

#### Scenario: 窗外障碍保留
- **WHEN** 暂存内容的障碍整体位于落地窗之后
- **THEN** 该障碍原样保留，位置与类型不变

#### Scenario: 不存在兜底硬切
- **WHEN** 任意种子、任意候选边界
- **THEN** 每个已定案切点的落地窗内都没有障碍，且 `SwitchAdjustment` 只可能为 `normal` / `deferred`

### Requirement: 切点前净空
系统 SHALL 保证切点前 `run.speed × dimension.switchApproachLead` 范围内没有障碍：候选边界前该范围内若存在障碍（按厚度 ± 玩家半径判定），则在该边界追加一段长度等于该距离的无障碍直线进场段，把候选边界推进到该段末端并标记为 `deferred`，然后再定案。

#### Scenario: 切点前有障碍则补进场段
- **WHEN** 候选边界前约 11m 内存在障碍
- **THEN** 先追加一段等长无障碍进场段，切点定案在该段末端，`adjustment === 'deferred'`

#### Scenario: 切点前已净空
- **WHEN** 候选边界前该范围内无障碍
- **THEN** 直接定案，不追加进场段

#### Scenario: 最多推迟一次
- **WHEN** 已追加进场段
- **THEN** 在其末端定案，不再因切点前净空二次推迟

### Requirement: 2D 前方可视距离提升
系统 SHALL 采用 `camera.side.orthoSize = 6.2`、`camera.side.lookAhead = 4.2`，使稳定 2D 下角色仍位于画面横向约 31%，16:9 下方前方可视距离 ≥ 15m。

#### Scenario: 稳定 2D 构图
- **WHEN** 处于 2D 稳定阶段（16:9）
- **THEN** 角色屏幕横向比例在 31% ± 3%，前方可视距离 ≥ 15m

### Requirement: 巡航速度与速度感
系统 SHALL 把 `run.speed` 设为 11 m/s，并把速度感参考区间设为 `[stumble.minSpeed, run.speed]`，使巡航时 `speedRatioAt(run.speed) === 1`；风线数量 / 长度 / 最大不透明度按 What Changes 提升；3D 追尾 FOV 固定 58°；路面虚线周期 3m、速度带周期 4m；2D 下提供位于画面上部（高于角色与障碍）的侧视速度线，3D 下淡出。

#### Scenario: 巡航时速度感最强
- **WHEN** 速度等于 `run.speed`
- **THEN** `speedRatioAt` 为 1，风线为最大长度与最大不透明度

#### Scenario: Stumble 时速度感回落
- **WHEN** 受击减速到 `stumble.minSpeed` 附近
- **THEN** `speedRatioAt` 趋近 0，风线变短变淡但仍可见

#### Scenario: 2D 下有速度参照且不遮挡
- **WHEN** 处于稳定 2D
- **THEN** 画面上部有沿前进方向流动的速度线，且不与角色 / 障碍重叠

## MODIFIED Requirements

### Requirement: 换维排期（ChunkSpawner）
原「候选不安全 → 沿 20m 边界扫描至多 60m → 仍不安全则 best-effort 强制切换」改为「候选边界前净空不足 → 追加进场段；切点后落地窗内障碍由构造剔除 → 恒安全，直接定案」。`SwitchAdjustment` 由 `'normal' | 'deferred' | 'bestEffort'` 收敛为 `'normal' | 'deferred'`；`dimension.maxSafetyScanDistance` 与扫描状态移除；候选边界斜率不为 0 时先补衔接 chunk 的规则不变；同一种子下内容与排期完全可复现不变。

#### Scenario: 固定种子可复现
- **WHEN** 同一 seed 重新开始
- **THEN** chunk 序列与切点序列完全一致

### Requirement: HUD 换维预警
由三态（普通 / 已自动避让 / 前方复杂）改为两态（普通 / 已自动避让）；删除「前方复杂」文案与颜色，其余文案与触发时机（提前 `warnLeadTime`）不变。

#### Scenario: 推迟时提示
- **WHEN** 切点因切点前净空被推迟且进入预告时间
- **THEN** HUD 显示「已自动避让」文案与避让颜色

### Requirement: 2D 侧视构图常量
`camera.side.orthoSize` / `camera.side.lookAhead` 按 ADDED 要求调整；3D→2D 登场起点仍由 `entranceScreenX2d = 0.06` 反推（`edgeLookAhead = orthoSize × aspect × (1 − 2 × 0.06)`），终点仍为约 31%；2D→3D 登场构图（身后 `entranceBehind3d`、纵向出画、终点居中）不变。

#### Scenario: 登场构图不变
- **WHEN** 3D→2D 与 2D→3D 登场
- **THEN** 屏位仍为 6% → 31% 与 `--` → 50%，无跳变

## REMOVED Requirements

### Requirement: best-effort 兜底切换与安全扫描
**Reason**: 用户反馈「换维时有时前方障碍物太近反应不过来」，兜底硬切正是来源；落地净空改为构造保证后不再需要。
**Migration**: `SwitchAdjustment.bestEffort`、HUD「前方复杂」态、`dimension.maxSafetyScanDistance`、扫描状态（`firstCandidate` 等）一并移除；`isSwitchLandingSafe` / `switchLandingClearance` 若已无生产引用则连同其单测删除，保留 `computeSwitchSafetyWindowLength`（落地窗长度仍由它推导）。

## 已确认的关键决策
1. 切点后净空：**强制保证**（构造），不再兜底。
2. 切点前净空：**要**，默认 `dimension.switchApproachLead = 1.0s`（≈ 11m）。
3. 2D 视野：**拉远镜头**（orthoSize 6.2 + lookAhead 4.2），角色变小可接受。
4. 速度：**提到 11 m/s**，并按「只加强视觉」方向提升速度感；不改障碍间距常量、不改玩法规则。

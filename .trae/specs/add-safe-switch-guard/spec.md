# 安全预警切换 Spec

## Why
实测发现：换维切点只按「切点前后 6m 无障碍」判定（`App.isSwitchSafePoint`），但换维有约 1.25–1.70s 的过渡保护，玩家在这段时间内以约 11 m/s 前进约 11–19m 且不判定障碍；保护结束时正前方常正好有障碍（2D 还锁中道、侧道障碍投影到中道不可左右躲），导致「切换后落地即撞上 / 掉坑」。而且调试轨道每 20m 边界都恰好离障碍 5m（<6m），现有扫描对所有边界都判不安全，实际总是退化为强制 `候选+60m`，等于没有避让。

需要一种「安全预警切换」：自动探测落地区是否安全，不安全就推迟到更安全的切点，并在 HUD 上文字预警。目标是消除「换维后落地即撞 / 过渡中掉坑 / 被墙卡住」的挫败感。

## What Changes
- **新增「方向相关的落地安全窗」判定**：安全窗 = 过渡保护行程 + 落地反应余量；目标 2D 把所有车道视作居中（投影），目标 3D 只计全景障碍和中道障碍。
- **过渡保护语义保持不变**：保护期内仍只跳过 hazard / lethal 判定；坠落（断崖）与被 world 实体阻挡**仍然结算**（按你的选择）。因此「消除掉坑 / 卡墙」完全依赖下方「落地安全窗」把切点选到净空足够的位置，而非改变保护期物理。
- **换维排期改为「安全优先」**：候选切点不安全 → 沿 20m 边界向前扫描到首个安全点；超过 `maxSafetyScanDistance` 仍无安全点 → 在这些候选边界里取「落地前方净空最大」的一个（best-effort），不再盲目 `候选+60m`。
- **HUD 换维预告升级为三态**：普通 / 已自动避让 / 前方复杂注意躲避，文字与颜色区分。
- 其余保持不变：速度恒定 11 m/s、切换间隔 40–60m、切点原子切换、保护时长数值不变、跳跃 / 滑铲 / 碰撞 / 计分等玩法规则不变。

## Impact
- Affected specs: `rework-p4-switch-entrance`（切点安全判定由「6m 气泡」升级为「落地安全窗」，属 MODIFIED）。
- Affected code: `src/app/config.ts`、`src/gameplay/DimensionDirector.ts`、`src/app/App.ts`、新增 `src/gameplay/switchSafety.ts`、`src/ui/Hud.ts`、`src/ui/texts.ts`、`tests/unit/*`、`docs/BALANCE.md`、`docs/TECH_DESIGN.md`、`docs/PHASES.md`。

## ADDED Requirements

### Requirement: 方向相关的落地安全窗判定
系统 SHALL 提供纯函数 `isSwitchLandingSafe(distance, mode)`（便于单测），判定从切点起到「保护行程 + 反应余量」结束的窗口内，按目标模式的相关车道是否存在会导致「撞上 / 阻挡 / 掉坑」的障碍。
- 相关车道：`mode === '2d'` 时**所有车道**（A/B/C 投影居中）；`mode === '3d'` 时**全景障碍（lane = null）与中道（lane = 1）**，侧道轻障碍可后期变道躲、不计。
- 覆盖障碍类型：`gap`（掉坑）、`low_bar` / `pillar`（world 实体阻挡，命中致命/失败）、`iron_frame` / `guardrail`（hazard）。
- 判定使用 `DEBUG_OBSTACLES`（含 kind / lane / z / depth，模式无关），不使用运行时 `track.solids`（其投影随当前模式变化）。

#### Scenario: 目标 2D 时侧道障碍计入
- **WHEN** 目标为 2D，且侧道存在立柱/护栏落在窗口内
- **THEN** 判为不安全（2D 投影后位于中道）

#### Scenario: 目标 3D 时侧道轻障碍忽略
- **WHEN** 目标为 3D，仅侧道存在 `iron_frame` / `guardrail`，全景与中道无障碍
- **THEN** 判为安全

#### Scenario: 断崖判不安全
- **WHEN** 窗口内存在 `gap`
- **THEN** 判为不安全

### Requirement: 保护行程与反应余量的推导
系统 SHALL 由当前速度与各方向保护时长计算「保护行程」，并用配置的反应余量 `switchReactionLead`（秒）计算「落地反应距离」；安全窗长度 = 保护行程 + 反应距离，不写死具体米数。
- 保护时长（每方向）= `max(transitionInvincibleDuration, rotateDuration + entranceDuration + transitionProtectionMargin)`（沿用现有公式，3D→2D≈1.70s、2D→3D≈1.25s）。
- 保护行程（保守）= `run.speed × 保护时长`；反应距离 = `run.speed × switchReactionLead`。

#### Scenario: 参数由配置推导
- **WHEN** `run.speed` 或换维时长配置变化
- **THEN** 安全窗长度随之变化，无需改动判定逻辑

### Requirement: 安全优先的自动推迟
系统 SHALL 在排期时优先选择安全切点：候选不安全时沿 `switchSafetyScanStep`（20m）向前扫描至多 `maxSafetyScanDistance`（60m）；若存在安全点则用**首个**安全点；若扫描上限内无安全点，则在这些候选边界中选择「落地前方到最近相关障碍净空最大」的一个（best-effort）。

#### Scenario: 候选不安全则后移
- **WHEN** 候选边界的落地安全窗不安全、+20m 处安全
- **THEN** 本次切点取 +20m 处

#### Scenario: 上限内无安全点取净空最大
- **WHEN** 扫描范围内所有边界都不安全
- **THEN** 取「落地前方净空最大」的边界，而非固定 `candidate + 60`

### Requirement: HUD 安全预警（三态）
系统 SHALL 在换维预告（提前 `warnLeadTime`）区分三态文案与颜色：
- **普通**：保持现有「即将换维」文案；
- **已自动避让**：本次切点因安全被推迟/调整（非原始随机点）时，显示「换维区已自动避让 · 即将换维」并换色；
- **前方复杂**：best-effort 兜底时显示「前方换维区复杂 · 注意躲避」。

#### Scenario: 被避让时提示
- **WHEN** 本次切点由自动推迟得到且进入预告时间
- **THEN** HUD 显示避让文案与避让颜色

#### Scenario: 兜底时提示
- **WHEN** 本次切点触发了 best-effort 兜底
- **THEN** HUD 显示「前方复杂」文案

## MODIFIED Requirements

### Requirement: 切换点安全判定
原「候选边界与任一障碍中心 z 距离 ≥ 6m」的 `isSwitchSafePoint(distance)` 升级为方向相关的「落地安全窗」判定；接口增加目标模式参数（`isSafeSwitchPoint(distance, mode)`）。未注入安全谓词时，排期行为仍与旧版一致（固定种子可复现）。

#### Scenario: 未注入谓词保持旧排期
- **WHEN** 未注入安全谓词（缺省谓词恒真）
- **THEN** 排期与旧版完全一致

## REMOVED Requirements

### Requirement: 6m 气泡安全判定
**Reason**: 只保证切点本身 6m 净空，忽略过渡保护行程与落地反应距离；且所有 20m 边界恒不安全，导致盲目 `+60m`。
**Migration**: 由「落地安全窗 + 自动推迟」取代；`switchSafetyClearance` 由安全窗参数取代，保留 `switchSafetyScanStep` / `maxSafetyScanDistance`，新增 `switchReactionLead`。

## 已确认的关键决策
1. **保护期内坠落仍结算**（你的选择）：不引入「不掉落 / 不被阻挡」的穿越态，保护期物理语义保持现状（只跳过 hazard / lethal，断崖坠落与 world 实体阻挡仍生效）。掉坑 / 卡墙由「落地安全窗」选点规避，best-effort 兜底时仍可能坠死 / 被挡，属可接受风险。
2. **best-effort 兜底**（你的选择：可以）：整段扫描无安全点仍切一次，取净空最大点。调试轨道 10m 均匀密度几乎必然走兜底；真实 chunk（每 500m 有 35m 喘息）才能找到真正安全点。
3. `switchReactionLead` 默认 0.6s（反应距离 ≈ 6.6m），先按此实现，等你实机反馈后再调。

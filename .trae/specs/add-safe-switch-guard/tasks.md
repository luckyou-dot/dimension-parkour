# Tasks

- [x] Task 1: 新增方向相关的落地安全窗纯函数 `isSwitchLandingSafe`（R1）
  - [x] SubTask 1.1: 新建 `src/gameplay/switchSafety.ts`，定义 `DimensionMode` 入参、读取 `DEBUG_OBSTACLES`
  - [x] SubTask 1.2: 按模式筛选相关车道（2d=全车道；3d=lane===null 或 lane===1）
  - [x] SubTask 1.3: 覆盖 gap / low_bar / pillar / iron_frame / guardrail，对窗口 [切点, 切点+窗长] 判冲突（含 depth）
  - [x] SubTask 1.4: 导出纯函数便于单测

- [x] Task 2: 由速度与保护时长推导安全窗长度（R2）
  - [x] SubTask 2.1: `src/app/config.ts` 新增 `dimension.switchReactionLead`（默认 0.6）
  - [x] SubTask 2.2: 在 `switchSafety.ts` 提供 `computeSwitchSafetyWindowLength(speed, mode)`，复用现有保护时长公式
  - [x] SubTask 2.3: 确认 3D→2D≈1.70s、2D→3D≈1.25s 与既有配置一致

- [x] Task 3: 安全优先的自动推迟排期（R3）
  - [x] SubTask 3.1: `DimensionDirector` 的 `isSafeSwitchPoint` 签名改为 `(distance, mode)`
  - [x] SubTask 3.2: 候选不安全时按 `switchSafetyScanStep`（20m）扫描至多 `maxSafetyScanDistance`（60m），取首个安全点
  - [x] SubTask 3.3: 上限内无安全点则取「落地前方到最近相关障碍净空最大」的候选（best-effort），移除盲目 `候选+60`
  - [x] SubTask 3.4: 记录本次切点是否为自动推迟 / 是否 best-effort（供 HUD 三态使用）
  - [x] SubTask 3.5: 未注入谓词时排期与旧版完全一致（固定种子可复现）

- [x] Task 4: 保持过渡保护物理语义不变（保护期坠落仍结算）（决策 #1）
  - [x] SubTask 4.1: 确认保护期仅跳过 hazard / lethal，断崖坠落（groundHeightAt===null）与 world 实体阻挡仍生效
  - [x] SubTask 4.2: 不引入「不掉落 / 不被阻挡」的穿越态（不改 PlayerController / DimensionManager）

- [x] Task 5: HUD 三态安全预警（R5）
  - [x] SubTask 5.1: `HudState.dimensionWarning` 扩展为携带三态（普通 / 已自动避让 / 前方复杂）
  - [x] SubTask 5.2: `src/ui/texts.ts` 增加避让 / 复杂文案
  - [x] SubTask 5.3: `Hud.ts` 按三态渲染文字与颜色
  - [x] SubTask 5.4: `App.ts` 依据 Task 3.4 的记录设置预警态

- [x] Task 6: 接入 App 装配
  - [x] SubTask 6.1: `App.ts` 用 `isSwitchLandingSafe(distance, mode)` 替换旧 `isSwitchSafePoint`
  - [x] SubTask 6.2: 传入 `run.speed` 让窗长随速度推导

- [x] Task 7: 单元测试
  - [x] SubTask 7.1: `switchSafety` 相关车道筛选（2d 全车道 / 3d 忽略侧道轻障碍）
  - [x] SubTask 7.2: gap / world 实体 / hazard 冲突用例
  - [x] SubTask 7.3: 安全优先扫描（候选不安全→后移 20m；上限内无安全点→净空最大）
  - [x] SubTask 7.4: 未注入谓词排期与旧基线 60/120/180/240/300m 一致
  - [x] SubTask 7.5: 回归测试锁定「保护期内跨 gap 仍坠落 / 仍结算」（防止后续误加穿越态）

- [x] Task 8: 文档同步
  - [x] SubTask 8.1: `docs/BALANCE.md` 说明安全窗推导与 `switchReactionLead`
  - [x] SubTask 8.2: `docs/TECH_DESIGN.md` 说明安全优先排期与「保护期坠落仍结算」的边界
  - [x] SubTask 8.3: `docs/PHASES.md` 记录本能力

# Task Dependencies
- Task 2 depends on Task 1
- Task 3 depends on Task 1, Task 2
- Task 5 depends on Task 3
- Task 6 depends on Task 1, Task 3
- Task 4 为保持现状的确认项，与 Task 1–3 可并行
- Task 7 depends on Task 1–6
- Task 8 可与 Task 7 并行

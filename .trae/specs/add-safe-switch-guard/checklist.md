# Checklist

## 功能实现
- [x] `src/gameplay/switchSafety.ts` 提供 `isSwitchLandingSafe(distance, mode)` 纯函数，按模式筛选相关车道（2d 全车道 / 3d 仅全景与中道），覆盖 gap / low_bar / pillar / iron_frame / guardrail
- [x] 安全窗长度由 `run.speed × 保护时长 + run.speed × switchReactionLead` 推导，不写死米数；`config.ts` 含 `switchReactionLead`（默认 0.6）
- [x] `DimensionDirector.isSafeSwitchPoint` 接口为 `(distance, mode)`；候选不安全时按 20m 步长扫描至多 60m，取首个安全点
- [x] 扫描上限内无安全点时取「落地前方净空最大」的候选（best-effort），不再盲目 `候选+60`
- [x] 过渡保护物理语义保持不变：保护期仅跳过 hazard / lethal，断崖坠落与 world 实体阻挡仍生效（不引入穿越态）
- [x] 「消除掉坑 / 卡墙」由落地安全窗选点保证；best-effort 兜底时仍可能坠死 / 被挡（可接受）
- [x] HUD 三态预警（普通 / 已自动避让 / 前方复杂）文字与颜色生效
- [x] 无安全谓词注入时，固定种子排期与旧基线 60/120/180/240/300m 完全一致

## 质量门
- [x] `pnpm exec tsc --noEmit` 通过
- [x] `pnpm test -- --run` 全部通过（含新增 switchSafety / 排期 / 穿越态用例）
- [x] `pnpm build` 通过
- [x] `node scripts/smoke-browser.ts --scenario basic --wait 500` 通过且 exceptions 为空
- [x] `node scripts/smoke-browser.ts --scenario p3 --wait 500` 通过且 exceptions 为空
- [x] `node scripts/smoke-browser.ts --scenario p3-pillar --wait 500` 通过且 exceptions 为空
- [x] `node scripts/smoke-browser.ts --scenario p4 --wait 500` 通过且 exceptions 为空

## 文档
- [x] `docs/BALANCE.md` 记录安全窗推导与 `switchReactionLead`
- [x] `docs/TECH_DESIGN.md` 记录穿越态与安全优先排期
- [x] `docs/PHASES.md` 记录本能力

## 收尾
- [x] 已停下等待用户实机审查；已获明确同意并提交 git

# Checklist

## 功能实现
- [x] 切点后落地窗内不再有任何障碍（由构造保证，无 best-effort 兜底）
- [x] 切点前 `run.speed × dimension.switchApproachLead` 范围内无障碍（不足时自动补无障碍进场段，最多推迟一次）
- [x] `SwitchAdjustment` 只有 `normal` / `deferred`；HUD 只显示普通 / 已自动避让两态
- [x] `dimension.maxSafetyScanDistance`、安全扫描状态、best-effort 相关代码与文案已移除，`src` / `tests` / `scripts` 全库无残留引用
- [x] 稳定 2D 构图：角色约 31%（实测 30.95%），16:9 前方可视 15.2m（`orthoSize` 6.2 / `lookAhead` 4.2）
- [x] 3D→2D 登场 6% → 31%、2D→3D 切点 `--` → 50%，无跳变
- [x] 速度 11 m/s；巡航 `speedRatioAt(run.speed) === 1`；风线更密 / 更长 / 更亮；3D 追尾 FOV 58°
- [x] 路面虚线周期 3m、速度带周期 4m；2D 下有上部速度线且不遮挡角色 / 障碍（y ∈ [6, 8.6]）
- [x] 玩法规则未变：跳跃 / 滑铲 / 碰撞 / Stumble / 计分 / 过渡保护语义（坠落仍结算）/ 障碍间距常量

## 质量门
- [x] `pnpm exec tsc --noEmit` 通过
- [x] `pnpm lint` 通过
- [x] `pnpm test` 全部通过（16 文件 / 154 用例，含新增落地窗剔除 / 切点前净空 / 速度感用例）
- [x] `pnpm build` 成功
- [x] `smoke-browser` 的 `p5` / `p4` / `basic` / `p3` / `p3-pillar` 场景全绿，控制台 `exceptions: []`；`smoke-throttle --rate 6` 无异常
- [x] 2D 截图取证：换维前后净空区、前方可视距离、上部速度线（`.screenshots/p5-clear/`）

## 文档
- [x] `docs/TECH_DESIGN.md` 已同步构造保证、切点前净空、2D 构图常量、速度感参数
- [x] `docs/BALANCE.md` 已同步安全窗推导、`switchApproachLead`、速度 11 m/s 与密度取舍
- [x] `docs/PHASES.md` 已记录本轮变更与停审点
- [x] `docs/FILE_STRUCTURE.md` 已同步相关文件职责（含新增 `SideSpeedLines.ts`）

## 收尾
- [x] 已停下等待用户实机审查；未获明确同意不提交 git

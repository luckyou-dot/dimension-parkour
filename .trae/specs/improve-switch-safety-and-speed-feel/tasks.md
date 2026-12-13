# Tasks

- [x] Task 1: 配置项调整（`src/app/config.ts`）
  - [x] SubTask 1.1: `run.speed` 10 → 11；速度感参考区间改为 `[stumble.minSpeed, run.speed]`（保证巡航时 `speedRatioAt(run.speed) === 1`）
  - [x] SubTask 1.2: `dimension` 新增 `switchApproachLead`（默认 1.0s），移除 `maxSafetyScanDistance`
  - [x] SubTask 1.3: `camera.side.orthoSize` 5.3 → 6.2、`camera.side.lookAhead` 3.6 → 4.2、`camera.chase.fov` 52 → 58

- [x] Task 2: 切点后落地净空由构造保证（`switchSafety.ts` + `ChunkSpawner.ts`）
  - [x] SubTask 2.1: `switchSafety.ts` 新增纯函数 `cullObstaclesInWindow` / `hasObstacleInRange` / `computeSwitchApproachLength`（相交判定唯一、按厚度 ± 玩家半径、不区分车道）
  - [x] SubTask 2.2: `ChunkSpawner.resolveCandidate` 提交剔除后的暂存内容，不再做安全扫描与 bestEffort
  - [x] SubTask 2.3: `SwitchAdjustment` 收敛为 `'normal' | 'deferred'`，清理 `firstCandidate` 等扫描状态与相关注释
  - [x] SubTask 2.4: 删除已无生产引用的 `isSwitchLandingSafe` / `switchLandingClearance` 及其单测；保留 `computeSwitchSafetyWindowLength` / `switchProtectionDuration`

- [x] Task 3: 切点前净空（无障碍进场段）
  - [x] SubTask 3.1: 定案前检查候选边界前 `run.speed × switchApproachLead` 范围内是否存在障碍
  - [x] SubTask 3.2: 有则追加等长无障碍直线进场段（`switch-approach`），标记 `deferred`，切点推进到该段末端；`approachAdded` 保证最多推迟一次
  - [x] SubTask 3.3: 候选边界斜率不为 0 时仍先补衔接 chunk（现有规则不变）

- [x] Task 4: HUD 预警收敛为两态
  - [x] SubTask 4.1: `HudState` / `src/ui/texts.ts` / `src/ui/Hud.ts` / `src/ui/styles/hud.css` 删除「前方复杂」态的文案、颜色与 `is-complex` 样式
  - [x] SubTask 4.2: `App.ts` 适配 `SwitchAdjustment` 类型变更

- [x] Task 5: 2D 视野拉远
  - [x] SubTask 5.1: 稳定 2D 角色屏位约 31%（实测 30.95%）、16:9 前方可视 15.2m；登场 6% → 31%
  - [x] SubTask 5.2: 更新 `cameraRig.test.ts` 中涉及 orthoSize / 屏位 / 前视距离 / FOV 的断言（改为由 config 推导 + 规格边界）

- [x] Task 6: 速度感加强
  - [x] SubTask 6.1: `SpeedLines`：count 44 → 64、长度 1.8–4.2 → 2.4–6.0、maxOpacity 0.45 → 0.6
  - [x] SubTask 6.2: 新增 `src/render/SideSpeedLines.ts`（2D 侧视速度线，y ∈ [6, 8.6]，2D 淡入 / 3D 淡出，不参与判定），并由 `App.ts` 每帧接线
  - [x] SubTask 6.3: `ChunkView`：车道虚线周期 4 → 3m、速度带周期 6 → 4m
  - [x] SubTask 6.4: `RunManager.speedRatioAt` 随新参考区间；Stumble 期间风线减弱但仍可见

- [x] Task 7: 单元测试
  - [x] SubTask 7.1: 落地窗剔除：窗内各类障碍被剔除、窗外保留、跨窗边界按玩家半径余量被剔除
  - [x] SubTask 7.2: 切点前净空：有障碍 → 追加进场段且切点落在其末端；已净空 → 不追加；最多推迟一次
  - [x] SubTask 7.3: 20 种子 × 3000m：每个已定案切点的落地窗与切点前净空内无障碍、`adjustment` 只为 `normal` / `deferred`
  - [x] SubTask 7.4: 固定种子可复现（同 seed 两次 `reset` 的 chunk 序列与切点一致）
  - [x] SubTask 7.5: 巡航 `speedRatioAt(run.speed) === 1`、`speedAtDistance` 恒为 11、Stumble 减速 / 恢复仍正常
  - [x] SubTask 7.6: 2D 稳定屏位 31% ± 3%、16:9 前方可视 ≥ 15m；3D→2D 登场 6% → 31%、2D→3D 切点 `--` → 50%
  - [x] SubTask 7.7: 回归：跳跃 / 滑铲 / 碰撞 / 失败判定用例不受影响（全量 16 文件 / 154 用例全绿）

- [x] Task 8: 质量门与冒烟
  - [x] SubTask 8.1: `pnpm exec tsc --noEmit`、`pnpm lint`、`pnpm test`、`pnpm build` 全绿
  - [x] SubTask 8.2: `smoke-browser` 的 `p5` / `p4` / `basic` / `p3` / `p3-pillar` 全绿且 `exceptions: []`；`smoke-throttle --rate 6` 无异常
  - [x] SubTask 8.3: 2D 截图确认：换维前后净空区、前方可视距离、上部速度线不遮挡角色 / 障碍（`.screenshots/p5-clear/`）

- [x] Task 9: 文档同步
  - [x] SubTask 9.1: `docs/TECH_DESIGN.md`：落地净空构造保证、切点前净空、2D 构图常量、速度感参数
  - [x] SubTask 9.2: `docs/BALANCE.md`：安全窗推导、`switchApproachLead`、速度 11 m/s 与速度感区间、障碍密度下降的取舍
  - [x] SubTask 9.3: `docs/PHASES.md`：记录本轮变更与停审点
  - [x] SubTask 9.4: `docs/FILE_STRUCTURE.md`：相关文件职责注释（含新增 `SideSpeedLines.ts`）

# Task Dependencies
- Task 2、Task 3 依赖 Task 1（配置）
- Task 4 依赖 Task 2（`SwitchAdjustment` 类型）
- Task 5、Task 6 依赖 Task 1，可与 Task 2 / 3 / 4 并行
- Task 7 依赖 Task 1–6
- Task 8 依赖 Task 1–7
- Task 9 依赖 Task 8

# Tasks

- [x] Task 1: 换维两段式状态机
  - [x] SubTask 1.1: `config.dimension` 新增 `rotateDurationTo2d / To3d = 0.55`、`entranceDurationTo2d / To3d = 0.90`；`config.camera` 新增 `entranceBehind3d = 2.5`、`entranceSlowFactor = 0.3`、`entranceScreenX2d = 0.06`
  - [x] SubTask 1.2: `DimensionManager` 提供 `phase`（stable / rotate / entrance）、`rotateProgress`、`entranceProgress`、`entranceTime`（线性）、`cutReached`（只触发一次）
  - [x] SubTask 1.3: 转镜结束把投影精确推到 0 / 1；保护覆盖 `rotate + entrance + 0.15s`；变道锁与 2D 锁中道规则保持不变
  - [x] SubTask 1.4: 重写 `dimensionManager.test.ts`：阶段时长、切点只触发一次、保护窗口、2D / 3D 目标标志

- [x] Task 2: CameraRig 转镜与两种登场
  - [x] SubTask 2.1: 转镜阶段用绕角色的圆弧完成姿态过渡；投影在转镜结束到达端点，登场阶段不再混合
  - [x] SubTask 2.2: 3D→2D 登场：`edgeLookAhead = orthoSize × aspect × (1 − 2 × 0.06)` 作为切点构图，缓拍锚点推进到 3.6m，角色 6% → 32%
  - [x] SubTask 2.3: 2D→3D 登场方案 A：切点相机在角色身后 `entranceBehind3d = 2.5m`（纵向出画），镜头按缓拍锚点退到 `角色 z − 10m`，角色从下缘进入并居中
  - [x] SubTask 2.4: 删除 `entranceBump` 与 `blendStages.entranceLookAhead`
  - [x] SubTask 2.5: 重写 `cameraRig.test.ts`：3D→2D 起点 / 终点 / 单调性 / 无上下跳；2D→3D 切点纵向出画（`屏位 --`）、登场终点 50% ± 3%、相机位置连续

- [x] Task 3: App / 视图 / 面板接线
  - [x] SubTask 3.1: `App` 把 `phase / rotateProgress / entranceTime / cutReached` 接到相机更新与缓拍锚点，替换原有 `blend2d` 读取
  - [x] SubTask 3.2: 切点原子切换切片裁剪（4.5m → 2m）、3D 网格 / 2D 代理可见性、HUD 维度徽章
  - [x] SubTask 3.3: 切点闪光改为以切点为中心的三角包络（前 0.10s / 后 0.15s）
  - [x] SubTask 3.4: `DebugPanel` 新增 `转镜`、`登场`、`屏位`；`屏位` 由相机把角色世界坐标投影到屏幕得到
  - [x] SubTask 3.5: 保持速度、Stumble、碰撞判定来源、2D 代理几何现状不变

- [x] Task 4: smoke 脚本升级
  - [x] SubTask 4.1: `p4` 场景解析 `转镜` / `登场` / `屏位`，替换旧的 `混合 0.2–0.8` 中间帧抓取
  - [x] SubTask 4.2: 校验 3D→2D 登场起点 ≤ 10%、终点 29–33%；2D→3D 切点屏位为 `--`、终点 47–53%
  - [x] SubTask 4.3: 保持 `basic` / `p3` / `p3-pillar` 场景通过

- [x] Task 5: 文档同步
  - [x] SubTask 5.1: `docs/PHASES.md` 更新 P4 进度、换维两段式时序与登场规则、未决项（速度 / 安全窗 / 2D 代理后续）
  - [x] SubTask 5.2: `docs/BALANCE.md` 更新换维章节与决策记录，删除「前视 15m 登场」描述
  - [x] SubTask 5.3: `docs/TECH_DESIGN.md` 更新过渡时序、切点原子切换、F1 新增字段
  - [x] SubTask 5.4: `docs/FILE_STRUCTURE.md` 与本源规格同步 2D→3D 身后 2.5m / 缓拍登场描述

- [x] Task 7: 缓拍登场（中段 30%，缓入缓出）与 2D→3D 身后 2.5m（2026-12-10）
  - [x] SubTask 7.1: `DimensionManager` 新增线性 `entranceTime`（0→1），`entranceProgress`（SmoothStep）保留给面板 / 测试
  - [x] SubTask 7.2: `PlayerController` 支持 `forwardSpeedOverride`，登场角色按 `relative / entranceDuration + 0.3 × run.speed` 跑
  - [x] SubTask 7.3: `App` 用 `cameraZ = z − relative × entranceTime` 驱动缓拍锚点；镜头 / 跑道速度 30%，结束帧接回正常速度
  - [x] SubTask 7.4: `CameraRig` 2D→3D 切点改到角色身后 `entranceBehind3d = 2.5m`，`screenXOf` 纵向出画返回 null，entrance 构图固定
  - [x] SubTask 7.5: 更新 `cameraRig.test.ts` / `dimensionManager.test.ts`，覆盖缓拍锚点、6%→32%、切点 `--`、终点 50%
  - [x] SubTask 7.6: smoke / 文档 / spec 同步（30%、身后 2.5m、纵向出画）
  - [x] SubTask 7.7: 缓入缓出速度曲线（`entranceSlowRampIn = 0.22s` / `entranceSlowRampOut = 0.28s`）替代恒定 30%，新增 `easing.test.ts` 验证两端为 1、平台 0.3、边界连续

- [x] Task 6: 质量门与阶段停审
  - [x] SubTask 6.1: `pnpm test`
  - [x] SubTask 6.2: `pnpm exec tsc --noEmit`
  - [x] SubTask 6.3: `pnpm build`
  - [x] SubTask 6.4: `node scripts/smoke-browser.ts --scenario p4 --wait 500 --out .screenshots/p4`，并补跑 `basic` / `p3` / `p3-pillar`
  - [x] SubTask 6.5: 已停下等待用户实机审查换维与登场；已获明确同意并提交 git

- [x] Task 8: 时长调整 + 2D→3D 取消转镜（2026-12-12）
  - [x] SubTask 8.1: `config.dimension` 将 `entranceDurationTo2d` 改为 1.1s、`entranceDurationTo3d` 改为 1.2s、`rotateDurationTo3d` 改为 0（2D→3D 不再转镜）
  - [x] SubTask 8.2: `DimensionManager.rotateProgress` 在 `rotateDuration = 0` 时返回 1（避免除零 / NaN）；2D→3D 切换瞬间直接进入 entrance，投影 / 机位瞬时切换由切点闪光遮盖
  - [x] SubTask 8.3: 更新 `dimensionManager.test.ts`：3D→2D 保护 1.8s、2D→3D 无转镜直接 entrance 1.2s、保护 1.35s、切点只触发一次
  - [x] SubTask 8.4: 同步 docs（TECH_DESIGN / PHASES / BALANCE / README / FILE_STRUCTURE）与 spec 的时长与「2D→3D 取消转镜」描述
  - [x] SubTask 8.5: `pnpm exec tsc --noEmit`、`pnpm test -- --run`、`pnpm build`、`smoke-browser --scenario p4` 全绿后停审（tsc / 93 单测 / build / smoke 17 项全绿，屏位 8%/31%/--/50%）
  - [x] SubTask 8.6: 2026-12-12 再微调 3D→2D 登场 1.0s、2D→3D 登场 1.1s（保护 1.70s / 1.25s）

- [x] Task 9: 修复 2D 轻障碍可读性代理（护栏杆 / 细铁架）
  - [x] SubTask 9.1: `DebugTrackView` 中护栏杆 2D 代理改为「低栏（横杆 + 两根立柱）」，自地面 y=0 到栏顶 y≈0.71，最小可视厚度 ≥ 0.5m，加高对比描边
  - [x] SubTask 9.2: 细铁架 2D 代理改为「细高框架」，全高 1.7m，最小可视厚度 ≥ 0.5m，加高对比描边
  - [x] SubTask 9.3: 保持 `low_bar` / `pillar` 代理与碰撞 / 投影不变（仅改侧车道轻障碍代理几何；`real3dOnly` / `setView2d` 可见性逻辑不变）
  - [x] SubTask 9.4: 本地 smoke / 截图确认稳定 2D 下护栏杆呈可读低栏、铁架呈可读细高框，不再是小点 / 细线

- [x] Task 10: 全程恒定 11 m/s
  - [x] SubTask 10.1: `config.run` 用常量 11 m/s 替代 `speedKeyframes` 曲线
  - [x] SubTask 10.2: `RunManager.speedAtDistance` 返回常量 11；`speedRatioAt` 改用固定速度感参考区间（保持风线强度，恒定下不消失）
  - [x] SubTask 10.3: 更新 `speedCurve.test.ts`（及引用速度曲线的 `stumble.test.ts` / `dimensionManager.test.ts` 相关断言）为恒定速度
  - [x] SubTask 10.4: 验证起始与 3000m 速度均为 11，Stumble 减速 / 恢复仍正常

- [x] Task 11: 切换点扫描安全点
  - [x] SubTask 11.1: `config.dimension` 新增 `switchSafetyClearance`（障碍净空）与 `maxSafetyScanDistance`（最大扫描距离）
  - [x] SubTask 11.2: `DimensionDirector` 支持注入 `isSafeSwitchPoint`（缺省恒真）；排期吸附边界后向前按 20m 边界扫描到安全点，超上限强制使用候选点（固定种子确定性）
  - [x] SubTask 11.3: `App` 用当前障碍源（P4 = `DEBUG_OBSTACLES`）构造安全谓词并注入 `DimensionDirector`（不破坏字段初始化顺序）
  - [x] SubTask 11.4: 更新 / 新增 `dimensionDirector.test.ts`：不安全点前移、边界吸附、最大扫描上限、无谓词时行为不变

- [x] Task 12: 代码整理（清理 P4 遗留，行为不变）
  - [x] SubTask 12.1: 删除 `CameraRig.blend2d`（改用 `projectionBlend`），更新 `cameraRig.test.ts`
  - [x] SubTask 12.2: 删除 `DimensionManager.fromMode / blend2d / laneConverged / laneLocked`，更新 `dimensionManager.test.ts` 改用 `phase / rotateProgress / convergeProgress` 等现有 API
  - [x] SubTask 12.3: `DimensionPhase` 类型统一为单一来源，更新 `App.ts` / `CameraRig.ts` / `DimensionManager.ts` 引用
  - [x] SubTask 12.4: HUD 维度徽章改回切点原子切换，移除 `CONFIG.camera.blendStages.hudFadeStartBlend / hudFadeEndBlend` 与 `Hud` 内失效的 smoothStep 交叉淡入，保持视觉一致
  - [x] SubTask 12.5: 清理与现状不符的过时注释（config / Hud 等处）

- [x] Task 13: 质量门与阶段停审
  - [x] SubTask 13.1: `pnpm exec tsc --noEmit`
  - [x] SubTask 13.2: `pnpm test -- --run`
  - [x] SubTask 13.3: `pnpm build`
  - [x] SubTask 13.4: `node scripts/smoke-browser.ts`（`basic` / `p3` / `p3-pillar` / `p4`）全绿，控制台无异常
  - [x] SubTask 13.5: 已停下等待用户实机审查本轮收尾；已获明确同意并提交 git

# Task Dependencies

- Task 2 依赖 Task 1（阶段状态）
- Task 3 依赖 Task 1、2
- Task 4 依赖 Task 3
- Task 5 依赖 Task 1–4
- Task 6 依赖 Task 1–5
- Task 7 依赖 Task 1–3，与 Task 6 一起停审
- Task 8 依赖 Task 1–3，与 Task 6 一起停审
- Task 9 独立于 Task 10/11（仅改 `DebugTrackView`），可与 Task 10/11/12 并行
- Task 10 独立（`config` / `RunManager` 与相关单测），可与 Task 9/11/12 并行
- Task 11 独立（`DimensionDirector` / `App` 注入），需在 Task 9 的 `DebugTrackView` 之前或同时不改动同一段代码
- Task 12 涉及 `config` / `DimensionManager` / `CameraRig` / `Hud`，若与 Task 10 / 11 同改 `config` 需注意合并顺序，建议最后做以统一收口
- Task 13 依赖 Task 9–12 全部完成

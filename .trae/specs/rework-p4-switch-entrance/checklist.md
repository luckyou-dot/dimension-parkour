# Checklist

- [x] 触发换维后 F1 面板依次显示 `转镜 → 登场 → 无`，切点只出现一次
- [x] `混合` 在转镜结束时直接变为 0 或 1，登场阶段不再长时间处于中间值
- [x] 3D→2D 切点角色完整可见，屏幕横向为 6% ± 1%
- [x] 3D→2D 登场 1.00s 内角色单调滑到 32% ± 3%，脚底高度 / 角色屏高无跳变
- [x] 3D→2D 在 4:3 与 16:9 下起点都贴着左边缘，不飞出画面
- [x] 2D→3D 切点角色纵向出画、`屏位 --`，相机位于角色身后约 2.5m
- [x] 2D→3D 登场 1.10s 内角色从画面下缘出现并落到横向 50% ± 3%
- [x] 2D→3D 没有反向播放 2D 登场，没有瞬移 / 二次弹跳
- [x] 登场期间镜头 / 跑道 / 背景按缓入缓出曲线放缓（中段 30%，两端平滑回速），不是定格，角色按脚本速度跑
- [x] 切点处无急刹、登场结束帧无猛加速，镜头速度连续
- [x] 登场结束帧角色、跑道、镜头恢复同速，无位置或速度跳变
- [x] 切点帧相机位置与朝向连续，无位置跳变
- [x] 切点同一帧完成切片裁剪（4.5m → 2m）、3D 网格 / 2D 代理可见性、维度徽章切换
- [x] 转镜阶段仍是 3D 网格、裁剪 4.5m；登场阶段是 2D 代理、裁剪 2m
- [x] 切点闪光只在切点前后短暂出现，不遮挡整个登场阶段
- [x] 换维期间变道立即锁定，保护覆盖「转镜 + 登场 + 0.15s」
- [x] 2D 锁中道、x 收束、速度曲线、Stumble、碰撞判定来源均保持原行为
- [x] `pnpm test` 全部通过
- [x] `pnpm exec tsc --noEmit` 无错误
- [x] `pnpm build` 成功
- [x] `smoke-browser --scenario p4` 通过，控制台 `exceptions: []`
- [x] `smoke-browser` 的 `basic`、`p3`、`p3-pillar` 场景无回归
- [x] `docs/PHASES.md`、`docs/BALANCE.md`、`docs/TECH_DESIGN.md`、`docs/FILE_STRUCTURE.md` 已同步两段式时序、缓拍登场（中段 30% / 缓入缓出 / 身后 2.5m）与面板字段
- [x] 3D→2D 登场时长 1.00s、2D→3D 登场时长 1.10s
- [x] 2D→3D 无转镜：切换瞬间直接进入 3D 登场构图（角色纵向出画），无绕角色旋转过程，切点闪光遮盖瞬时投影 / 机位切换
- [x] `rotateDurationTo3d = 0` 时 `rotateProgress` 恒为 1，不出现除零 / NaN
- [x] 保护窗口 3D→2D 1.70s、2D→3D 1.25s，均覆盖登场 + 0.15s 余量
- [ ] 已停下等待用户实机审查换维与登场，未在未获同意时提交 git

## P4 收尾补充（2026-12-12）

- [x] 2D 侧视下护栏杆显示为可读低栏（横杆 + 两根立柱，覆盖地面到 y≈0.71），不再是约 0.14m 的小点
- [x] 2D 侧视下细铁架显示为可读细高框架（全高 1.7m），不再是细线
- [x] 轻障碍 2D 代理最小可视厚度 ≥ 0.5m 且带高对比描边；`low_bar` / `pillar` 代理保持现状
- [x] 2D 轻障碍显示与碰撞投影一致（仍 A/B/C 归中道、可跳 / 可过），碰撞与玩法未改变
- [x] 运行速度全程恒定 11 m/s（起始约 0m 与 3000m 处均为 11）
- [x] 恒定速度下速度风线正常显示、强度稳定不消失；Stumble 减速 / 恢复仍正常
- [x] 切换点始终落在安全点：候选边界周围 `switchSafetyClearance` 内无障碍；否则沿 20m 边界向前扫描，超 `maxSafetyScanDistance` 强制切换
- [x] 未注入安全谓词时 `DimensionDirector` 排期行为与旧版完全一致（固定种子可复现）
- [x] `CameraRig.blend2d` 与 `DimensionManager.fromMode / blend2d / laneConverged / laneLocked` 已删除，代码库无残留引用
- [x] `DimensionPhase` 类型为单一来源，`App` / `CameraRig` / `DimensionManager` 引用一致
- [x] HUD 维度徽章仍按切点原子切换、视觉与之前一致；`hudFadeStartBlend / hudFadeEndBlend` 配置已移除
- [x] 过时 / 误导性注释已清理，无与现状矛盾描述
- [x] `pnpm exec tsc --noEmit`、`pnpm test -- --run`、`pnpm build` 全绿
- [x] `smoke-browser` 的 `basic` / `p3` / `p3-pillar` / `p4` 场景全绿，控制台 `exceptions: []`
- [ ] 已停下等待用户实机审查本轮收尾，未在未获同意时提交 git

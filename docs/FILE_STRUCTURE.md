# 项目文件规范（FILE_STRUCTURE）

> 《折界跑酷 / Dimension Dash》的目录结构、模块职责与编码约定。
> 需求文档要求「完整源码按《项目文件规范.md》组织」，本文件即该规范（P1 落盘，后续阶段如需调整须同步更新本文件）。
> 仓库根目录即当前工作目录（`d:\VibeCoding\折界跑酷`），`package.json` 的 `name` 为 `dimension-parkour`。
> 目录树中 `# Pn` 表示该文件/目录在第 n 阶段引入（阶段定义见 `docs/PHASES.md`）。

---

## 1. 目录树

```text
dimension-parkour/
├─ index.html                          # P1 入口 HTML：#app（画布容器）+ #ui-root（DOM 覆盖层）
├─ package.json                        # P1 name=dimension-parkour；scripts 是唯一命令入口
├─ pnpm-lock.yaml                      # P1 锁定依赖
├─ tsconfig.json                       # P1 应用代码的严格模式配置
├─ tsconfig.node.json                  # P1 vite / vitest / eslint 配置与 scripts/ 的类型环境
├─ vite.config.ts                      # P1 base='./'，构建目标与分包
├─ vitest.config.ts                    # P1 node 环境，include tests/**
├─ eslint.config.js                    # P1 flat config（typescript-eslint + 关闭 Prettier 冲突规则）
├─ .prettierrc.json                    # P1
├─ .prettierignore                     # P1
├─ .editorconfig                       # P1
├─ .gitignore                          # P1
├─ README.md                           # P1 骨架 → P8 完整（简介/操作/命令/目录/完成度/假设/第三方素材与许可）
│
├─ docs/                               # 文档（不参与构建）
│  ├─ PHASES.md                        # P1 阶段拆分与验收门禁
│  ├─ FILE_STRUCTURE.md                # P1 本文件
│  ├─ GDD.md                           # P8 游戏设计文档
│  ├─ TECH_DESIGN.md                   # P4 起增量维护：架构、状态机、碰撞层、chunk 系统、计分、关键取舍
│  ├─ CHUNK_FORMAT.md                  # P5 初稿 / P6 定稿：chunk JSON 字段说明与完整示例
│  ├─ BALANCE.md                       # P2 起增量维护：速度、受击、密度、飞行物、计分调参记录
│  ├─ ASSET_PIPELINE.md                # P7 起：Blender / 外部素材从源文件到入包流程 + 来源许可登记表
│  └─ ACCEPTANCE.md                    # P8 需求第 13 节验收清单逐项自测结果
│
├─ public/                             # 静态资源（原样拷贝进 dist/）
│  ├─ favicon.svg                      # P1
│  └─ assets/models/                   # P7 *.glb 角色外观（运行时唯一外部资产目录；无资产时留空）
│
├─ art-source/                         # 美术源文件（不入包）
│  └─ blender/                         # P7 *.blend 源文件 + 建模/绑定/导出脚本
│
├─ scripts/                            # 离线工具，node 直跑 .ts（见 §5 约束）
│  ├─ smoke-browser.ts                 # P1 浏览器冒烟：无头 Chrome/Edge + CDP，页面状态 / F1 面板 / 控制台 / 截图；P3 加 --scenario p3（跳跃 / 一次性滑铲 / 低梁致命 / 撞上障碍结算 / R 重开）与 --scenario p3-pillar（立柱撞上即失败 / 失败慢镜头 / 被甩出画面）；P4 加 --scenario p4（240m 起跑触发的下一次 3D→2D→3D 自动切换 / 预警 / 过渡 / 锁中道）；P5 加 --scenario p5（自动加 dev-only ?god=1：chunk 标识随前进变化 / 碰撞体 / 弯道 yaw / 3D→2D 切换），p3 / p3-pillar / p4 / p4-2d 自动加 ?track=debug
│  ├─ smoke-throttle.ts                # P1 CPU 降速验收：验证单帧逻辑步被 delta 上限钳制（≤6）
│  ├─ validate-chunks.ts               # P5 第二段（尚未创建）批量校验 src/gameplay/chunks/data/**/*.json；第一段的清单校验在 ChunkSpawner 构造时做一次
│  ├─ check-assets.ts                  # P7 校验 glb：1 unit = 1m、原点在脚底、面朝 +Z、无 root motion
│  └─ sim-run.ts                       # P8 headless 整局模拟（与 tests/sim 等价，便于命令行跑 3000m）
│
├─ src/
│  ├─ main.ts                          # P1 入口：WebGL2 能力检测 → App，或降级提示页
│  │
│  ├─ app/                             # 应用层：组装、主循环、状态机、输入、存档、设置、调试
│  │  ├─ App.ts                        # P1 组装 renderer / scene / loop / UI；P2 接玩法 / 相机 / HUD；P4 接维度管理器 / 切片裁剪 / 切换预警；P5 接 ChunkSpawner / ChunkView / 中心线（?track=debug 走调试轨道，dev-only ?god=1）；P7 接状态机
│  │  ├─ config.ts                     # P1 全部运行参数的唯一来源（速度、跳跃、受击、密度、飞行物、计分、主题、相机）
│  │  ├─ GameLoop.ts                   # P1 rAF + 1/60s 固定步长累加器 + 渲染插值 + delta 上限 0.1s
│  │  ├─ StateMachine.ts               # P7 Boot → Menu → Appearance → Playing → Paused → Results
│  │  ├─ Input.ts                      # P2 键盘 → 动作事件（W/S/A/D/Esc/R；无前进/停止/倒退/手动切换）
│  │  ├─ SaveStore.ts                  # P7 localStorage `dimension-parkour.save.v1` + 版本迁移/重置
│  │  ├─ Settings.ts                   # P7 主音量 / 屏幕震动 / 减少动态效果
│  │  ├─ EventBus.ts                   # P1 类型化事件总线（跨层通信）
│  │  ├─ DebugPanel.ts                 # P1 F1 调试面板（P2 加玩法；P4 加 FOV / 正交 / 投影 / yaw·pitch / 维度 / 混合 / 切换点 / 预警 / 保护 / x；P5 加 chunk <id> / 碰撞体 N；发布构建剔除）
│  │  ├─ Autopilot.ts                  # P8 dev-only 自动驾驶（?autopilot=1，发布构建剔除）
│  │  └─ debugTrack.ts                 # P3 临时调试轨道（低梁致命 / 立柱致命 / 细铁架 / 护栏杆减速 / 断崖）；P5 起仅 dev 的 ?track=debug 启用（**P6 完成后删除**）
│  │
│  ├─ core/                            # 纯工具：零 three、零 DOM、零业务依赖
│  │  ├─ math.ts                       # P1 clamp / lerp / remap / 区间工具
│  │  ├─ easing.ts                     # P1 easeInOut 等缓动
│  │  ├─ rng.ts                        # P1 可复现随机（mulberry32），用于 chunk 与飞行物
│  │  ├─ pool.ts                       # P5 第二段 通用对象池（尚未创建；第一段每个 chunk 新建运行时）
│  │  └─ collision/
│  │     ├─ layers.ts                  # P3 world / hazard / trigger / pickup / phase2d / phase3d 与碰撞矩阵（集中定义）
│  │     └─ shapes.ts                  # P3 AABB / 胶囊 / 球 / 扫掠检测
│  │
│  ├─ gameplay/                        # 玩法逻辑：**可在 Node 无渲染运行**（单测与 headless 模拟的前提）
│  │  ├─ RunManager.ts                 # P2 自动前进；P4 起恒定 10 m/s；P3 维护速度钟（Stumble 掉速与恢复、失败后冻结）
│  │  ├─ PlayerController.ts           # P3 运动学胶囊：重力、地面检测、扫掠碰撞、低梁/立柱致命、失败慢镜头、跳/二段跳/一次性滑铲；P4 过渡保护（跳过障碍判定）
│  │  ├─ PlayerState.ts                # P3 Run / Jump / DoubleJump / Fall / Slide / LaneChange / Stumble / Dead
│  │  ├─ LaneSystem.ts                 # P2 车道中心（屏幕左→右）+2.5 / 0 / -2.5；P4 snapToCenter（2D 锁中道）；P5 改为相对中心线的车道偏移
│  │  ├─ switchSafety.ts               # P4 换维落地安全窗（2D ≈29m / 3D ≈18.5m）；P5 改为接收 chunk 障碍列表
│  │  ├─ DimensionManager.ts           # P4 两段式换维：转镜 0.85s/无 + 登场 1.30s/1.10s、`max(0.5s, 转镜+登场+0.15s)` 保护（3D→2D 2.30s / 2D→3D 1.25s，不判定障碍）、切点原子事件、输入约束、x 收束
│  │  ├─ DifficultyDirector.ts         # P6 按距离返回速度阶段与障碍密度上限
│  │  ├─ ScoreManager.ts               # P6 纯计分类（距离 / 金币 / 星星 / 倍率），必须可单测
│  │  ├─ HazardSystem.ts               # P6 碰撞分发：hazard → Stumble；坠落 → 失败
│  │  ├─ chunks/
│  │  │  ├─ ChunkTypes.ts              # P5 chunk JSON 的类型定义（含 curve 中心线字段）
│  │  │  ├─ ChunkValidator.ts          # P5 字段校验 + 可解性 + 中心线连续性/斜率 + 出入口净空校验
│  │  │  ├─ ChunkSpawner.ts            # P5 前方约 190m（5–9 个 chunk）、回收后方 40m；选池 + C1 衔接 + 换维排期与安全扫描（原 DimensionDirector 已并入）
│  │  │  ├─ ChunkRuntime.ts            # P5 chunk 实例生命周期与障碍/拾取物更新
│  │  │  ├─ ChunkWorld.ts              # P5 激活 chunk 的碰撞世界（实体 / 危险 / 致命盒、地面缺口、2D 投影）
│  │  │  ├─ SafeChunks.ts              # P5 内置安全 / 衔接 chunk（起点、喘息段、切点衔接、校验失败兜底）
│  │  │  ├─ centerline.ts              # P5 中心线（三次 Hermite）偏移 / 斜率与直线判定
│  │  │  ├─ obstacleGeometry.ts        # P5 障碍碰撞盒 / 致命盒 / 深度与 2D 投影
│  │  │  ├─ data/
│  │  │  │  ├─ index.ts                # P5 静态清单：JSON 打包进产物，禁止运行时 fetch
│  │  │  │  ├─ 2d/*.json               # P5 2D 专用 chunk（跳/滑/时机类障碍；当前 5 个占位）
│  │  │  │  └─ 3d/*.json               # P5 3D 专用 chunk（车道类障碍 + 缓弯；当前 9 个占位）
│  │  │  └─ obstacles/                 # P6 每类障碍一个文件：行为 + 判定体 + 视觉描述
│  │  │     ├─ ObstacleRegistry.ts     # P6 type → 实现映射
│  │  │     ├─ Gap.ts                  # P6 断崖（坠落失败）
│  │  │     ├─ LowBar.ts               # P6 低梁
│  │  │     ├─ Pillar.ts               # P6 立柱（矮 1.2m / 高 4.5m）
│  │  │     ├─ Spike.ts                # P6 地刺
│  │  │     ├─ LaserGate.ts            # P6 激光门（常亮 / 周期）
│  │  │     ├─ Saw.ts                  # P6 摆锤锯
│  │  │     ├─ Crumble.ts              # P6 崩塌平台（0.6s 坠落 / 3s 恢复）
│  │  │     ├─ PhaseWall.ts            # P6 相位墙（2D 实体 / 3D 实体，下带 / 上带）
│  │  │     ├─ JumpPad.ts              # P6 弹跳板（固定 4m）
│  │  │     └─ MovingBlock.ts          # P6 移动障碍
│  │  ├─ projectiles/
│  │  │  ├─ ProjectileSpawner.ts       # P6 对象池、35–45m 生成、弹速自适应、≥1.2s 预警
│  │  │  ├─ Missile.ts                 # P6 missile_low / missile_high
│  │  │  ├─ Meteor.ts                  # P6 陨石（落点预警圈 + 冲击波）
│  │  │  └─ Warning.ts                 # P6 预警轨迹 / 落点圈的数据与计时
│  │  ├─ pickups/
│  │  │  └─ PickupManager.ts           # P6 金币 / 星星：生成、收集、计分回调
│  │  └─ appearances.json              # P7 三个外观的视觉配置（数据驱动）
│  │
│  ├─ render/                          # 表现层：three / WebGL / 副作用，只读 gameplay 状态
│  │  ├─ Renderer.ts                   # P1 WebGLRenderer、像素比 ≤2、无实时阴影、resize
│  │  ├─ CameraRig.ts                  # P4 方案 A：3D 追尾 ↔ 2D 正交侧视，转镜（绕角色圆弧 + yaw / pitch / projectionMatrix 插值）→ 缓拍登场（3D→2D 左边缘 6%→32%；2D→3D 从角色身后 2.5m 退到追尾位、下缘→居中）；持有切片裁剪平面；P5 机位与裁剪中心跟随中心线
│  │  ├─ SceneBuilder.ts               # P1 场景装配、灯光、雾
│  │  ├─ ThemeManager.ts               # P5 第二段（待做）三主题 800m 循环 + 0.5s 色彩过渡 + 路侧场景 / 远景层
│  │  ├─ themes/
│  │  │  ├─ NeonOrigami.ts             # P5 第二段（待做）霓虹折纸（0–800m）
│  │  │  ├─ PaperDaylight.ts           # P5 第二段（待做）纸雕白昼（800–1600m）
│  │  │  └─ InkWash.ts                 # P5 第二段（待做）水墨宣纸（1600–2400m）
│  │  ├─ materials/                    # P5 第二段（待做）程序化材质与贴图（DataTexture / CanvasTexture）
│  │  ├─ ChunkView.ts                  # P5 第一段 chunk → 网格（占位外观：路面 ribbon 2m 采样、地板侧壁、边轨、车道虚线、速度带、边柱；按中心线生成弯道）；P5 第二段接主题材质与路侧装饰
│  │  ├─ ObstacleVisual.ts             # P5 第一段占位障碍网格（低梁 / 立柱 / 细铁架 / 护栏杆 / 断崖）；P6 由 ObstacleView 接管
│  │  ├─ ObstacleView.ts               # P6 障碍网格与危险提示（红色 + 形状 / 闪烁）
│  │  ├─ ProjectileView.ts             # P6 导弹 / 陨石 / 预警轨迹与落点圈
│  │  ├─ PickupView.ts                 # P6 金币 / 星星（实例化）
│  │  ├─ PlayerView.ts                 # P2 角色装配与位置同步；P3 脚底 y / 滑铲压缩 / 受击闪红；P7 GLB 替换；P8 squash & stretch / 残影
│  │  ├─ DebugTrackView.ts             # P3 临时调试轨道视图（低梁致命 / 立柱致命 / 铁架与护栏减速 / 断崖）；P5 起仅 dev 的 ?track=debug 启用（与 app/debugTrack.ts 一起在 P6 删除）
│  │  ├─ SpeedLines.ts                 # P2 近景风线（速度感最小版；P4 2D / 切片时隐藏；P8 完整化）
│  │  ├─ BlobShadow.ts                 # P1 代替实时阴影
│  │  └─ Effects.ts                    # P8 镜头震动、色差脉冲、动态模糊（受「减少动态效果」控制）
│  │
│  ├─ assets/
│  │  ├─ AssetLoader.ts                # P7 GLTFLoader + SkeletonUtils.clone + 失败兜底
│  │  └─ ProceduralCharacter.ts        # P7 程序化角色（占位与兜底）
│  │
│  ├─ audio/
│  │  ├─ AudioManager.ts               # P8 首次交互后初始化 AudioContext；主音量
│  │  └─ sfx.ts                        # P8 15 种合成音效
│  │
│  └─ ui/                              # 原生 DOM / CSS 覆盖层
│     ├─ styles/
│     │  ├─ base.css                   # P1 变量、字体栈、层级；P2 暂停样式
│     │  ├─ hud.css                    # P2 HUD
│     │  └─ screens.css                # P7 各界面
│     ├─ texts.ts                      # P1 全部中文文案（唯一文案来源）；P7 补全各界面文案
│     ├─ UIRoot.ts                     # P1 覆盖层根节点；P2 加 HUD 与暂停提示
│     ├─ Hud.ts                        # P2 HUD 实时字段；P4 底部维度徽章（3D/2D 交叉淡入）+ 1.5s 切换预警 + 换维闪光（降维/升维）
│     └─ screens/
│        ├─ Loading.ts                 # P1 加载页
│        ├─ Menu.ts                    # P7 主菜单
│        ├─ Appearance.ts              # P7 外观选择
│        ├─ HowTo.ts                   # P7 操作说明
│        ├─ Settings.ts                # P7 设置
│        ├─ Pause.ts                   # P2 最小暂停（Esc 冻结 + 提示）→ P7 完整暂停菜单
│        └─ Results.ts                 # P3 临时结算提示（失败原因 + 玩家距离 + R 重开）→ P7 完整结算
│
└─ tests/
   ├─ unit/                            # 与 src 镜像的单元测试
   │  ├─ gameLoop.test.ts              # P1 固定步长与 delta 钳制
   │  ├─ speedCurve.test.ts            # 恒定 10 m/s、速度感比例、越界钳制
   │  ├─ laneSystem.test.ts            # P2 变道方向、0.16s 插值、边界与反向重插值
   │  ├─ cameraRig.test.ts             # P4 全程透视、3D 环绕 / 2D 正侧视位姿、角色横向稳定、A13 前视距离、切片裁剪；P5 裁剪中心跟随中心线
   │  ├─ jump.test.ts                  # P3 跳跃 / 二段跳 / 土狼 / 缓冲
   │  ├─ stumble.test.ts               # P3 受击掉速、保持、恢复、连续受击
   │  ├─ death.test.ts                 # P3 坠落失败与结算时延
   │  ├─ playerController.test.ts      # P3 滑铲、变道、地面检测、低梁/立柱致命、轻障碍、失败慢镜头
   │  ├─ switchSafety.test.ts          # P4 落地安全窗；P5 接收 chunk 障碍列表
   │  ├─ dimensionManager.test.ts      # P4 输入约束、x 收束、速度不变
   │  ├─ chunkValidator.test.ts        # P5 字段、可解性、中心线与出入口净空校验
   │  ├─ centerline.test.ts            # P5 Hermite 偏移 / 斜率与直线判定
   │  ├─ chunkSpawner.test.ts          # P5 前瞻约 190m 与回收、C1 衔接、换维排期与安全扫描、空轨模式
   │  ├─ score.test.ts                 # P6 计分公式与倍率
   │  ├─ projectiles.test.ts           # P6 生成距离、弹速、≥1.2s 预警
   │  ├─ difficulty.test.ts            # P6 速度阶段与密度上限
   │  ├─ obstacles.test.ts             # P6 各障碍行为（crumble / laser / saw / phase_wall / jump_pad / moving_block）
   │  ├─ save.test.ts                  # P7 读写、损坏数据、版本迁移
   │  ├─ appearanceParity.test.ts      # P7 三个外观参数完全一致
   │  └─ stateMachine.test.ts          # P7 状态流转
   └─ sim/
      └─ run3000m.test.ts              # P8 headless 整局模拟 ≥3000m：无崩溃、无必死组合、无内存增长
```

---

## 2. 模块职责与依赖方向

```text
ui  ──▶ app ──▶ gameplay ──▶ core
                ▲
render ─────────┘   （只读 gameplay 状态 + 订阅 EventBus 事件）
assets / audio ──▶ app（被 app 装配，供 render / ui 使用）

例外：app/config.ts 是只读数值常量，任何层都可直接 import（见硬规则 5）；
除此之外 gameplay 不得 import app 的其他模块。
```

硬规则：

1. `core/**` 不 import 任何业务模块、three、DOM。
2. `gameplay/**` **不 import three、不 import DOM、不 import render / ui**。唯一允许的上行 import 是只读的 `app/config.ts`（视为底层数值常量，不得 import app 的其他模块）。坐标用标量与 `core/collision/shapes.ts` 的区间 / AABB 表达；这是单测与 headless 3000m 模拟能在 Node 里跑的前提。
3. `render/**` 只读 `gameplay` 状态，不改写玩法数据；跨层通知统一走 `app/EventBus.ts` 的类型化事件（如 `stumble`、`coin`、`star`、`dimensionWarn`、`dimensionSwitch`、`themeChange`、`death`）。
4. `ui/**` 只读状态 / 订阅事件，通过 `app` 层暴露的接口触发动作（开始、重开、暂停、设置变更）。
5. `app/config.ts` 是**唯一**数值来源：速度、跳跃、受击、密度、飞行物、计分、主题距离、相机参数。逻辑代码与 chunk 逻辑里不得写死数值；`config.ts` 本身不 import 任何业务模块，因此任何层都可只读引用它。表现层的纯视觉常量（如 `ChunkView` 的虚线周期、`SpeedLines` 的条数与透明度）可以写在对应 `render/**` 文件里，但不得参与玩法判定。
6. chunk 内容只能来自 `src/gameplay/chunks/data/**/*.json`；禁止在代码里对某个坐标做特判。
7. `GLB` 只负责视觉表现：角色碰撞体始终是代码里的胶囊，障碍判定始终按 chunk JSON，不从 Blender 导入碰撞网格。

---

## 3. 命名约定

| 对象                    | 约定                                                   | 示例                                 |
| ----------------------- | ------------------------------------------------------ | ------------------------------------ |
| 类 / 接口 / 类型 / 枚举 | PascalCase                                             | `PlayerController`、`ChunkValidator` |
| 函数 / 变量 / 属性      | camelCase                                              | `currentSpeed`、`resolveLane()`      |
| 模块级常量              | SCREAMING_SNAKE_CASE                                   | `MAX_FALL_SPEED`                     |
| 类文件                  | PascalCase.ts                                          | `RunManager.ts`                      |
| 纯函数 / 工具模块       | camelCase.ts                                           | `math.ts`、`easing.ts`               |
| 测试文件                | `*.test.ts`，与被测模块同名                            | `score.test.ts`                      |
| JSON 数据               | kebab-case.json                                        | `low-bar-slide.json`                 |
| CSS                     | kebab-case.css                                         | `hud.css`                            |
| 事件名                  | 小写点分或短横                                         | `dimension.warn`、`coin.collected`   |
| 代码标识符              | **英文**；界面文案全部中文，集中写在 `src/ui/texts.ts` | —                                    |

---

## 4. 数据驱动约定

| 数据       | 位置                                           | 说明                                                       |
| ---------- | ---------------------------------------------- | ---------------------------------------------------------- |
| 运行参数   | `src/app/config.ts`                            | 全部玩法数值，带单位注释                                   |
| chunk 布局 | `src/gameplay/chunks/data/{2d,3d}/*.json`   | 相对 chunk 起点的坐标；字段说明见 `docs/CHUNK_FORMAT.md`；安全 / 衔接 chunk 由 `SafeChunks.ts` 内置生成 |
| chunk 清单 | `src/gameplay/chunks/data/index.ts`            | 静态 import 打包，禁止运行时 fetch                         |
| 外观       | `src/gameplay/appearances.json`                | 三个外观的配色、部件、残影等视觉参数；**不含任何数值属性** |
| 碰撞矩阵   | `src/core/collision/layers.ts`                 | 6 个层与相互作用集中定义                                   |

---

## 5. 脚本与工具约束

- `scripts/*.ts` 由 Node 直接执行（Node 26 原生类型剥离），因此**禁止**使用 `enum`、装饰器、参数属性、`namespace`，并且 import 必须写完整扩展名（`./foo.ts`），JSON 需用 `import ... with { type: 'json' }`。
- `scripts/` 只允许依赖 Node 内置模块与仓库内文件，**不得**新增 npm 依赖。
- 浏览器验证脚本（`smoke-browser.ts` / `smoke-throttle.ts`）用无头 Chrome/Edge + DevTools 协议；浏览器路径可用环境变量 `CHROME_PATH` 指定，调试端口可用 `SMOKE_PORT` 指定。
- 调试入口（`DebugPanel`、`Autopilot`、`?forceNoWebGL2=1`、`?startDistance=`、`?track=debug`、`?god=1`）只在开发构建生效，发布构建中剔除。`?startDistance=240` 仅用于让维度切换在数秒内发生（P4 冒烟验证），不改变正常从 0 起跑。`?track=debug` 跑 P3 固定调试轨道（此时 `ChunkSpawner` 走空轨模式）；`?god=1` 不判定障碍，仅用于浏览器验证。

---

## 6. 禁止事项（与需求硬约束一致）

- 不新增运行时依赖（运行时只允许 `three`）；开发依赖只允许 `vite`、`typescript`、`vitest`、`eslint`、`prettier` 及其必要插件。
- 不引入物理引擎、React / Vue、任何 UI 框架。
- 不使用实时阴影（统一用 blob 阴影）。
- 运行时零网络请求：字体用系统字体栈，贴图程序化生成，模型走 `public/assets/models/*.glb` 本地打包。
- 不使用版权不明、未授权、NC / ND / SA 素材；CC0 / PD 可直接用，CC-BY 必须在 `README.md` 与 `docs/ASSET_PIPELINE.md` 登记作者、来源、协议与修改说明。
- 不写死坐标特判、不写死玩法数值、不做角色专属技能或隐藏数值差异。

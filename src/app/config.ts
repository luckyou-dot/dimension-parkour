/**
 * 全部运行参数的唯一来源。
 * 单位：米（m）、秒（s）、度（°），除非另行注明。
 * 玩法逻辑与 chunk 逻辑禁止写死数值，一律从这里读取。
 */
export const CONFIG = {
  /** 主循环 */
  loop: {
    /** 固定逻辑步长 */
    fixedDt: 1 / 60,
    /** 单帧 delta 上限：切后台回来或卡顿时防止逻辑爆炸 */
    maxFrameDelta: 0.1,
  },

  renderer: {
    maxPixelRatio: 2,
    antialias: true,
  },

  world: {
    groundY: 0,
    /**
     * 车道中心 x，按**屏幕从左到右**排列。
     * 相机朝 +Z 时屏幕右 = 世界 -X，故屏幕左道在 +2.5、屏幕右道在 -2.5。
     */
    laneCenters: [2.5, 0, -2.5],
    laneWidth: 2.5,
    trackWidth: 8,
    /** 有厚度的地板宽度 / 厚度：3D 追尾时填满镜头下方，2D 侧视看到侧壁 */
    floorWidth: 30,
    floorThickness: 2.5,
    /** 2D 模式保留的中央切片：x ∈ [-sliceHalfWidth, +sliceHalfWidth] */
    sliceHalfWidth: 2,
  },

  player: {
    radius: 0.35,
    standHeight: 1.8,
    slideHeight: 0.9,
  },

  run: {
    /** 全程恒定前进速度（m/s）：起跑与任意距离都同速，不再随距离提速 */
    speed: 11,
  },

  jump: {
    firstJumpSpeed: 11.5,
    doubleJumpSpeed: 9.8,
    /** 由「初速 11.5 m/s、最高约 2.2m」反推：g = v² / (2h) ≈ 30 */
    gravity: 30,
    coyoteTime: 0.12,
    jumpBuffer: 0.15,
    maxFallSpeed: 35,
  },

  slide: {
    /**
     * 一次滑铲的持续时间（s）。到时间自动站起；头顶有障碍时保持低姿态直到通过。
     * 按住 S 不会延长；松开再按才会触发下一次滑铲。
     */
    duration: 0.6,
  },

  lane: {
    /** 变道插值时长 */
    changeDuration: 0.16,
  },

  stumble: {
    /** 受击后速度降到目标速度的比例 */
    speedFactor: 0.35,
    /** 受击后速度下限 */
    minSpeed: 3,
    /** 低速保持时长 */
    holdDuration: 0.4,
    /** 线性恢复时长 */
    recoverDuration: 2.0,
  },

  death: {
    /** 低于地面多少米判定为坠落失败 */
    fallDepth: 1.5,
    /**
     * 相机额外前移量（cameraLead）的上限，也是失败慢镜头的终点。
     * 撞上横梁 / 立柱后镜头按 Stumble 的减速曲线继续前移，lead 到该值时相机越过角色 1m，
     * 角色与障碍都落在镜头下方；再停留 resultsDelay 才显示结算。
     */
    maxLead: 7.5,
    /** 失败后进入结算的延时（必须 < 1s） */
    resultsDelay: 0.9,
  },

  dimension: {
    /** 距上次切换的最小 / 最大距离（随机整数，m）：实际切点吸附到最近的真实 chunk 边界 */
    minInterval: 60,
    maxInterval: 90,
    /**
     * 落地反应余量（s）：换维保护结束后，玩家还需要一小段时间对正前方障碍做出反应（跳 / 滑 / 变道）。
     * 落地安全窗长度 = 速度 × 保护时长 + 速度 × 该值；0.4s（约 4.4m）。
     */
    switchReactionLead: 0.4,
    /**
     * 切点前净空时长（s）：切点前「速度 × 该值」范围内不放障碍，切换前一刻不必边躲障碍边换维。
     * 候选边界前该范围内有障碍时，在该边界补一段等长的无障碍直线进场段，切点落在它的末端。
     */
    switchApproachLead: 0.6,
    /** 3D→2D 的转镜时长（s，0.85s）：相机绕角色从追尾转到侧视，放慢使旋转更柔和 */
    rotateDurationTo2d: 0.85,
    /** 3D→2D 的登场时长（s，0.95s）：投影已固定为 2D，角色从左边缘滑到左侧 1/3 */
    entranceDurationTo2d: 0.95,
    /** 2D→3D 取消转镜（0 = 切换瞬间直接进入登场，瞬时投影 / 机位切换由切点闪光遮盖） */
    rotateDurationTo3d: 0,
    /** 2D→3D 的登场时长（s，1.1s）：无转镜，相机从侧视切回追尾，角色从画面下缘追上来 */
    entranceDurationTo3d: 1.1,
    /** 过渡保护：期间不判定障碍（不是受击无敌）；至少 0.5s，且覆盖转镜 + 登场 + 0.15s 余量 */
    transitionInvincibleDuration: 0.5,
    /** 过渡保护在过渡时长之外额外留的余量（s） */
    transitionProtectionMargin: 0.15,
    /** HUD 提前预警时长 */
    warnLeadTime: 1.5,
    /** 切到 2D 时 x 收束到 0 的时长 */
    convergeDuration: 0.15,
  },

  chunk: {
    /** chunk 长度范围（m） */
    minLength: 20,
    maxLength: 40,
    /** 中心线斜率上限 |dx/dz|：弯道必须缓和 */
    maxSlope: 0.2,
    /** 单个 chunk 的最大横移（m） */
    maxShift: 6,
    /** 中心线采样间隔（m）：斜率校验与路面分段共用 */
    sampleStep: 2,
    /** 入口 / 出口净空（m）：chunk 衔接处不放障碍，保证地面连续、换 chunk 后有反应时间 */
    entryClearance: 3,
    exitClearance: 1.5,
    /** 同一路线上连续障碍的最小净距（m）：按前一个障碍的通过动作取值（跳完落地 / 滑完起身 + 反应时间） */
    clearanceAfterJump: 8,
    clearanceAfterSlide: 6.5,
    /** 障碍厚度上限（m） */
    maxObstacleDepth: 12,
    /**
     * 生成前瞻距离（m）：换维排期必须看到这么远的内容才能定切点，
     * 因此前方保留的 chunk 数由内容长度决定（通常 5–9 个）。
     */
    lookAheadDistance: 190,
    /** 身后保留距离（m）：驶过后回收（相机在角色身后 10m） */
    recycleBehindDistance: 40,
  },

  obstacle: {
    /** 各类型沿 z 的默认厚度（m）；gap 时表示断崖长度，crumble 时表示平台长度，saw 时表示锯片直径 */
    depth: {
      low_bar: 0.8,
      pillar: 1,
      iron_frame: 0.18,
      guardrail: 0.14,
      gap: 3,
      spike: 0.6,
      laser_gate: 0.2,
      saw: 0.7,
      crumble: 7.5,
      phase_wall: 0.4,
      jump_pad: 1.4,
      moving_block: 1,
    },
    /** 三车道低梁：致命，只能滑铲通过 */
    lowBarBottom: 1.0,
    lowBarHeight: 0.35,
    /** 立柱：致命，接触前变道或跳过可避开；short 可跳，tall 只能变道（2D 禁止） */
    pillarWidth: 1.2,
    pillarShortHeight: 1.2,
    pillarTallHeight: 4.5,
    /** 细铁架：窄而高，碰到即 Stumble，不阻挡 */
    ironFrameWidth: 0.18,
    ironFrameHeight: 1.7,
    /** 车道护栏杆：低横杆，碰到即 Stumble；可跳过 */
    guardrailWidth: 1.9,
    guardrailHeight: 0.16,
    guardrailBottom: 0.55,
    /** 地刺：贴地矮刺，碰到即 Stumble；可跳过或变道 */
    spikeHeight: 0.45,
    /** 激光门：光束位于 y ∈ [bottom, bottom + height]，滑铲（0.9m）可通过；period 缺省 = 常亮 */
    laser: {
      bottom: 1.0,
      height: 0.2,
      period: 2.4,
      onRatio: 0.5,
      /** 点亮前多久开始闪烁预警（s） */
      warnLead: 0.4,
    },
    /**
     * 摆锤锯（附录 A5）：摆动平面为沿前进方向的 Z-Y 平面。
     * 摆幅 2026-12-13 定为 ±45°（±50° 时锯片下沿 1.793m，只比站立高度低 7mm，等于站立能过）。
     */
    saw: {
      pivotHeight: 4.2,
      armLength: 3.2,
      amplitudeDeg: 45,
      period: 2.4,
      bladeRadius: 0.35,
      /** 锯片沿 x 的厚度（m）：从正后方（3D 追尾）看是它的侧面，太薄会只剩一条线 */
      bladeThickness: 0.5,
    },
    /** 崩塌平台（附录 A17）：踩上 collapseDelay 后坠落，restoreDelay 后恢复；长度限定在 [minLength, maxLength] */
    crumble: {
      collapseDelay: 0.6,
      restoreDelay: 3,
      /** 11 m/s × 0.6s = 6.6m：短于此跑过去也不会塌，没有威胁 */
      minLength: 7.2,
      /** 单跳约 8.4m：长于此踩上后起跳也过不去 */
      maxLength: 7.8,
    },
    /** 相位墙（附录 A3）：下带 0–lowerTop（必须跳过），上带 upperBottom–upperTop（必须滑铲） */
    phaseWall: {
      lowerTop: 1.1,
      upperBottom: 1.1,
      upperTop: 3.5,
    },
    /** 弹跳板（附录 A17）：固定弹到 height；落地点之后 landingClearance 内不能有障碍 */
    jumpPad: {
      height: 4,
      landingClearance: 4,
    },
    /** 移动块（附录 A5）：low 为 height 高的实体块（可跳）；high 为下沿 highBottom 的悬空块（只能滑铲） */
    movingBlock: {
      width: 1.8,
      height: 1.1,
      highBottom: 1.1,
      period: 2.4,
    },
    /** 断崖长度上限（m）：单跳约 8.4m，留出起跳与落地余量 */
    maxGapLength: 7.5,
  },

  camera: {
    /**
     * **方案 A：追尾 3D ↔ 正交侧视 2D**（2026-12-09，按参考视频 BV1iCk2zmEEz 9:43–10:22）。
     * - 3D：相机在角色后方、沿 +Z 追尾，看到三条车道与前方障碍；透视提供速度与纵深。
     * - 2D：相机在 -X 正侧视，正交投影；地面顶面收成一条边、体素墙压成平面马赛克。
     * - 切换分两段：先转镜（相机绕角色 90° 圆弧，投影同步混合），再在目标模式内登场
     *   （投影已固定，只调整构图让角色滑入 / 追上画面）。
     */
    chase: {
      /** 3D 竖直 FOV（度） */
      fov: 58,
      /** 相机在角色后方的距离（m） */
      distanceBehind: 10,
      /** 相机高度（m） */
      height: 4.2,
      /** 注视点在角色前方的距离（m） */
      lookAhead: 18,
      /** 注视点高度（m） */
      lookHeight: 1.2,
    },
    side: {
      /** 2D 正交半高：竖向 12.4m，角色约 14.5% 屏高 */
      orthoSize: 6.2,
      /** 相机到赛道中线的距离（m）：站在加宽后的地板边缘外，只影响遮挡 */
      distance: 16,
      /** 相机 / pivot 高度：地面落在画面底部约 26% */
      height: 3.0,
      /** pivot 在角色前方的距离：角色稳定在画面约 31% */
      lookAhead: 4.2,
    },
    /**
     * 换维分段常量：切片裁剪在切点原子切换；HUD 维度徽章同样在切点原子翻转，不做交叉淡入。
     */
    blendStages: {
      /** 3D 时的裁剪半宽：略大于赛道装饰的最大 |x|（边柱 4.06），等价于不裁剪 */
      clipOpenHalfWidth: 4.5,
    },
    /**
     * 2D→3D 登场：切点相机在角色身后 entranceBehind3d 处（角色在镜头前方、纵向出画下方）；
     * 登场阶段镜头按缓拍推进，角色按脚本速度跑到稳定追尾位（身后 chase.distanceBehind）。
     */
    entranceBehind3d: 2.5,
    /**
     * 3D→2D 登场起点的角色屏幕横向比例。登场起始前视距离由此反推：
     * edgeLookAhead = orthoSize × aspect × (1 − 2 × entranceScreenX2d)，
     * 使角色落在画面左侧约 6%，再滑到 side.lookAhead 的左侧 1/3。
     */
    entranceScreenX2d: 0.06,
    /**
     * 缓拍登场：登场中段跑道 / 镜头按当前速度的该比例推进，两端（缓入 / 缓出）平滑回到 100%；
     * 角色按脚本速度跑，在慢下来的世界里从切点构图滑入稳定构图，结束帧与稳定构图精确对齐。
     */
    entranceSlowFactor: 0.2,
    /** 缓拍两端的过渡时长（s）：起点由 100% 平滑降到 slowFactor，终点平滑回到 100%，避免急刹 / 猛加速 */
    entranceSlowRampIn: 0.16,
    entranceSlowRampOut: 0.2,
    /**
     * 失败慢镜头的相机前移倍率：2D 身后约 6m、3D 追尾在角色后 10m，
     * 玩法 lead 7.5m 放大 1.2 倍即可让角色离开画面；玩法数值不变。
     */
    deathLeadScale: 1.2,
  },

  theme: {
    /** 每种风格覆盖的距离 */
    segmentLength: 800,
    transitionDuration: 0.5,
    /**
     * 主题变体的少量参数，按 `themeIndexAt` 的序号排列（0 霓虹折纸 / 1 纸雕白昼 / 2 水墨宣纸）；
     * 外观变体在 `render/themes/obstaclePalette.ts`。不新增判定类型，只改这两个参数。
     * - `laserPeriod`：周期激光的周期（s）；chunk JSON 里的 `period` 按「它 ÷ `obstacle.laser.period`」等比缩放
     * - `crumbleLength`：崩塌平台长度（m）；覆盖 chunk JSON 的 `depth`，取值必须落在 `obstacle.crumble` 的长度范围内
     */
    variants: [
      { laserPeriod: 2.4, crumbleLength: 7.5 },
      { laserPeriod: 3.0, crumbleLength: 7.2 },
      { laserPeriod: 2.0, crumbleLength: 7.8 },
    ],
  },

  score: {
    coinScore: 10,
    starScore: 50,
    /** 每收集多少颗星提升一次倍率 */
    starsPerMultiplierStep: 5,
    multiplierStep: 0.5,
    maxMultiplier: 5.0,
    /** 距离分：每前进 1m 得 1 分 × 当前倍率 */
    distanceScorePerMeter: 1,
  },

  difficulty: {
    /**
     * 难度阶段：按距离分段。速度全程恒定（`run.speed`），阶段只决定两件事：
     * - **内容变体**：chunk JSON 里每个障碍有 `stage`（最早出现的阶段，缺省 0），阶段 s 只放出 `stage ≤ s` 的障碍；
     * - **密度上限** `maxGroups`：任意 `densityWindow` 米内最多有几组障碍（1 组 = 1 个障碍占位）；2500m 后封顶，不再增加。
     * 超限时由 `DifficultyDirector.thin` 兜底剔除，优先剔除本阶段新增的障碍。
     */
    stages: [
      { fromDistance: 0, maxGroups: 6 },
      { fromDistance: 500, maxGroups: 9 },
      { fromDistance: 1500, maxGroups: 12 },
      { fromDistance: 2500, maxGroups: 13 },
    ],
    /** 密度统计窗口（m）：「组 / 100m」里的 100 */
    densityWindow: 100,
    /** 每 500m 至少安排一次喘息段：排在 500m 整数倍之后最近的 chunk 边界（起点段算第 0 段） */
    breatherInterval: 500,
    breatherLength: 35,
  },

  projectiles: {
    spawnMinDistance: 35,
    /** 生成距离上限（m）：2026-12-16 由 45 提到 50，给 `warnLeadTime: 1.4` 留出弹速可行区间 */
    spawnMaxDistance: 50,
    speedMin: 20,
    speedMax: 28,
    /**
     * 预警提前量；弹速需自适应以保证该预警时长（见 docs/BALANCE.md）。
     * 2026-12-16 由 1.2s 提到 1.4s（`spawnMaxDistance` 同步 45→50 保持弹速区间非空）：
     * 可行区间 20–[min(28, 50/1.4−11=24.7)] → 20–24.7 m/s，距离 43.4–50m。
     */
    warnLeadTime: 1.4,
    /** 对象池容量：同时存在的飞行物上限 */
    poolSize: 4,
    /** 两次生成之间的间隔范围（s） */
    intervalMin: 5,
    intervalMax: 9,
    /** 起跑后多少米内不生成 */
    startGraceDistance: 60,
    /** 飞出玩家身后多远回收（m） */
    despawnBehind: 14,
    /**
     * 会合区前后的净空（m）：会合点之前 / 之后这么近的范围内，同一条车道不能有固定障碍
     * （弹跳板算到落地点）。取值是「通过前一个障碍后起跳 / 滑铲」与「躲过飞行物后落地 / 起身再过下一个障碍」
     * 所需的最小空间再加反应余量；导弹滑铲、跳跃都能躲，取两种躲法里更宽的那个。推导见 docs/BALANCE.md。
     */
    clearance: {
      missile_low: { before: 4.3, after: 4.7 },
      missile_high: { before: 4.3, after: 4.7 },
      meteor: { before: 5.3, after: 4.7 },
    },
    /** 换维切点前后的禁区：切点前 margin、切点后到落地安全窗结束之间不生成 */
    switchMargin: 2,
    missile: {
      /** 弹体沿 z 的长度 / 半径（m） */
      length: 1.6,
      radius: 0.22,
      /**
       * 低空导弹：盒 y ∈ [lowBottom, lowBottom + lowHeight]（齐腰高）。
       * 滑铲（0.9m）从下面过、跳跃从上面过都能躲开（用户 2026-12-14：滑铲或跳跃都应能躲导弹）。
       */
      lowBottom: 1.0,
      lowHeight: 0.45,
      /** 高空导弹：盒 y ∈ [highBottom, highBottom + highHeight]（齐胸高）。同样滑铲 / 跳跃都能躲，但顶更高、起跳时机更紧 */
      highBottom: 1.2,
      highHeight: 0.45,
    },
    meteor: {
      /** 出现高度（m）：沿斜线落向会合点 */
      startHeight: 9,
      /** 落点冲击波半径（m）：半个车道宽 */
      radius: 1.25,
      /** 冲击波高度（m）：跳过即可 */
      shockHeight: 0.6,
      /** 冲击波持续时间（s） */
      impactDuration: 0.5,
    },
  },

  pickups: {
    /** 拾取判定盒的半宽（x / z）与半高（y）（m） */
    halfWidth: 0.4,
    halfHeight: 0.3,
    /** 地面直线金币的中心高度（m）：站立与滑铲都够得到 */
    lineHeight: 0.9,
    /** 滑铲引导线金币的中心高度（m）：在低梁 / 激光之下，只有滑铲姿态自然吃到 */
    slideLineHeight: 0.45,
    /** 地面直线：金币间距（m）与每条线的金币数 */
    lineSpacing: 1.6,
    lineCount: 5,
    /** 跳越弧线上的金币时刻（占首跳滞空的比例，0–1）；中点 = 最高点 */
    arcFractions: [0.16, 0.34, 0.5, 0.66, 0.84],
    /** 弹跳板弧线上的金币时刻（占弹射滞空的比例）：最高点（0.5）留给星星，两侧各留出 ≥1.2m 的间距 */
    padArcFractions: [0.14, 0.28, 0.39, 0.61, 0.72, 0.86],
    /** 变道引导线：从被高柱挡住的车道斜向相邻车道，起点在柱前多少米 */
    guideLead: 6.5,
    guideCount: 5,
    /** 两种拾取物之间的最小间距（m）：生成时去重用 */
    minSpacing: 1.2,
    /** 地面直线离前后障碍至少留多远（m） */
    lineMargin: 1.5,
    /**
     * 3D 下同一位置最多有几条车道同时有拾取物：2 = 不会出现三车道同时有金币（用户 2026-12-14 要求）。
     * 「同一位置」指前后 laneWindow 米内；按拾取物能被哪几条车道够到来算车道。
     */
    maxSimultaneousLanes: 2,
    laneWindow: 2,
  },
} as const;

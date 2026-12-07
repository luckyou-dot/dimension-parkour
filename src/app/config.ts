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
    /** 2D 模式保留的中央切片：x ∈ [-sliceHalfWidth, +sliceHalfWidth] */
    sliceHalfWidth: 2,
  },

  player: {
    radius: 0.35,
    standHeight: 1.8,
    slideHeight: 0.9,
  },

  run: {
    /**
     * 速度曲线关键帧：速度钟(m) → 速度(m/s)，中间线性插值；末段之后保持 14 m/s。
     * 速度钟与玩家距离同步推进（玩家 z 由 PlayerController 推进），失败后一起冻结。
     */
    speedKeyframes: [
      { distance: 0, speed: 8.5 },
      { distance: 500, speed: 10 },
      { distance: 1500, speed: 12.5 },
      { distance: 2500, speed: 14 },
    ],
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
    /** 距上次切换的最小 / 最大距离 */
    minInterval: 350,
    maxInterval: 500,
    transitionDuration: 0.25,
    transitionInvincibleDuration: 0.5,
    /** HUD 提前预警时长 */
    warnLeadTime: 1.5,
    /** 切到 2D 时 x 收束到 0 的时长 */
    convergeDuration: 0.15,
  },

  camera: {
    /** 基础 FOV（起步速度 8.5 m/s 时） */
    fov3d: 60,
    /** 满速（14 m/s）时的 FOV：拉宽视野强化速度感（P2 最小版，P8 完整化） */
    fov3dMax: 64,
    /** 3D：位置 = (player.x * xFollow, offsetY, playerZ + lead + offsetZ)；lead 是失败慢镜头期间相机额外前移量 */
    follow3d: {
      xFollow: 0.5,
      offsetY: 3.6,
      offsetZ: -6.5,
      lookAheadY: 1.2,
      lookAheadZ: 3,
      /** 相机 x 的指数平滑系数（1/s）：越大越紧跟，变道时转向越干脆 */
      xSmoothLambda: 12,
    },
    /** 2D：正交相机位于 (-distance, height, player.z)，看向 (0, lookAtY, player.z) */
    ortho2d: {
      distance: 16,
      height: 4,
      lookAtY: 1.2,
    },
  },

  theme: {
    /** 每种风格覆盖的距离 */
    segmentLength: 800,
    transitionDuration: 0.5,
  },

  score: {
    coinScore: 10,
    starScore: 50,
    /** 每收集多少颗星提升一次倍率 */
    starsPerMultiplierStep: 5,
    multiplierStep: 0.5,
    maxMultiplier: 5.0,
  },

  difficulty: {
    /** 障碍密度（组 / 100m）按距离分段；2500m 后封顶 5 组 */
    densityStages: [
      { fromDistance: 0, minGroups: 1, maxGroups: 2 },
      { fromDistance: 500, minGroups: 2, maxGroups: 3 },
      { fromDistance: 1500, minGroups: 3, maxGroups: 5 },
      { fromDistance: 2500, minGroups: 5, maxGroups: 5 },
    ],
    /** 每 500m 至少安排一次喘息段 */
    breatherInterval: 500,
    breatherLength: 35,
  },

  projectiles: {
    spawnMinDistance: 35,
    spawnMaxDistance: 45,
    speedMin: 20,
    speedMax: 28,
    /** 预警提前量；弹速需自适应以保证该预警时长（见 docs/BALANCE.md） */
    warnLeadTime: 1.2,
  },
} as const;

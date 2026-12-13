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
    speed: 10,
    /**
     * 速度感（速度风线）的固定参考区间：恒定速度下按该区间把速度换算成 0..1 的强度比例，
     * 使风线强度稳定、不因「曲线首末速度相同」而退化为 0。仅用于表现，不参与判定。
     */
    speedFeelMin: 8.5,
    speedFeelMax: 14,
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
     * 落地安全窗长度 = 速度 × 保护时长 + 速度 × 该值；默认 0.6s（约 6.6m），实机手感可微调。
     */
    switchReactionLead: 0.6,
    /** 安全扫描最大前进距离（m）：候选边界不安全时沿真实 chunk 边界向前推进，超过则强制在当前边界切换 */
    maxSafetyScanDistance: 60,
    /** 3D→2D 的转镜时长（s，0.85s）：相机绕角色从追尾转到侧视，放慢使旋转更柔和 */
    rotateDurationTo2d: 0.85,
    /** 3D→2D 的登场时长（s，1.30s）：投影已固定为 2D，角色从左边缘滑到左侧 1/3 */
    entranceDurationTo2d: 1.3,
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
    entryClearance: 5,
    exitClearance: 2,
    /** 同一路线上连续障碍的最小净距（m）：按前一个障碍的通过动作取值（跳完落地 / 滑完起身 + 反应时间） */
    clearanceAfterJump: 8,
    clearanceAfterSlide: 6.5,
    /** 障碍厚度上限（m） */
    maxObstacleDepth: 12,
    /**
     * 生成前瞻距离（m）= dimension.maxInterval + dimension.maxSafetyScanDistance + maxLength：
     * 换维排期必须看到这么远的内容才能选切点，因此前方保留的 chunk 数由内容长度决定（通常 5–9 个）。
     */
    lookAheadDistance: 190,
    /** 身后保留距离（m）：驶过后回收（相机在角色身后 10m） */
    recycleBehindDistance: 40,
  },

  obstacle: {
    /** 各类型沿 z 的默认厚度（m）；gap 时表示断崖长度 */
    depth: {
      low_bar: 0.8,
      pillar: 1,
      iron_frame: 0.18,
      guardrail: 0.14,
      gap: 3,
    },
    /** 三车道低梁：致命，只能滑铲通过 */
    lowBarBottom: 1.0,
    lowBarHeight: 0.35,
    /** 立柱：致命，接触前变道或跳过可避开 */
    pillarWidth: 1.2,
    pillarHeight: 1.4,
    /** 细铁架：窄而高，碰到即 Stumble，不阻挡 */
    ironFrameWidth: 0.18,
    ironFrameHeight: 1.7,
    /** 车道护栏杆：低横杆，碰到即 Stumble；可跳过 */
    guardrailWidth: 1.9,
    guardrailHeight: 0.16,
    guardrailBottom: 0.55,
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
      fov: 52,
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
      /** 2D 正交半高：竖向 10.6m，角色约 17% 屏高 */
      orthoSize: 5.3,
      /** 相机到赛道中线的距离（m）：站在加宽后的地板边缘外，只影响遮挡 */
      distance: 16,
      /** 相机 / pivot 高度：地面落在画面底部约 22% */
      height: 3.0,
      /** pivot 在角色前方的距离：角色稳定在画面约 32% */
      lookAhead: 3.6,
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
    entranceSlowFactor: 0.3,
    /** 缓拍两端的过渡时长（s）：起点由 100% 平滑降到 slowFactor，终点平滑回到 100%，避免急刹 / 猛加速 */
    entranceSlowRampIn: 0.22,
    entranceSlowRampOut: 0.28,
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

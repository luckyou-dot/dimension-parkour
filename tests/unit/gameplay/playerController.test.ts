import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../../src/app/config';
import { createAabb, type Aabb } from '../../../src/core/collision/shapes';
import {
  PlayerController,
  type CollisionWorld,
  type PlayerDeathReason,
} from '../../../src/gameplay/PlayerController';
import { RunManager } from '../../../src/gameplay/RunManager';

const DT = CONFIG.loop.fixedDt;

const FLAT_WORLD: CollisionWorld = {
  groundHeightAt: () => 0,
  solids: [],
  hazards: [],
  lethalHazards: [],
  triggers: [],
};

function createRig(): { run: RunManager; player: PlayerController } {
  const run = new RunManager();
  const player = new PlayerController(run);
  return { run, player };
}

function step(
  player: PlayerController,
  run: RunManager,
  world: CollisionWorld = FLAT_WORLD,
  laneX = 0,
  laneChanging = false,
): void {
  run.advance(DT);
  player.update(DT, { laneX, laneChanging, world });
}

describe('滑铲（一次性动作）', () => {
  it('按下 S：碰撞高度 0.9m，状态 Slide', () => {
    const { run, player } = createRig();
    player.requestSlide();
    step(player, run);

    expect(player.isSliding).toBe(true);
    expect(player.height).toBeCloseTo(CONFIG.player.slideHeight, 12);
    expect(player.state.has('Slide')).toBe(true);
  });

  it('按住 S 也只滑 0.6s 后自动站起，不会一直滑铲', () => {
    const { run, player } = createRig();
    player.requestSlide();
    step(player, run);

    // 0.5s 内仍然在滑（未松开 S）
    for (let i = 0; i < 30; i += 1) step(player, run);
    expect(player.isSliding).toBe(true);
    expect(player.height).toBeCloseTo(CONFIG.player.slideHeight, 12);

    // 到达 duration 后自动站起
    for (let i = 0; i < 6; i += 1) step(player, run);
    expect(player.isSliding).toBe(false);
    expect(player.height).toBeCloseTo(CONFIG.player.standHeight, 12);

    // 继续按住也不会再次触发
    for (let i = 0; i < 30; i += 1) step(player, run);
    expect(player.isSliding).toBe(false);
  });

  it('松开再按才会开始下一次滑铲', () => {
    const { run, player } = createRig();
    player.requestSlide();
    step(player, run);
    for (let i = 0; i < 40; i += 1) step(player, run);
    expect(player.isSliding).toBe(false);

    // 未松开：再次按下被忽略
    player.requestSlide();
    step(player, run);
    expect(player.isSliding).toBe(false);

    player.releaseSlide();
    player.requestSlide();
    step(player, run);
    expect(player.isSliding).toBe(true);
  });

  it('滑铲不降低速度：相同时间内前进距离与站立完全一致', () => {
    const normal = createRig();
    for (let i = 0; i < 120; i += 1) step(normal.player, normal.run);

    const sliding = createRig();
    sliding.player.requestSlide();
    for (let i = 0; i < 120; i += 1) step(sliding.player, sliding.run);

    expect(sliding.player.z).toBeCloseTo(normal.player.z, 9);
    expect(sliding.run.distance).toBeCloseTo(normal.run.distance, 9);
  });

  it('头顶有实体时到时间也不能站起，离开后才恢复站立', () => {
    const bar = createAabb(0, 0, 20, 0.35, 40, 1.0);
    let solidBoxes: readonly Aabb[] = [bar];
    const world: CollisionWorld = {
      groundHeightAt: () => 0,
      get solids() {
        return solidBoxes;
      },
      hazards: [],
      lethalHazards: [],
      triggers: [],
    };

    const { run, player } = createRig();
    player.requestSlide();
    step(player, run, world);
    expect(player.isSliding).toBe(true);

    // 超过 duration 后仍在长低梁下方
    for (let i = 0; i < 45; i += 1) step(player, run, world);
    expect(player.isSliding).toBe(true);
    expect(player.height).toBeCloseTo(CONFIG.player.slideHeight, 12);

    solidBoxes = [];
    step(player, run, world);
    expect(player.isSliding).toBe(false);
    expect(player.height).toBeCloseTo(CONFIG.player.standHeight, 12);
  });

  it('三车道低梁是致命障碍：站立撞上直接失败，滑铲可以通过', () => {
    const bar = createAabb(0, 5, CONFIG.world.trackWidth, 0.35, 1, 1.0);
    const world: CollisionWorld = {
      groundHeightAt: () => 0,
      solids: [bar],
      hazards: [],
      lethalHazards: [bar],
      triggers: [],
    };

    let hits = 0;
    let reason: PlayerDeathReason | null = null;
    const run = new RunManager();
    const player = new PlayerController(run, {
      onDeath: (value) => {
        hits += 1;
        reason = value;
      },
    });
    for (let i = 0; i < 60 && !player.isDead; i += 1) {
      step(player, run, world);
    }
    expect(player.isDead).toBe(true);
    expect(player.deadReason).toBe('hitObstacle');
    expect(reason).toBe('hitObstacle');
    expect(hits).toBe(1);
    expect(player.z).toBeCloseTo(5 - 0.5 - CONFIG.player.radius, 1);

    // 新一局：滑铲可以从低梁下方通过
    const slideRun = new RunManager();
    const slidePlayer = new PlayerController(slideRun);
    slidePlayer.requestSlide();
    for (let i = 0; i < 60; i += 1) step(slidePlayer, slideRun, world);
    expect(slidePlayer.isDead).toBe(false);
    expect(slidePlayer.z).toBeGreaterThan(5.5);
  });

  it('只有 hazard 的低梁不阻挡前进：滑铲无伤，站立受击', () => {
    const lowHazard = createAabb(0, 4, 20, 0.35, 4, 1.0);
    const lowWorld: CollisionWorld = {
      groundHeightAt: () => 0,
      solids: [],
      hazards: [lowHazard],
      lethalHazards: [],
      triggers: [],
    };

    let slidingStumbles = 0;
    const slidingRun = new RunManager();
    const slidingPlayer = new PlayerController(slidingRun, {
      onStumble: () => {
        slidingStumbles += 1;
      },
    });
    slidingPlayer.requestSlide();
    for (let i = 0; i < 30; i += 1) step(slidingPlayer, slidingRun, lowWorld);
    expect(slidingStumbles).toBe(0);

    let standingStumbles = 0;
    const standingRun = new RunManager();
    const standingPlayer = new PlayerController(standingRun, {
      onStumble: () => {
        standingStumbles += 1;
      },
    });
    for (let i = 0; i < 60 && standingStumbles === 0; i += 1) {
      step(standingPlayer, standingRun, lowWorld);
    }
    expect(standingStumbles).toBe(1);
  });

  it('细铁架 / 车道护栏杆：碰到触发 Stumble 减速，不阻挡前进', () => {
    const frame = createAabb(0, 5, 0.18, 1.7, 0.18, 0);
    const ironWorld: CollisionWorld = {
      groundHeightAt: () => 0,
      solids: [],
      hazards: [frame],
      lethalHazards: [],
      triggers: [],
    };

    let frameStumbles = 0;
    const frameRun = new RunManager();
    const framePlayer = new PlayerController(frameRun, {
      onStumble: () => {
        frameStumbles += 1;
      },
    });
    for (let i = 0; i < 120; i += 1) step(framePlayer, frameRun, ironWorld);
    expect(frameStumbles).toBeGreaterThanOrEqual(1);
    expect(framePlayer.isDead).toBe(false);
    expect(framePlayer.blockedBySolid).toBe(false);
    expect(framePlayer.z).toBeGreaterThan(6);

    const rail = createAabb(0, 5, 1.9, 0.16, 0.14, 0.55);
    const railWorld: CollisionWorld = {
      groundHeightAt: () => 0,
      solids: [],
      hazards: [rail],
      lethalHazards: [],
      triggers: [],
    };

    let railStumbles = 0;
    const railRun = new RunManager();
    const railPlayer = new PlayerController(railRun, {
      onStumble: () => {
        railStumbles += 1;
      },
    });
    for (let i = 0; i < 120; i += 1) step(railPlayer, railRun, railWorld);
    expect(railStumbles).toBeGreaterThanOrEqual(1);
    expect(railPlayer.isDead).toBe(false);
    expect(railPlayer.blockedBySolid).toBe(false);
    expect(railPlayer.z).toBeGreaterThan(6);
  });
});

describe('实体阻挡', () => {
  const pillar = createAabb(0, 5, 1.2, 1.4, 1, 0);
  const pillarWorld: CollisionWorld = {
    groundHeightAt: () => 0,
    solids: [pillar],
    hazards: [],
    lethalHazards: [],
    triggers: [],
  };

  it('实体挡住后玩家 z 停住、前进速度为 0；变道后恢复前进', () => {
    const { run, player } = createRig();
    for (let i = 0; i < 40 && !player.blockedBySolid; i += 1) {
      step(player, run, pillarWorld);
    }
    expect(player.blockedBySolid).toBe(true);
    expect(player.forwardSpeed).toBe(0);
    const blockedZ = player.z;
    expect(blockedZ).toBeCloseTo(5 - 0.5 - CONFIG.player.radius, 1);

    for (let i = 0; i < 5; i += 1) step(player, run, pillarWorld);
    expect(player.z).toBeCloseTo(blockedZ, 6);

    // 变道到屏幕左道（x = +2.5），离开实体的 x 范围
    for (let i = 0; i < 10; i += 1) step(player, run, pillarWorld, 2.5);
    expect(player.blockedBySolid).toBe(false);
    expect(player.z).toBeGreaterThan(blockedZ);
  });

  it('立柱（实体 + hazard）在接触前跳过可以安全通过', () => {
    const pillar = createAabb(0, 5, 1.2, 1.4, 1, 0);
    const world: CollisionWorld = {
      groundHeightAt: () => 0,
      solids: [pillar],
      hazards: [pillar],
      lethalHazards: [],
      triggers: [],
    };

    const { run, player } = createRig();
    // 恒定速度下角色较快到达立柱，需更早起跳才能在接触面前升过 1.4m 的立柱
    for (let i = 0; i < 40 && player.z < 1.8; i += 1) step(player, run, world);
    player.requestJump();
    for (let i = 0; i < 40; i += 1) step(player, run, world);
    expect(player.isDead).toBe(false);
    expect(player.z).toBeGreaterThan(5.5);
  });

  it('立柱在别的车道时不会误挡', () => {
    const { run, player } = createRig();
    for (let i = 0; i < 60; i += 1) step(player, run, pillarWorld, 2.5);
    expect(player.blockedBySolid).toBe(false);
    expect(player.z).toBeGreaterThan(7);
  });
});

describe('变道与操作叠加', () => {
  it('变道中可以滑铲、跳跃、二段跳，状态标签同时保留 LaneChange', () => {
    const { run, player } = createRig();
    player.requestSlide();
    step(player, run, FLAT_WORLD, 2.5, true);
    expect(player.state.label).toContain('Slide');
    expect(player.state.label).toContain('LaneChange');

    player.requestJump();
    step(player, run, FLAT_WORLD, 2.5, true);
    expect(player.state.label).toContain('Jump');
    expect(player.state.label).toContain('LaneChange');

    player.requestJump();
    step(player, run, FLAT_WORLD, 2.5, true);
    expect(player.state.label).toContain('DoubleJump');
    expect(player.state.label).toContain('LaneChange');
  });

  it('Stumble 期间仍可跳跃、二段跳、滑铲、变道', () => {
    const hazard = createAabb(0, 4, 20, 3, 2, 0);
    const hazardWorld: CollisionWorld = {
      groundHeightAt: () => 0,
      solids: [],
      hazards: [hazard],
      lethalHazards: [],
      triggers: [],
    };

    const run = new RunManager();
    const player = new PlayerController(run);
    for (let i = 0; i < 60 && !player.state.has('Stumble'); i += 1) {
      step(player, run, hazardWorld, 0, true);
    }
    expect(player.state.label).toContain('Stumble');

    player.requestJump();
    step(player, run, hazardWorld, 0, true);
    expect(player.state.label).toContain('Jump');
    expect(player.state.label).toContain('Stumble');

    for (let i = 0; i < 22; i += 1) step(player, run, hazardWorld, 0, true);
    player.requestJump();
    step(player, run, hazardWorld, 0, true);
    expect(player.state.label).toContain('DoubleJump');
    expect(player.state.label).toContain('Stumble');

    let guard = 0;
    while (!player.isGrounded && guard < 200) {
      step(player, run, hazardWorld, 0, true);
      guard += 1;
    }
    expect(player.isGrounded).toBe(true);
    expect(player.state.has('Stumble')).toBe(true);

    player.requestSlide();
    for (let i = 0; i < 3; i += 1) step(player, run, hazardWorld, 0, true);
    expect(player.state.label).toContain('Slide');
    expect(player.state.label).toContain('Stumble');
    expect(player.state.label).toContain('LaneChange');
  });
});

describe('扫掠碰撞', () => {
  it('单步跨越 2cm 厚障碍也能检测到（防穿透）', () => {
    const thinHazard = createAabb(0, 1.5, 20, 3, 0.02, 0);
    const world: CollisionWorld = {
      groundHeightAt: () => 0,
      solids: [],
      hazards: [thinHazard],
      lethalHazards: [],
      triggers: [],
    };

    const run = new RunManager();
    let stumbles = 0;
    const player = new PlayerController(run, {
      onStumble: () => {
        stumbles += 1;
      },
    });

    step(player, run, world);
    expect(stumbles).toBe(0);

    // 一次大位移：普通点检测会直接跳过 z = 1.49–1.51 的薄障碍
    run.advance(1);
    player.update(1, { laneX: 0, laneChanging: false, world });
    expect(stumbles).toBe(1);
  });

  it('障碍在车道外侧时不会误判', () => {
    const sideObstacle = createAabb(2.5, 5, 1.2, 1.4, 2, 0);
    const world: CollisionWorld = {
      groundHeightAt: () => 0,
      solids: [sideObstacle],
      hazards: [sideObstacle],
      lethalHazards: [],
      triggers: [],
    };

    const { run, player } = createRig();
    for (let i = 0; i < 60; i += 1) step(player, run, world, 0);
    expect(player.blockedBySolid).toBe(false);
    expect(player.state.has('Stumble')).toBe(false);
  });
});

describe('过渡保护期物理语义（坠落仍结算）', () => {
  it('保护期（obstacleChecksEnabled=false）跨断崖仍坠落并判 fall', () => {
    // 地面在 z>3 之后为空（断崖）：保护期内断崖坠落仍应结算
    const world: CollisionWorld = {
      groundHeightAt: (_x, z) => (z > 3 ? null : 0),
      solids: [],
      hazards: [],
      lethalHazards: [],
      triggers: [],
    };
    const run = new RunManager();
    const player = new PlayerController(run);
    for (let i = 0; i < 180 && !player.isDead; i += 1) {
      run.advance(DT);
      player.update(DT, { laneX: 0, laneChanging: false, world, obstacleChecksEnabled: false });
    }
    expect(player.isDead).toBe(true);
    expect(player.deadReason).toBe('fall');
  });

  it('保护期（obstacleChecksEnabled=false）遇 world 实体仍被阻挡', () => {
    const pillar = createAabb(0, 5, 1.2, 1.4, 1, 0);
    const world: CollisionWorld = {
      groundHeightAt: () => 0,
      solids: [pillar],
      hazards: [],
      lethalHazards: [],
      triggers: [],
    };
    const run = new RunManager();
    const player = new PlayerController(run);
    for (let i = 0; i < 60 && !player.blockedBySolid; i += 1) {
      run.advance(DT);
      player.update(DT, { laneX: 0, laneChanging: false, world, obstacleChecksEnabled: false });
    }
    expect(player.blockedBySolid).toBe(true);
    // 保护期跳过 hazard/lethal，但实体阻挡仍然生效（不会被穿透）
    expect(player.forwardSpeed).toBe(0);
  });
});

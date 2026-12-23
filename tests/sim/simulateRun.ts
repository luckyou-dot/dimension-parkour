import { CONFIG } from '../../src/app/config';
import { Autopilot } from '../../src/app/Autopilot';
import { speedDipRatio } from '../../src/core/easing';
import { DimensionManager } from '../../src/gameplay/DimensionManager';
import { LaneSystem } from '../../src/gameplay/LaneSystem';
import { PlayerController } from '../../src/gameplay/PlayerController';
import { RunManager } from '../../src/gameplay/RunManager';
import { ScoreManager } from '../../src/gameplay/ScoreManager';
import { ChunkSpawner } from '../../src/gameplay/chunks/ChunkSpawner';
import { CHUNK_MANIFEST } from '../../src/gameplay/chunks/data';
import { PickupManager, type Pickup } from '../../src/gameplay/pickups/PickupManager';
import { ProjectileSpawner } from '../../src/gameplay/projectiles/ProjectileSpawner';

export interface SimulateRunOptions {
  /** 随机种子（每局轨道 / 高台 / 导弹 / 拾取物） */
  readonly seed: number;
  /** 目标距离（m），默认 3000 */
  readonly targetDistance?: number;
  /** 方案首帧的 16:9 宽高比（缓拍登场相对位移与浏览器 1280×720 一致） */
  readonly aspect?: number;
}

export interface SimulateRunResult {
  readonly seed: number;
  readonly targetDistance: number;
  readonly distance: number;
  readonly timeSeconds: number;
  readonly steps: number;
  readonly dead: boolean;
  readonly deathReason: string | null;
  readonly stumbles: number;
  readonly score: number;
  readonly coins: number;
  readonly stars: number;
  readonly gems: number;
  readonly planCount: number;
  readonly planFailures: number;
  readonly dimensionSwitches: number;
  readonly chunksSpawned: number;
  readonly maxActiveChunks: number;
  readonly maxPickups: number;
  readonly maxProjectiles: number;
  readonly reachedTarget: boolean;
}

/**
 * 无头整局模拟（P8，零渲染）：复用 App.fixedUpdate 的固定步长顺序与全部真实玩法系统
 * （ChunkSpawner / ChunkWorld / DimensionManager / PlayerController / RunManager / ProjectileSpawner /
 * PickupManager / ScoreManager）+ Autopilot（与浏览器 `?autopilot=1` 同一个类）。
 * 用于 `tests/sim/run3000m.test.ts` 与 `scripts/sim-run.ts`。
 */
export function simulateRun(options: SimulateRunOptions): SimulateRunResult {
  const targetDistance = options.targetDistance ?? 3000;
  const aspect = options.aspect ?? 16 / 9;
  const dt = CONFIG.loop.fixedDt;
  const seed = options.seed;

  const spawner = new ChunkSpawner({ manifest: CHUNK_MANIFEST, seed });
  spawner.reset(0, seed);
  const run = new RunManager();
  const lanes = new LaneSystem();
  const dimension = new DimensionManager();
  const score = new ScoreManager();
  const autopilot = new Autopilot();

  let stumbles = 0;
  const player = new PlayerController(run, {
    onStumble: () => {
      stumbles += 1;
    },
  });

  let pickups: PickupManager | null = null;
  pickups = new PickupManager({
    onCollect: (pickup: Pickup) => {
      if (pickup.kind === 'star') score.addStar();
      else if (pickup.kind === 'gem') score.addGem();
      else if (pickup.kind === 'shield') player.grantShield();
      else if (pickup.kind === 'magnet') pickups?.activateMagnet();
      else score.addCoin();
    },
  });
  pickups.reset(seed);

  const projectiles = new ProjectileSpawner({}, seed);
  projectiles.reset(seed);
  spawner.world.attach(projectiles);

  const edgeLookAhead =
    CONFIG.camera.side.orthoSize * aspect * (1 - 2 * CONFIG.camera.entranceScreenX2d);
  const entranceRelative2d = Math.max(0, edgeLookAhead - CONFIG.camera.side.lookAhead);
  const entranceRelative3d = Math.max(
    0,
    CONFIG.camera.chase.distanceBehind - CONFIG.camera.entranceBehind3d,
  );

  let dimensionSwitches = 0;
  let maxActiveChunks = 0;
  let maxPickups = 0;
  let maxProjectiles = 0;
  let steps = 0;
  const maxSteps = Math.ceil((targetDistance * 2.5) / (CONFIG.run.speed * dt)) + 1200;

  while (steps < maxSteps) {
    steps += 1;
    spawner.update(player.z);
    const switchTo = spawner.consumeSwitch(player.z);
    if (switchTo !== null && !player.isDead) {
      dimension.beginSwitch(switchTo, lanes.x);
      if (switchTo === '2d') lanes.snapToCenter();
      dimensionSwitches += 1;
    }
    dimension.update(dt);
    dimension.consumeCut();
    spawner.world.setMode(dimension.mode);

    if (!player.isDead) {
      autopilot.step({
        player,
        lanes,
        laneX: dimension.constrainLaneX(lanes.x),
        worldTime: spawner.world.time,
        mode: dimension.mode,
        protection: dimension.isProtected,
        dimensionPhase: dimension.phase,
        projectiles: projectiles.slots,
        chunkAt: (z) => spawner.chunkAt(z),
        pressJump: () => player.requestJump(),
        pressSlide: () => {
          player.requestSlide();
          player.releaseSlide();
        },
        moveLane: (direction) => {
          if (!dimension.laneInputEnabled) return;
          if (direction < 0) lanes.moveLeft();
          else lanes.moveRight();
        },
      });
    }

    if (!player.isDead) run.advance(dt);
    lanes.update(dt);
    const laneX = dimension.constrainLaneX(lanes.x);
    spawner.world.update(dt, {
      x: laneX,
      z: player.z,
      grounded: player.isGrounded,
      bottomY: player.y,
    });
    projectiles.update(dt, {
      playerZ: player.z,
      playerSpeed: player.forwardSpeed,
      mode: dimension.mode,
      chunks: spawner.chunks,
      stable:
        dimension.phase === 'stable' && !player.isDead && !player.blockedBySolid,
      stumbling: run.isStumbling,
      playerLane: lanes.index,
      upcomingSwitch: spawner.upcomingSwitch,
    });

    let forwardSpeedOverride: number | undefined;
    if (dimension.phase === 'entrance' && !player.isDead) {
      const duration =
        dimension.mode === '2d'
          ? CONFIG.dimension.entranceDurationTo2d
          : CONFIG.dimension.entranceDurationTo3d;
      const slow =
        speedDipRatio(
          dimension.entranceTime,
          CONFIG.camera.entranceSlowFactor,
          CONFIG.camera.entranceSlowRampIn / duration,
          CONFIG.camera.entranceSlowRampOut / duration,
        ) * run.speed;
      const relative = dimension.mode === '2d' ? entranceRelative2d : entranceRelative3d;
      forwardSpeedOverride = relative / duration + slow;
    }
    player.update(dt, {
      laneX,
      laneChanging: lanes.isChanging,
      world: spawner.world,
      obstacleChecksEnabled: dimension.obstacleChecksEnabled,
      forwardSpeedOverride,
    });

    if (!player.isDead) {
      pickups.sync(spawner.chunks, spawner.revision);
      pickups.update(
        {
          x: laneX,
          z: player.z,
          radius: CONFIG.player.radius,
          bottomY: player.y,
          topY: player.y + player.height,
        },
        dimension.mode,
        dt,
      );
      score.advanceTo(player.z);
    }

    maxActiveChunks = Math.max(maxActiveChunks, spawner.chunks.length);
    maxPickups = Math.max(maxPickups, pickups.pickups.length);
    maxProjectiles = Math.max(maxProjectiles, projectiles.activeCount);

    if (player.isDead) break;
    if (player.z >= targetDistance) break;
  }

  const distance = player.z;
  return {
    seed,
    targetDistance,
    distance,
    timeSeconds: steps * dt,
    steps,
    dead: player.isDead,
    deathReason: player.isDead ? player.deadReason : null,
    stumbles,
    score: score.score,
    coins: score.coins,
    stars: score.stars,
    gems: score.gems,
    planCount: autopilot.planCount,
    planFailures: autopilot.failureCount,
    dimensionSwitches,
    chunksSpawned: spawner.chunks[spawner.chunks.length - 1]?.index ?? 0,
    maxActiveChunks,
    maxPickups,
    maxProjectiles,
    reachedTarget: !player.isDead && distance >= targetDistance,
  };
}

import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../../src/app/config';
import type { DimensionMode } from '../../../src/core/collision/layers';
import { createAabb } from '../../../src/core/collision/shapes';
import { createChunkRuntime, type ChunkRuntime } from '../../../src/gameplay/chunks/ChunkRuntime';
import { ChunkSpawner } from '../../../src/gameplay/chunks/ChunkSpawner';
import { CHUNK_MANIFEST } from '../../../src/gameplay/chunks/data';
import type { ChunkDefinition } from '../../../src/gameplay/chunks/ChunkTypes';
import { validateChunk } from '../../../src/gameplay/chunks/ChunkValidator';
import { laneCenterAt } from '../../../src/gameplay/LaneSystem';
import {
  generatePickups,
  isSpecialPickupKind,
  PickupManager,
  type Pickup,
} from '../../../src/gameplay/pickups/PickupManager';
import {
  PlayerController,
  type CollisionWorld,
} from '../../../src/gameplay/PlayerController';
import { RunManager } from '../../../src/gameplay/RunManager';
import { ScoreManager } from '../../../src/gameplay/ScoreManager';

const DT = CONFIG.loop.fixedDt;

function chunkOf(
  dimension: DimensionMode,
  obstacles: readonly unknown[],
  length = 40,
): ChunkDefinition {
  const result = validateChunk({
    source: 'test',
    data: { id: 'test', dimension, length, curve: null, obstacles },
  });
  if (!result.ok) throw new Error(result.errors.join('；'));
  return result.chunk;
}

function capsuleOf(x: number, z: number, bottomY = 0, height = CONFIG.player.standHeight) {
  return {
    x,
    z,
    radius: CONFIG.player.radius,
    bottomY,
    topY: bottomY + height,
  };
}

function flatWorld(extra: Partial<CollisionWorld> = {}): CollisionWorld {
  return {
    groundHeightAt: () => 0,
    solids: [],
    hazards: [],
    lethalHazards: [],
    triggers: [],
    ...extra,
  };
}

function stepPlayer(
  player: PlayerController,
  run: RunManager,
  world: CollisionWorld,
  laneX = 0,
): void {
  run.advance(DT);
  player.update(DT, { laneX, laneChanging: false, world });
}

describe('宝石（高分道具）', () => {
  it('宝石按 gemScore × 当前倍率计分，高于金币 / 星星，且不增加星星数 / 倍率', () => {
    const { gemScore, coinScore, starScore } = CONFIG.score;
    expect(gemScore).toBeGreaterThan(starScore);
    expect(starScore).toBeGreaterThan(coinScore);
    const score = new ScoreManager();
    score.addCoin();
    const afterCoin = score.score;
    score.addStar();
    const afterStar = score.score;
    score.addGem();
    expect(score.score - afterStar).toBeCloseTo(gemScore * score.multiplier, 9);
    expect(score.score - afterStar).toBeGreaterThan(afterStar - afterCoin);
    expect(score.gems).toBe(1);
    expect(score.stars).toBe(1);
    expect(score.multiplier).toBe(1);

    // 倍率提升后宝石也按倍率放大
    for (let i = 0; i < CONFIG.score.starsPerMultiplierStep; i += 1) score.addStar();
    const before = score.score;
    const multiplier = score.multiplier;
    expect(multiplier).toBeGreaterThan(1);
    score.addGem();
    expect(score.score - before).toBeCloseTo(gemScore * multiplier, 9);
  });
});

describe('稀有道具生成与拾取', () => {
  it('每个 chunk 最多一个稀有道具；单独出现在独立车道 / 独立位置，不跟金币混在一起；频率降低到约 30%', () => {
    const kinds = new Set<Pickup['kind']>();
    let specialChunks = 0;
    const totalChunks = 140;
    const { specialHeight, specialIsolation, specialOtherLaneGap, lineCount } = CONFIG.pickups;
    for (let index = 0; index < totalChunks; index += 1) {
      const runtime = createChunkRuntime(chunkOf('3d', []), index, index * 40, 0);
      const pickups = generatePickups(runtime);
      const specials = pickups.filter(
        (pickup) =>
          pickup.kind === 'gem' || pickup.kind === 'shield' || pickup.kind === 'magnet',
      );
      expect(specials.length, `chunk ${index}`).toBeLessThanOrEqual(1);
      const coins = pickups.filter((pickup) => pickup.kind === 'coin');
      // 基础金币直线完整保留（5 枚），稀有道具不替换金币
      expect(coins, `chunk ${index}`).toHaveLength(lineCount);
      const lineX = coins[0]?.x ?? Number.NaN;
      expect(coins.every((coin) => coin.x === lineX)).toBe(true);
      if (specials.length === 1) {
        specialChunks += 1;
        const special = specials[0];
        if (special === undefined) continue;
        kinds.add(special.kind);
        expect(special.y).toBeCloseTo(specialHeight, 9);
        // 3D：必须放在与金币直线完全不同的独立车道上（整条车道没有其它拾取物），
        // 且与其它车道拾取物保持 z 间距
        expect(Math.abs(special.x - lineX)).toBeGreaterThan(1);
        for (const other of pickups) {
          if (other === special) continue;
          const sameLane = Math.abs(other.x - special.x) < 1;
          expect(sameLane, `chunk ${index} 3D 道具与其它拾取物同车道`).toBe(false);
          const dz = Math.abs(other.z - special.z);
          expect(dz, `chunk ${index} 异车道过近`).toBeGreaterThanOrEqual(
            specialOtherLaneGap - 1e-6,
          );
        }
        // specialIsolation 仍用于 2D / 同车道约束的配置校验
        expect(specialIsolation).toBeGreaterThan(0);
      }
    }
    // 出现频率 0.3：允许统计波动，但明显低于上一版 0.5
    expect(specialChunks).toBeGreaterThan(totalChunks * 0.15);
    expect(specialChunks).toBeLessThan(totalChunks * 0.45);
    expect(kinds.has('gem')).toBe(true);
    expect(kinds.has('shield')).toBe(true);
    expect(kinds.has('magnet')).toBe(true);
  });

  it('3D 保底且独占车道：首个 3D chunk 必出道具，最多连续 3 个 3D chunk 没有道具，道具所在车道没有其它拾取物', () => {
    const spawner = new ChunkSpawner({ manifest: CHUNK_MANIFEST, seed: 20261213 });
    const seen = new Map<number, ChunkRuntime>();
    for (let z = 0; z <= 1400; z += 5) {
      spawner.update(z);
      for (const chunk of spawner.chunks) {
        if (!seen.has(chunk.index)) seen.set(chunk.index, chunk);
      }
    }
    const manager = new PickupManager();
    const chunks3d = [...seen.values()]
      .filter((chunk) => chunk.definition.dimension === '3d')
      .sort((a, b) => a.index - b.index);
    expect(chunks3d.length).toBeGreaterThan(5);
    let first3dSpecial: Pickup | undefined;
    let specialCount = 0;
    let gap = 0;
    let maxGap = 0;
    for (const chunk of chunks3d) {
      manager.sync([chunk]);
      const pickups = manager.pickups;
      const special = pickups.find(
        (pickup) => pickup.kind === 'gem' || pickup.kind === 'shield' || pickup.kind === 'magnet',
      );
      if (first3dSpecial === undefined) first3dSpecial = special;
      if (special === undefined) {
        gap += 1;
        maxGap = Math.max(maxGap, gap);
        continue;
      }
      specialCount += 1;
      gap = 0;
      // 3D 道具独占整条车道：同车道没有任何金币 / 星星
      for (const other of pickups) {
        if (other === special) continue;
        expect(Math.abs(other.x - special.x) < 1, `${chunk.definition.id} 同车道混入其它拾取物`).toBe(
          false,
        );
      }
    }
    expect(first3dSpecial, '首个 3D chunk 应有道具').toBeDefined();
    expect(maxGap, '连续没有道具的 3D chunk 数').toBeLessThanOrEqual(3);
    expect(specialCount).toBeGreaterThanOrEqual(3);

    // 重新开始（reset）后同样可重放
    manager.reset();
    manager.sync([chunks3d[0] as ChunkRuntime]);
    expect(
      manager.pickups.some(
        (pickup) => pickup.kind === 'gem' || pickup.kind === 'shield' || pickup.kind === 'magnet',
      ),
    ).toBe(true);
  });

  it('相邻稀有道具不同种且至少间隔 specialMinGap（连续跑 3000m 全程检查，三种道具都出现）', () => {
    const spawner = new ChunkSpawner({ manifest: CHUNK_MANIFEST, seed: 20261213 });
    const manager = new PickupManager();
    const seen = new Map<number, Pickup>();
    for (let z = 0; z <= 3000; z += 5) {
      spawner.update(z);
      manager.sync(spawner.chunks, spawner.revision);
      for (const pickup of manager.pickups) {
        if (!isSpecialPickupKind(pickup.kind)) continue;
        if (!seen.has(pickup.chunkIndex)) seen.set(pickup.chunkIndex, pickup);
      }
    }
    const specials = [...seen.values()].sort((a, b) => a.z - b.z);
    expect(specials.length).toBeGreaterThan(5);
    for (let i = 1; i < specials.length; i += 1) {
      const prev = specials[i - 1];
      const curr = specials[i];
      if (prev === undefined || curr === undefined) continue;
      // 上一秒捡完一样的、下一秒又能捡到：相邻道具不会同种
      expect(curr.kind, `z=${curr.z.toFixed(1)} 与上一个道具（${prev.kind}）同种`).not.toBe(
        prev.kind,
      );
      // 至少间隔 specialMinGap（按 chunk 起点保守估算，实际 z 间距只会更大）
      expect(curr.z - prev.z, `z=${curr.z.toFixed(1)} 与上一个道具过近`).toBeGreaterThanOrEqual(
        CONFIG.pickups.specialMinGap - 1e-6,
      );
    }
    expect(new Set(specials.map((special) => special.kind)).size).toBe(3);
  });

  it('2D 单中道：稀有道具与金币 / 星星保持独立间距，单独出现在空地位置', () => {
    const { specialHeight, specialIsolation, lineCount } = CONFIG.pickups;
    let found = false;
    for (let index = 0; index < 40; index += 1) {
      const runtime = createChunkRuntime(chunkOf('2d', []), index, index * 40, 0);
      const pickups = generatePickups(runtime);
      const specials = pickups.filter(
        (p) => p.kind === 'gem' || p.kind === 'shield' || p.kind === 'magnet',
      );
      expect(pickups.filter((p) => p.kind === 'coin')).toHaveLength(lineCount);
      if (specials.length === 0) continue;
      found = true;
      const special = specials[0];
      if (special === undefined) continue;
      expect(special.x).toBeCloseTo(0, 9);
      expect(special.y).toBeCloseTo(specialHeight, 9);
      for (const other of pickups) {
        if (other === special) continue;
        expect(Math.abs(other.z - special.z)).toBeGreaterThanOrEqual(specialIsolation - 1e-6);
      }
    }
    expect(found).toBe(true);
  });

  it('高台台面只排金币；稀有道具不混在台面金币里，也不压在台面范围内', () => {
    const top = CONFIG.obstacle.highPlatform.topY;
    let found = false;
    for (let index = 0; index < 50; index += 1) {
      const runtime = createChunkRuntime(
        chunkOf('3d', [{ type: 'high_platform', lane: 1, z: 20, depth: 16 }]),
        index,
        index * 40,
        0,
      );
      const pickups = generatePickups(runtime);
      const above = pickups.filter((pickup) => pickup.y > top);
      expect(above.length).toBeGreaterThanOrEqual(5);
      expect(above.every((pickup) => pickup.kind === 'coin')).toBe(true);
      expect(above.every((pickup) => Math.abs(pickup.x - laneCenterAt(1)) < 1e-9)).toBe(true);

      const special = pickups.find(
        (pickup) =>
          pickup.kind === 'gem' || pickup.kind === 'shield' || pickup.kind === 'magnet',
      );
      if (special === undefined) continue;
      found = true;
      expect(special.y).toBeCloseTo(CONFIG.pickups.specialHeight, 9);
      // 不在高台所在车道的台面 / 落点区上方
      const onPlatformLane = Math.abs(special.x - laneCenterAt(1)) < 1;
      if (onPlatformLane) {
        expect(special.z < 20 - 8 - 0.8 || special.z > 20 + 8 + 0.8).toBe(true);
      }
    }
    expect(found).toBe(true);
  });

  it('磁铁：3D 吸附半径内的拾取物飞向玩家并被收集，计时结束后停止吸附', () => {
    const chunk = createChunkRuntime(chunkOf('3d', []), 0, 0, 0);
    const collected: Pickup[] = [];
    const manager = new PickupManager({ onCollect: (pickup) => collected.push(pickup) });
    manager.sync([chunk]);
    const coin = manager.pickups.find((pickup) => pickup.kind === 'coin');
    expect(coin).toBeDefined();
    if (coin === undefined) return;
    const originalZ = coin.z;
    // 玩家在拾取物后方 4m（半径内）；磁铁把金币拉过来，最终被收集
    const capsule = capsuleOf(coin.x, originalZ - 4);
    manager.activateMagnet(CONFIG.powerUps.magnetDuration);
    expect(manager.isMagnetActive).toBe(true);
    let pulled = false;
    for (let frame = 0; frame < 120 && !coin.collected; frame += 1) {
      manager.update(capsule, '3d', DT);
      if (coin.z < originalZ - 0.05) pulled = true;
    }
    expect(pulled).toBe(true);
    expect(coin.collected).toBe(true);
    expect(collected).toContain(coin);
    expect(manager.magnetRemaining).toBeLessThan(CONFIG.powerUps.magnetDuration);
  });

  it('磁铁只吸金币 / 星星：宝石 / 护盾 / 磁铁道具不会被吸走或自动收集', () => {
    const dt = DT;
    const kinds: readonly Pickup['kind'][] = ['gem', 'shield', 'magnet'];
    for (const kind of kinds) {
      let runtime: ReturnType<typeof createChunkRuntime> | undefined;
      let special: Pickup | undefined;
      for (let index = 0; index < 160 && special === undefined; index += 1) {
        const candidate = createChunkRuntime(chunkOf('3d', []), index, index * 40, 0);
        const found = generatePickups(candidate).find((pickup) => pickup.kind === kind);
        if (found !== undefined) {
          runtime = candidate;
          special = found;
        }
      }
      expect(runtime, `找不到 ${kind} 道具`).toBeDefined();
      expect(special, `找不到 ${kind} 道具`).toBeDefined();
      if (runtime === undefined || special === undefined) continue;
      const manager = new PickupManager();
      manager.sync([runtime]);
      const target = manager.pickups.find((pickup) => pickup.id === special.id);
      expect(target).toBeDefined();
      if (target === undefined) continue;
      const origin = { x: target.x, y: target.y, z: target.z };
      manager.activateMagnet(2);
      // 玩家在道具后方 3m（磁铁 7m 半径内、但普通拾取范围外）
      const capsule = capsuleOf(origin.x, origin.z - 3);
      for (let frame = 0; frame < 40; frame += 1) manager.update(capsule, '3d', dt);
      expect(manager.isMagnetActive).toBe(true);
      expect(target.collected, kind).toBe(false);
      expect(target.x).toBeCloseTo(origin.x, 9);
      expect(target.y).toBeCloseTo(origin.y, 9);
      expect(target.z).toBeCloseTo(origin.z, 9);
    }
  });

  it('磁铁：把相邻车道的拾取物横向拉向玩家；2D 下同样生效；超时 / 重开失效', () => {
    const chunk = createChunkRuntime(chunkOf('3d', []), 1, 0, 0);
    const manager = new PickupManager();
    manager.sync([chunk]);
    const side = manager.pickups.find((pickup) => Math.abs(pickup.x) > 0.1);
    expect(side).toBeDefined();
    if (side === undefined) return;
    const startX = side.x;
    const capsule = capsuleOf(0, side.z - 3);
    manager.activateMagnet(0.2);
    manager.update(capsule, '3d', DT);
    expect(Math.abs(side.x)).toBeLessThan(Math.abs(startX));

    // 超过持续时间后倒计时归零，不再吸附远处拾取物
    const second = new PickupManager();
    second.sync([chunk]);
    const far = second.pickups.find((pickup) => pickup.kind === 'coin');
    expect(far).toBeDefined();
    if (far === undefined) return;
    const beforeZ = far.z;
    second.activateMagnet(0.1);
    const farCapsule = capsuleOf(far.x, far.z - 6);
    for (let frame = 0; frame < 12; frame += 1) second.update(farCapsule, '3d', DT);
    expect(second.isMagnetActive).toBe(false);
    const stoppedZ = far.z;
    for (let frame = 0; frame < 12; frame += 1) second.update(farCapsule, '3d', DT);
    expect(far.z).toBe(stoppedZ);
    expect(far.z).toBeLessThanOrEqual(beforeZ);
    second.activateMagnet(2);
    expect(second.isMagnetActive).toBe(true);
    second.reset();
    expect(second.isMagnetActive).toBe(false);

    // 2D：投影到中道的玩家也能吸附
    const manager2d = new PickupManager();
    manager2d.sync([chunk]);
    const target = manager2d.pickups.find((pickup) => pickup.kind === 'coin');
    expect(target).toBeDefined();
    if (target === undefined) return;
    const before = target.z;
    manager2d.activateMagnet(2);
    manager2d.update(capsuleOf(0, target.z - 4), '2d', DT);
    expect(target.z).toBeLessThan(before);
  });
});

describe('护盾（免伤道具）', () => {
  /** 轻障碍（z=4）、实体+危险立柱（z=10）、致命障碍（z=30） */
  function shieldWorld(): CollisionWorld {
    const light = createAabb(0, 4, 2, 1.7, 0.4, 0);
    const pillar = createAabb(0, 10, 1, 4.5, 1, 0);
    const lethal = createAabb(0, 30, 1, 1.8, 0.4, 0);
    return flatWorld({
      solids: [pillar],
      hazards: [light, pillar],
      lethalHazards: [lethal],
    });
  }

  it('护盾期间轻障碍不触发受击；撞上实体立柱时消耗护盾并免死，之后脱离并继续前进', () => {
    const run = new RunManager();
    let stumbles = 0;
    let breaks = 0;
    const player = new PlayerController(run, {
      onStumble: () => {
        stumbles += 1;
      },
      onShieldBreak: () => {
        breaks += 1;
      },
    });
    player.grantShield();
    expect(player.hasShield).toBe(true);
    const world = shieldWorld();
    let passedPillar = false;
    for (let frame = 0; frame < 500 && !player.isDead; frame += 1) {
      stepPlayer(player, run, world);
      if (player.z > 12) passedPillar = true;
    }
    expect(passedPillar).toBe(true);
    expect(stumbles).toBe(0);
    expect(breaks).toBe(1);
    expect(player.hasShield).toBe(false);
    // 第二枚致命障碍在无敌 / 穿透期之后，护盾已破 → 撞上即失败
    expect(player.isDead).toBe(true);
    expect(player.deadReason).toBe('hitObstacle');
  });

  it('护盾可挡下导弹（hitProjectile）并破碎免死；无护盾时仍被导弹击中失败', () => {
    const missile = createAabb(0, 5, 0.44, 0.45, 1.6, 0.42);
    const world = flatWorld({ projectileHazards: [missile] });
    const runA = new RunManager();
    let breaks = 0;
    const shielded = new PlayerController(runA, {
      onShieldBreak: () => {
        breaks += 1;
      },
    });
    shielded.grantShield();
    for (let frame = 0; frame < 120 && !shielded.isDead; frame += 1) {
      stepPlayer(shielded, runA, world);
      if (shielded.z > 8) break;
    }
    expect(shielded.isDead).toBe(false);
    expect(breaks).toBe(1);
    expect(shielded.hasShield).toBe(false);
    expect(shielded.z).toBeGreaterThan(6);

    const runB = new RunManager();
    const bare = new PlayerController(runB);
    for (let frame = 0; frame < 120 && !bare.isDead; frame += 1) {
      stepPlayer(bare, runB, world);
    }
    expect(bare.isDead).toBe(true);
    expect(bare.deadReason).toBe('hitProjectile');
  });

  it('护盾不会随时间失效：长时间奔跑后仍生效，直到撞上致命障碍才破碎免死', () => {
    const run = new RunManager();
    const player = new PlayerController(run);
    player.grantShield();
    const flat = flatWorld();
    // 跑 15 秒（远超旧版 8 秒持续时间）护盾仍在
    for (let frame = 0; frame < 900; frame += 1) stepPlayer(player, run, flat);
    expect(player.hasShield).toBe(true);
    expect(player.shieldRemaining).toBe(Number.POSITIVE_INFINITY);

    const run2 = new RunManager();
    let breaks = 0;
    const late = new PlayerController(run2, {
      onShieldBreak: () => {
        breaks += 1;
      },
    });
    late.grantShield();
    const lethal = createAabb(0, 10, 1, 1.8, 0.4, 0);
    const world = flatWorld({ lethalHazards: [lethal] });
    for (let frame = 0; frame < 200 && !late.isDead; frame += 1) {
      stepPlayer(late, run2, world);
    }
    expect(breaks).toBe(1);
    expect(late.hasShield).toBe(false);
  });

  it('重置后护盾 / 无敌状态清空', () => {
    const run = new RunManager();
    const player = new PlayerController(run);
    player.grantShield();
    expect(player.hasShield).toBe(true);
    player.reset();
    expect(player.hasShield).toBe(false);
    expect(player.shieldRemaining).toBe(0);
    expect(player.invulnerableRemaining).toBe(0);
  });
});

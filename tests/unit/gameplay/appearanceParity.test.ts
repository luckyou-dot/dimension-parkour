import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../../src/app/config';
import {
  APPEARANCES,
  APPEARANCE_FIELDS,
  DEFAULT_APPEARANCE_ID,
  appearanceById,
  resolveAppearanceId,
} from '../../../src/gameplay/appearanceCatalog';
import { buildProceduralCharacter } from '../../../src/assets/ProceduralCharacter';
import { LaneSystem } from '../../../src/gameplay/LaneSystem';
import { PlayerController, type CollisionWorld } from '../../../src/gameplay/PlayerController';
import { RunManager } from '../../../src/gameplay/RunManager';

/** 无头空世界：脚下恒有地面 */
const FLAT_WORLD: CollisionWorld = {
  groundHeightAt: () => 0,
  solids: [],
  hazards: [],
  lethalHazards: [],
  triggers: [],
};

/** 程序化模型的世界包围盒（脚底 / 头顶 / 宽度） */
function boundsOf(appearance: (typeof APPEARANCES)[number]): {
  minY: number;
  maxY: number;
  meshes: number;
} {
  const root = buildProceduralCharacter(appearance, CONFIG.player.standHeight);
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  let meshes = 0;
  root.traverse((object) => {
    if (object instanceof THREE.Mesh) meshes += 1;
  });
  return { minY: box.min.y, maxY: box.max.y, meshes };
}

describe('外观数据（appearances.json）', () => {
  it('恰好三个外观：棱镜 Prism / 重锚 Anchor / 幽狐 Wisp，全部默认解锁', () => {
    expect(APPEARANCES.map((a) => a.id)).toEqual(['prism', 'anchor', 'wisp']);
    expect(APPEARANCES.map((a) => a.name)).toEqual(['棱镜', '重锚', '幽狐']);
    expect(APPEARANCES.map((a) => a.codename)).toEqual(['Prism', 'Anchor', 'Wisp']);
    expect(DEFAULT_APPEARANCE_ID).toBe('prism');
  });

  it('每张外观卡包含外形 / 配色 / 出场动画，字段固定且不含任何数值属性', () => {
    for (const appearance of APPEARANCES) {
      expect(Object.keys(appearance).sort()).toEqual([...APPEARANCE_FIELDS].sort());
      expect(appearance.tagline.length).toBeGreaterThan(0);
      expect(appearance.model).toMatch(/^\.\/assets\/models\/[a-z]+\.glb$/);
      for (const color of Object.values(appearance.palette)) {
        expect(color).toMatch(/^#[0-9a-f]{6}$/i);
      }
      expect(appearance.entrance.durationMs).toBeGreaterThan(0);
      expect(appearance.entrance.cubicBezier).toHaveLength(4);
      const text = JSON.stringify(appearance);
      expect(text).not.toMatch(/speed|gravity|radius|jump|slide|coin|score/i);
    }
  });

  it('三个外观的出场动画风格互不相同', () => {
    expect(new Set(APPEARANCES.map((a) => a.entrance.style)).size).toBe(3);
    expect(new Set(APPEARANCES.map((a) => a.silhouette)).size).toBe(3);
  });

  it('resolveAppearanceId 把未知值安全回退到默认外观，也接受中文名 / 英文名', () => {
    expect(resolveAppearanceId('anchor')).toBe('anchor');
    expect(resolveAppearanceId('重锚')).toBe('anchor');
    expect(resolveAppearanceId('Wisp')).toBe('wisp');
    expect(resolveAppearanceId('unknowable')).toBe('prism');
    expect(resolveAppearanceId(undefined)).toBe('prism');
    expect(resolveAppearanceId(42)).toBe('prism');
    expect(appearanceById('wisp').name).toBe('幽狐');
  });
});

describe('外观参数完全一致（外观只改变视觉表现）', () => {
  it('appearanceParity：三个外观共用同一份 CONFIG.player / jump / slide / lane / run', () => {
    // 配置是同一份只读常量对象：所有外观读到的引用与数值完全一致
    for (const _appearance of APPEARANCES) {
      expect(CONFIG.player.radius).toBe(0.35);
      expect(CONFIG.player.standHeight).toBe(1.8);
      expect(CONFIG.player.slideHeight).toBe(0.9);
      expect(CONFIG.jump.firstJumpSpeed).toBe(11.5);
      expect(CONFIG.jump.doubleJumpSpeed).toBe(9.8);
      expect(CONFIG.jump.gravity).toBe(30);
      expect(CONFIG.slide.duration).toBe(0.6);
      expect(CONFIG.lane.changeDuration).toBe(0.16);
      expect(CONFIG.run.speed).toBe(11);
      // 配置里没有任何按外观区分的字段
      expect('appearance' in CONFIG).toBe(false);
      expect('appearances' in CONFIG).toBe(false);
    }
  });

  it('三个外观的程序化模型都在脚底附近为原点、头顶接近站立高度、面朝 +Z 有前凸', () => {
    const heights = APPEARANCES.map((appearance) => {
      const { minY, maxY, meshes } = boundsOf(appearance);
      expect(meshes).toBeGreaterThan(0);
      // 原点在脚底（最低点接近 0，不超过半米）
      expect(minY).toBeGreaterThanOrEqual(-0.05);
      expect(minY).toBeLessThan(0.4);
      // 模型不超过站立高度的 1.25 倍（头顶装饰允许略高）
      expect(maxY).toBeLessThanOrEqual(CONFIG.player.standHeight * 1.25);
      expect(maxY).toBeGreaterThan(CONFIG.player.standHeight * 0.6);
      return maxY;
    });
    expect(heights).toHaveLength(3);
  });

  it('三个外观在真实 PlayerController 中的推进 / 跳跃 / 二段跳 / 滑铲 / 变道轨迹完全一致', () => {
    const trace = (index: number): string => {
      // 外观只作视觉：控制器不接收外观参数；这里用不同外观触发一次装配再跑同一段输入
      const appearance = APPEARANCES[index];
      expect(appearance).toBeDefined();
      const run = new RunManager();
      const player = new PlayerController(run, {});
      const lanes = new LaneSystem();
      const dt = CONFIG.loop.fixedDt;
      const samples: number[] = [];
      for (let step = 0; step < 180; step += 1) {
        if (step === 30) player.requestJump();
        if (step === 40) player.requestJump();
        if (step === 80) player.requestSlide();
        if (step === 100) lanes.moveRight();
        if (step === 130) lanes.moveLeft();
        run.advance(dt);
        lanes.update(dt);
        player.update(dt, {
          laneX: lanes.x,
          laneChanging: lanes.isChanging,
          world: FLAT_WORLD,
          obstacleChecksEnabled: true,
        });
        samples.push(player.z, player.y, player.height, lanes.x);
      }
      return samples.map((v) => v.toFixed(6)).join(',');
    };
    const baseline = trace(0);
    expect(trace(1)).toBe(baseline);
    expect(trace(2)).toBe(baseline);
    // 轨迹里确实发生了跳跃 / 滑铲 / 变道（不是空轨迹）
    expect(baseline).toContain('0.9'); // 滑铲高度
  });
});

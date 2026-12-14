import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/app/config';
import { laneCenterAt } from '../../src/gameplay/LaneSystem';
import { missileBand } from '../../src/gameplay/projectiles/Missile';
import {
  ProjectileSpawner,
  resolveLaunch,
  type Projectile,
} from '../../src/gameplay/projectiles/ProjectileSpawner';
import { PickupView } from '../../src/render/PickupView';
import { ProjectileView } from '../../src/render/ProjectileView';

const LAUNCH = resolveLaunch(CONFIG.run.speed, 0.5) as NonNullable<
  ReturnType<typeof resolveLaunch>
>;

function isMesh(node: THREE.Object3D): node is THREE.Mesh {
  return node instanceof THREE.Mesh;
}

/** 自身与到 root 为止的祖先都可见的网格 */
function visibleMeshes(root: THREE.Object3D): THREE.Mesh[] {
  const result: THREE.Mesh[] = [];
  root.traverse((node) => {
    if (!isMesh(node)) return;
    let current: THREE.Object3D | null = node;
    while (current !== null && current !== root) {
      if (!current.visible) return;
      current = current.parent;
    }
    result.push(node);
  });
  return result;
}

function hasOutline(mesh: THREE.Mesh): boolean {
  return mesh.children.some((child) => child instanceof THREE.LineSegments);
}

interface Rig {
  readonly spawner: ProjectileSpawner;
  readonly scene: THREE.Scene;
  /** 视图根节点：每个槽位依次是 弹体组 / 冲击波 / 轨迹带 / 落点圈 / 2D 轨迹带 / 2D 落点 */
  readonly root: THREE.Object3D;
  update(view2d: boolean): void;
}

function rigOf(kind?: 'missile_low' | 'missile_high' | 'meteor', lane = 1): Rig {
  const spawner = new ProjectileSpawner();
  if (kind !== undefined) expect(spawner.spawn(kind, lane, LAUNCH, 0, 13.2)).not.toBeNull();
  const scene = new THREE.Scene();
  const view = new ProjectileView(scene, []);
  const root = scene.children[0];
  if (root === undefined) throw new Error('ProjectileView 没有挂到场景上');
  return {
    spawner,
    scene,
    root,
    update: (view2d) =>
      view.update(spawner.slots, { view2d, centerline: () => 0, slopeAt: () => 0, time: 0.3 }),
  };
}

describe('飞行物外观', () => {
  it('空闲槽位不画任何东西', () => {
    const rig = rigOf();
    rig.update(false);
    expect(visibleMeshes(rig.root)).toHaveLength(0);
  });

  it('3D：按车道摆放，导弹有贴地轨迹带、陨石有落点圈；不显示 2D 代理', () => {
    const missile = rigOf('missile_low', 0);
    missile.update(false);
    expect(missile.root.children[0]?.position.x).toBe(laneCenterAt(0));
    const in3d = visibleMeshes(missile.root);
    expect(in3d.some((mesh) => mesh.userData.part === 'proxy')).toBe(false);
    // 轨迹带：贴地、从弹体延伸到会合点之后
    const strip = missile.root.children[2];
    expect(strip?.visible).toBe(true);
    const positions = (strip as THREE.Mesh).geometry.getAttribute('position');
    const first = positions.getX(0);
    const last = positions.getX(positions.count - 1);
    // 顶点存在 Float32Array 里：贴地高度按 float32 精度比较
    expect(positions.getY(0)).toBeCloseTo(0.03, 6);
    expect(Math.min(first, last)).toBeCloseTo(
      laneCenterAt(0) - (CONFIG.projectiles.missile.radius + CONFIG.player.radius),
      6,
    );
    expect(Math.max(first, last)).toBeCloseTo(
      laneCenterAt(0) + (CONFIG.projectiles.missile.radius + CONFIG.player.radius),
      6,
    );

    const meteor = rigOf('meteor', 2);
    meteor.update(false);
    expect(meteor.root.children[0]?.position.x).toBe(laneCenterAt(2));
    expect(meteor.root.children[2]?.visible).toBe(false);
    expect(meteor.root.children[3]?.visible).toBe(true);
    expect(meteor.root.children[4]?.visible).toBe(false);
    expect(meteor.root.children[5]?.visible).toBe(false);
  });

  it('2D：飞行物收拢到中道，预警换成切片内侧面的代理（带白色描边）', () => {
    for (const kind of ['missile_low', 'missile_high', 'meteor'] as const) {
      const rig = rigOf(kind, 0);
      rig.update(true);
      // 弹体 / 陨石画在中道（碰撞盒在 2D 下也投影到中道）
      expect(rig.root.children[0]?.position.x, kind).toBe(0);
      // 3D 预警（轨迹带 / 落点圈）隐藏
      expect(rig.root.children[2]?.visible, kind).toBe(false);
      expect(rig.root.children[3]?.visible, kind).toBe(false);
      const proxies = visibleMeshes(rig.root).filter((mesh) => mesh.userData.part === 'proxy');
      expect(proxies.length, kind).toBeGreaterThan(0);
      for (const proxy of proxies) {
        expect(hasOutline(proxy), `${kind} 的 2D 代理缺白色描边`).toBe(true);
        expect(proxy.position.x).toBeCloseTo(CONFIG.world.sliceHalfWidth - 0.05, 9);
      }
    }
  });

  it('尾翼高度 = 判定盒高度：低空 0.6m、高空 1.3m', () => {
    for (const kind of ['missile_low', 'missile_high'] as const) {
      const rig = rigOf(kind, 1);
      rig.update(false);
      const missile = rig.root.children[0]?.children[0];
      const fin = missile?.children[2];
      expect(fin?.scale.y, kind).toBe(missileBand(kind).height);
    }
  });

  it('陨石落地后：岩块隐藏，显示与判定盒同尺寸的冲击波', () => {
    const rig = rigOf('meteor', 1);
    const meteor = rig.spawner.slots[0] as Projectile;
    meteor.phase = 'impact';
    meteor.z = meteor.meetZ;
    rig.update(false);
    expect(rig.root.children[0]?.visible).toBe(false);
    const shock = rig.root.children[1];
    const { radius, shockHeight } = CONFIG.projectiles.meteor;
    expect(shock?.visible).toBe(true);
    expect(shock?.scale.x).toBe(radius * 2);
    expect(shock?.scale.y).toBe(shockHeight);
    expect(shock?.scale.z).toBe(radius * 2);
    expect(shock?.position.z).toBe(meteor.meetZ);
  });
});

describe('拾取物外观', () => {
  it('实例数量 = 未收集的金币 / 星星数；收集后不再绘制', () => {
    const scene = new THREE.Scene();
    const view = new PickupView(scene, []);
    const pickups = [
      { id: 0, kind: 'coin' as const, x: 0, y: 0.9, z: 5, chunkIndex: 0, collected: false },
      { id: 1, kind: 'coin' as const, x: 2.5, y: 0.9, z: 7, chunkIndex: 0, collected: false },
      { id: 2, kind: 'star' as const, x: 0, y: 2.2, z: 20, chunkIndex: 0, collected: false },
    ];
    view.update(pickups, () => 0, 0);
    const [coins, stars] = scene.children as THREE.InstancedMesh[];
    expect(coins?.count).toBe(2);
    expect(stars?.count).toBe(1);

    const second = pickups[1];
    if (second !== undefined) second.collected = true;
    view.update(pickups, () => 0, 0);
    expect(coins?.count).toBe(1);
    expect(stars?.count).toBe(1);
  });
});

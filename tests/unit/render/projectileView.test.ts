import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../../src/app/config';
import { laneCenterAt } from '../../../src/gameplay/LaneSystem';
import { missileBand } from '../../../src/gameplay/projectiles/Missile';
import {
  ProjectileSpawner,
  resolveLaunch,
  type Projectile,
} from '../../../src/gameplay/projectiles/ProjectileSpawner';
import { PickupView } from '../../../src/render/PickupView';
import { ProjectileView } from '../../../src/render/ProjectileView';

const LAUNCH = resolveLaunch(CONFIG.run.speed, 0.5) as NonNullable<
  ReturnType<typeof resolveLaunch>
>;

function isMesh(node: THREE.Object3D): node is THREE.Mesh {
  return node instanceof THREE.Mesh;
}

/** 自身与到 root 为止的所有祖先都可见的网格（含自身隐藏的情况） */
function visibleMeshes(root: THREE.Object3D): THREE.Mesh[] {
  const result: THREE.Mesh[] = [];
  root.traverse((node) => {
    if (!isMesh(node)) return;
    // 自身与到 root 为止的所有祖先都可见才绘制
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

function rigOf(kind?: 'missile_low' | 'missile_high' | 'meteor', lane = 1, playerZ = 0): Rig {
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
      view.update(spawner.slots, {
        view2d,
        centerline: () => 0,
        slopeAt: () => 0,
        time: 0.3,
        playerZ,
      }),
  };
}

describe('飞行物外观', () => {
  it('空闲槽位不画任何东西', () => {
    const rig = rigOf();
    rig.update(false);
    expect(visibleMeshes(rig.root)).toHaveLength(0);
  });

  it('3D：按车道摆放，导弹有与弹体同高的激光射线、陨石有落点圈；不显示 2D 代理', () => {
    const missile = rigOf('missile_low', 0);
    missile.update(false);
    expect(missile.root.children[0]?.position.x).toBe(laneCenterAt(0));
    const in3d = visibleMeshes(missile.root);
    expect(in3d.some((mesh) => mesh.userData.part === 'proxy')).toBe(false);
    // 导弹激光射线：与弹体中心同高（低空 lowBottom + lowHeight/2），沿导弹所在车道延伸到会合点
    const strip = missile.root.children[2];
    expect(strip?.visible).toBe(true);
    const band = (strip as THREE.Mesh).geometry.getAttribute('position');
    const centerY = CONFIG.projectiles.missile.lowBottom + CONFIG.projectiles.missile.lowHeight / 2;
    for (let i = 0; i < band.count; i += 1) {
      expect(band.getY(i), '3D 轨迹带高度应等于弹体中心').toBeCloseTo(centerY, 5);
    }
    // 全程留在导弹所在车道（lane 0 中心 ± 半宽）：不追踪角色左右
    const halfSpan = CONFIG.projectiles.missile.radius + CONFIG.player.radius;
    expect(band.getX(0)).toBeCloseTo(laneCenterAt(0) - halfSpan, 5);
    expect(band.getX(1)).toBeCloseTo(laneCenterAt(0) + halfSpan, 5);
    expect(band.getX(band.count - 2)).toBeCloseTo(laneCenterAt(0) - halfSpan, 5);
    expect(band.getX(band.count - 1)).toBeCloseTo(laneCenterAt(0) + halfSpan, 5);
    // 激光红线（ray）与亮芯（rayBand）同高
    const ray = strip?.children.find((child) => child instanceof THREE.Line);
    expect(ray).toBeDefined();
    const rayPositions = (ray as THREE.Line).geometry.getAttribute('position');
    expect(rayPositions.count).toBeGreaterThan(1);
    for (let i = 0; i < rayPositions.count; i += 1) {
      expect(rayPositions.getY(i)).toBeCloseTo(centerY + 0.02, 5);
    }
    const rayBand = strip?.children.find(
      (child) => child instanceof THREE.Mesh && child.userData.part === 'ray',
    );
    expect(rayBand).toBeDefined();
    const corePositions = (rayBand as THREE.Mesh).geometry.getAttribute('position');
    for (let i = 0; i < corePositions.count; i += 1) {
      expect(corePositions.getY(i)).toBeCloseTo(centerY + 0.02, 5);
    }

    const meteor = rigOf('meteor', 2);
    meteor.update(false);
    expect(meteor.root.children[0]?.position.x).toBe(laneCenterAt(2));
    expect(meteor.root.children[2]?.visible).toBe(false);
    expect(meteor.root.children[3]?.visible).toBe(true);
    expect(meteor.root.children[4]?.visible).toBe(false);
  });

  it('2D：收拢中道，代理带白色描边；导弹有一条与本体同高的独立红线一路射到角色身上', () => {
    for (const kind of ['missile_low', 'missile_high', 'meteor'] as const) {
      const rig = rigOf(kind, 0, 0);
      rig.update(true);
      // 弹体 / 陨石画在中道（碰撞盒在 2D 下也投影到中道）
      expect(rig.root.children[0]?.position.x, kind).toBe(0);
      // 3D 预警（轨迹带 / 落点圈）隐藏
      expect(rig.root.children[2]?.visible, kind).toBe(false);
      expect(rig.root.children[3]?.visible, kind).toBe(false);
      const proxies = visibleMeshes(rig.root).filter(
        (mesh) =>
          mesh.userData.part === 'proxy' &&
          (mesh.parent === rig.root || mesh.parent?.userData.part === 'proxy'),
      );
      expect(proxies.length, kind).toBeGreaterThan(0);
      for (const proxy of proxies) {
        if (proxy.userData.part === 'proxy' && proxy.parent === rig.root) {
          expect(hasOutline(proxy), `${kind} 的 2D 代理缺白色描边`).toBe(true);
          expect(proxy.position.x).toBeCloseTo(CONFIG.world.sliceHalfWidth - 0.05, 9);
        }
      }
      // 2D 独立红线 + 红点：导弹有、陨石没有（root.children: 0 group / 1 shock / 2 strip /
      // 3 ring / 4 proxyBand / 5 proxyRay / 6 proxyDot / 7 proxyLanding）
      const ray = rig.root.children[5] as THREE.Mesh;
      const dot = rig.root.children[6] as THREE.Mesh;
      const centerY =
        kind === 'missile_high'
          ? CONFIG.projectiles.missile.highBottom + CONFIG.projectiles.missile.highHeight / 2
          : CONFIG.projectiles.missile.lowBottom + CONFIG.projectiles.missile.lowHeight / 2;
      if (kind === 'meteor') {
        expect(ray.visible, kind).toBe(false);
        expect(dot.visible, kind).toBe(false);
      } else {
        expect(ray.visible, kind).toBe(true);
        expect(ray.position.y, `${kind} 2D 红线高度应等于弹体中心`).toBeCloseTo(centerY, 5);
        // 射线一路射到角色（playerZ = 0）：长度 = 0 − z（负 = 朝玩家方向），末端在角色 z
        const z = rig.spawner.slots[0]?.z ?? 0;
        expect(ray.scale.x, kind).toBeCloseTo(-z, 4);
        expect(ray.position.z, kind).toBeCloseTo(z / 2, 4);
        // 红点：落在角色身上（playerZ = 0）、高度同弹体中心
        expect(dot.visible, kind).toBe(true);
        expect(dot.position.y, `${kind} 2D 红点高度应等于弹体中心`).toBeCloseTo(centerY, 5);
        expect(dot.position.z, kind).toBeCloseTo(0, 5);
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

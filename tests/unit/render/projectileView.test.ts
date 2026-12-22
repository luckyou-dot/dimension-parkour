import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../../src/app/config';
import { laneCenterAt } from '../../../src/gameplay/LaneSystem';
import { missileBand } from '../../../src/gameplay/projectiles/Missile';
import {
  PROJECTILE_KINDS,
  ProjectileSpawner,
  resolveLaunch,
  type Projectile,
  type ProjectileKind,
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
  /** 视图根节点：每个槽位依次是 弹体组 / 3D 轨迹带 / 2D 轨迹带 / 2D 红线 / 2D 准星 / 会合点红点 / 2D 流动箭头 */
  readonly root: THREE.Object3D;
  update(view2d: boolean): void;
}

/** 某种导弹的弹体中心高度（= 判定盒中心 = 3D / 2D 射线与准星高度） */
function centerYOf(kind: ProjectileKind): number {
  const band = missileBand(kind);
  return band.bottom + band.height / 2;
}

const ALL_KINDS = ['missile_slide', 'missile_run', 'missile_jump'] as const satisfies readonly ProjectileKind[];

function rigOf(kind?: ProjectileKind, lane = 1, playerZ = 0): Rig {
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

  it('3D：按车道摆放，导弹有与弹体同高的激光射线；不显示 2D 代理', () => {
    const missile = rigOf('missile_run', 0);
    missile.update(false);
    expect(missile.root.children[0]?.position.x).toBe(laneCenterAt(0));
    const in3d = visibleMeshes(missile.root);
    expect(in3d.some((mesh) => mesh.userData.part === 'proxy')).toBe(false);
    // 导弹激光射线：与弹体中心同高（正常奔跑高度 1.25 + 0.45/2 = 1.475m），沿导弹所在车道延伸到会合点
    const strip = missile.root.children[1];
    expect(strip?.visible).toBe(true);
    const band = (strip as THREE.Mesh).geometry.getAttribute('position');
    const centerY = centerYOf('missile_run');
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
    // 只保留导弹槽位（陨石已移除）：每个槽位 7 个根子节点，无冲击波 / 落点圈
    expect(missile.root.children).toHaveLength(CONFIG.projectiles.poolSize * 7);
  });

  it('2D：收拢中道，代理带白色描边；导弹有一条与本体同高的独立红线一路射到角色身上（三种高度）', () => {
    for (const kind of ALL_KINDS) {
      const rig = rigOf(kind, 0, 0);
      rig.update(true);
      // 弹体画在中道（碰撞盒在 2D 下也投影到中道）
      expect(rig.root.children[0]?.position.x, kind).toBe(0);
      // 3D 预警（轨迹带）隐藏
      expect(rig.root.children[1]?.visible, kind).toBe(false);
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
      // root.children: 0 group / 1 strip / 2 proxyBand / 3 proxyRay / 4 proxyDot / 5 dot / 6 proxyFlow
      const ray = rig.root.children[3] as THREE.Mesh;
      const dot = rig.root.children[4] as THREE.Mesh;
      const centerY = centerYOf(kind);
      expect(ray.visible, kind).toBe(true);
      expect(ray.position.y, `${kind} 2D 红线高度应等于弹体中心`).toBeCloseTo(centerY, 5);
      // 射线一路射到角色（playerZ = 0）：长度 = 0 − z（负 = 朝玩家方向），末端在角色 z
      const z = rig.spawner.slots[0]?.z ?? 0;
      expect(ray.scale.x, kind).toBeCloseTo(-z, 4);
      expect(ray.position.z, kind).toBeCloseTo(z / 2, 4);
      // 准星：落在角色身上（playerZ = 0）、高度同弹体中心
      expect(dot.visible, kind).toBe(true);
      expect(dot.position.y, `${kind} 2D 准星高度应等于弹体中心`).toBeCloseTo(centerY, 5);
      expect(dot.position.z, kind).toBeCloseTo(0, 5);
    }
  });

  it('陨石已移除：飞行物类型只剩三种高度的导弹（滑铲 / 正常奔跑 / 第一次跳跃）', () => {
    expect([...PROJECTILE_KINDS]).toEqual(['missile_slide', 'missile_run', 'missile_jump']);
    expect('meteor' in CONFIG.projectiles).toBe(false);
    expect('meteor' in CONFIG.projectiles.clearance).toBe(false);
    // 三种高度的弹体中心依次抬高：滑铲高度 < 奔跑高度 < 第一次跳跃高度
    expect(centerYOf('missile_slide')).toBeLessThan(centerYOf('missile_run'));
    expect(centerYOf('missile_run')).toBeLessThan(centerYOf('missile_jump'));
  });

  it('3D 导弹预瞄：细激光越过会合点朝玩家侧延伸；会合点是地面靶心（内环随进度锁定）+ 垂直定位光线 + 贴地警示车道', () => {
    const rig = rigOf('missile_run', 0);
    const slot = rig.spawner.slots[0] as Projectile;
    rig.update(false);
    const strip = rig.root.children[1] as THREE.Mesh;
    const band = strip.geometry.getAttribute('position');
    const meetZ = slot.meetZ;
    let minZ = Number.POSITIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < band.count; i += 1) {
      const z = band.getZ(i);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
    // 修复前射线止于 meetZ + 1.5（会合点前方 1.5m 就断了），红点悬空对不上；现在应越过会合点朝玩家侧延伸
    expect(minZ, '警示带应越过会合点继续朝玩家侧延伸').toBeLessThan(meetZ - 1);
    expect(maxZ).toBeGreaterThan(meetZ);
    const runBand = missileBand('missile_run');
    const centerY = runBand.bottom + runBand.height / 2;
    // 细激光：白金亮芯很窄（半宽 0.035m，总宽 0.07m），红晕略宽，不再是一整条宽纸带
    const rayBand = strip.children.find(
      (c) => c instanceof THREE.Mesh && c.userData.part === 'ray',
    ) as THREE.Mesh;
    const core = rayBand.geometry.getAttribute('position') as THREE.BufferAttribute;
    const coreLeft = core.getX(0);
    const coreRight = core.getX(1);
    expect(coreRight - coreLeft).toBeCloseTo(0.07, 4);
    const laserGlow = strip.children.find(
      (c) => c instanceof THREE.Mesh && c.userData.part === 'laserGlow',
    ) as THREE.Mesh | undefined;
    expect(laserGlow).toBeDefined();
    // 会合点目标组：地面分段准星外环 + 内环（随进度扩张 = 锁定）+ 垂直定位光线
    const gate = strip.children.find((c) => c.userData.part === 'warnGate') as THREE.Group | undefined;
    expect(gate).toBeDefined();
    expect(gate?.position.z).toBeCloseTo(meetZ, 5);
    const targetOuter = gate?.children.find((c) => c.userData.part === 'warnTargetOuter') as THREE.Mesh;
    const reticleOuter = gate?.children.find((c) => c.userData.part === 'warnReticleOuter') as THREE.Mesh;
    const reticleInner = gate?.children.find((c) => c.userData.part === 'warnReticleInner') as THREE.Mesh;
    const dropLine = gate?.children.find((c) => c.userData.part === 'warnDrop') as THREE.Mesh;
    expect(targetOuter).toBeDefined();
    expect(reticleOuter).toBeDefined();
    expect(reticleInner).toBeDefined();
    expect(dropLine).toBeDefined();
    expect(targetOuter.position.x).toBeCloseTo(laneCenterAt(0), 5);
    expect(reticleOuter.position.x).toBeCloseTo(laneCenterAt(0), 5);
    // 面向相机的锁定向环在激光端点高度（不再是一个压扁的地面贴花 / 悬空方框）
    expect(reticleOuter.position.y).toBeCloseTo(centerY, 4);
    expect(reticleInner.position.y).toBeCloseTo(centerY, 4);
    expect(dropLine.position.x).toBeCloseTo(laneCenterAt(0), 5);
    // 垂直定位光线从地面升到空中激光端点
    expect(dropLine.scale.y).toBeCloseTo(centerY - 0.05, 4);
    // 贴地警示车道：贴地（y 低于弹体中心）、z 范围从角色脚下（< 0）延伸到会合点靶心
    const lane = strip.children.find(
      (c) => c instanceof THREE.Mesh && c.userData.part === 'warnLane',
    ) as THREE.Mesh;
    expect(lane).toBeDefined();
    const lanePos = lane.geometry.getAttribute('position');
    let laneMinY = Number.POSITIVE_INFINITY;
    let laneMinZ = Number.POSITIVE_INFINITY;
    let laneMaxZ = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < lanePos.count; i += 1) {
      laneMinY = Math.min(laneMinY, lanePos.getY(i));
      laneMinZ = Math.min(laneMinZ, lanePos.getZ(i));
      laneMaxZ = Math.max(laneMaxZ, lanePos.getZ(i));
    }
    expect(laneMinY).toBeGreaterThan(0);
    expect(laneMinY).toBeLessThan(centerY - 0.5);
    expect(laneMinZ).toBeLessThan(0);
    expect(laneMaxZ).toBeGreaterThan(meetZ);
    // 旧方案的悬空方框 / 浮动菱形警示标已移除（3D 预瞄只保留薄雾 + 细激光 + 地面靶心）
    expect(strip.children.some((c) => c.userData.part === 'warnMarker')).toBe(false);
    // 内环随预警进度扩张（0.12 → ~0.8），从很小长到接近外环
    const early = reticleInner.scale.x;
    slot.elapsed = LAUNCH.leadTime * 0.8;
    slot.warning.elapsed = slot.elapsed;
    slot.z = slot.spawnZ - slot.speed * slot.elapsed;
    rig.update(false);
    expect(reticleInner.scale.x).toBeGreaterThan(early);
    expect(reticleInner.scale.x).toBeGreaterThan(0.7);
    expect(reticleInner.scale.x).toBeLessThanOrEqual(1);
  });

  it('2D 导弹预瞄：流动箭头从角色铺到导弹、目标准星随进度收紧并在 3D 隐藏', () => {
    const rig = rigOf('missile_run', 1, 0);
    const slot = rig.spawner.slots[0] as Projectile;
    rig.update(true);
    const flow = rig.root.children.find(
      (c) => c instanceof THREE.Mesh && c.userData.part === 'proxyFlow',
    ) as THREE.Mesh | undefined;
    expect(flow?.visible).toBe(true);
    const pos = flow?.geometry.getAttribute('position');
    const uv = flow?.geometry.getAttribute('uv');
    if (pos === undefined || uv === undefined) throw new Error('proxyFlow 缺几何');
    const zs = [0, 1, 2, 3].map((i) => pos.getZ(i));
    const ys = [0, 1, 2, 3].map((i) => pos.getY(i));
    const centerY = centerYOf('missile_run');
    expect(Math.min(...zs)).toBeCloseTo(0, 5);
    expect(Math.max(...zs)).toBeCloseTo(slot.z, 5);
    expect(Math.min(...ys)).toBeLessThan(centerY);
    expect(Math.max(...ys)).toBeGreaterThan(centerY);
    // 二次迭代：流动箭头带收细（总高 ≤ 0.3m），对准角色的激光不再过粗
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(0.3);
    const ray = rig.root.children[3] as THREE.Mesh;
    expect(ray.scale.y).toBeLessThan(0.1);
    // uv.x 沿长度按格平铺（至少 2 格），保证滚动的人字纹不会拉成一条
    expect(uv.getX(2) - uv.getX(0)).toBeGreaterThan(2);
    // 目标准星落在角色身上，并随进度收紧
    const dot = rig.root.children[4] as THREE.Mesh;
    expect(dot.visible).toBe(true);
    expect(dot.position.z).toBeCloseTo(0, 5);
    const early = dot.scale.x;
    slot.elapsed = LAUNCH.leadTime * 0.85;
    slot.warning.elapsed = slot.elapsed;
    slot.z = slot.spawnZ - slot.speed * slot.elapsed;
    rig.update(true);
    expect(dot.scale.x).toBeLessThan(early);
    // 3D 下流动箭头隐藏
    rig.update(false);
    expect(flow?.visible).toBe(false);
  });

  it('尾翼高度 = 判定盒高度：三种高度导弹的尾翼都贴合各自判定盒', () => {
    for (const kind of ALL_KINDS) {
      const rig = rigOf(kind, 1);
      rig.update(false);
      const missile = rig.root.children[0]?.children[0];
      const fin = missile?.children[2];
      expect(fin?.scale.y, kind).toBe(missileBand(kind).height);
      // 弹体中心高度 = 判定盒中心（三种高度依次拉开）
      expect(rig.root.children[0]?.position.y, kind).toBeCloseTo(centerYOf(kind), 6);
    }
  });

});

describe('拾取物外观', () => {
  it('实例数量 = 未收集的金币 / 星星 / 宝石 / 护盾 / 磁铁数；收集后不再绘制', () => {
    const scene = new THREE.Scene();
    const view = new PickupView(scene, []);
    const pickups = [
      { id: 0, kind: 'coin' as const, x: 0, y: 0.9, z: 5, chunkIndex: 0, collected: false },
      { id: 1, kind: 'coin' as const, x: 2.5, y: 0.9, z: 7, chunkIndex: 0, collected: false },
      { id: 2, kind: 'star' as const, x: 0, y: 2.2, z: 20, chunkIndex: 0, collected: false },
      { id: 3, kind: 'gem' as const, x: 0, y: 4.3, z: 22, chunkIndex: 0, collected: false },
      { id: 4, kind: 'shield' as const, x: 0, y: 0.9, z: 24, chunkIndex: 0, collected: false },
      { id: 5, kind: 'magnet' as const, x: 0, y: 0.9, z: 26, chunkIndex: 0, collected: false },
    ];
    view.update(pickups, () => 0, 0);
    const [coins, stars, gems, shields, magnets] = scene.children as THREE.InstancedMesh[];
    expect(coins?.count).toBe(2);
    expect(stars?.count).toBe(1);
    expect(gems?.count).toBe(1);
    expect(shields?.count).toBe(1);
    expect(magnets?.count).toBe(1);

    const second = pickups[1];
    if (second !== undefined) second.collected = true;
    view.update(pickups, () => 0, 0);
    expect(coins?.count).toBe(1);
    expect(stars?.count).toBe(1);
    expect(gems?.count).toBe(1);
    expect(shields?.count).toBe(1);
    expect(magnets?.count).toBe(1);
  });
});

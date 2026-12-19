import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../../src/app/config';
import { APPEARANCES } from '../../../src/gameplay/appearanceCatalog';
import { PlayerView } from '../../../src/render/PlayerView';

const DT = 1 / 60;
const SPEED = CONFIG.run.speed;

/** 与 prism.glb 同构的 12 个平坦关节节点（setupRig 会按名字重新挂成骨骼层级） */
function fakeCharacter(): THREE.Group {
  const root = new THREE.Group();
  const joints: ReadonlyArray<readonly [string, readonly [number, number, number]]> = [
    ['prism_torso', [0, 0.94, 0.088]],
    ['prism_head', [0, 1.52, 0.088]],
    ['prism_arm_l', [-0.195, 1.43, 0.088]],
    ['prism_arm_r', [0.195, 1.43, 0.088]],
    ['prism_forearm_l', [-0.195, 1.16, 0.088]],
    ['prism_forearm_r', [0.195, 1.16, 0.088]],
    ['prism_leg_l', [-0.095, 0.94, 0.088]],
    ['prism_leg_r', [0.095, 0.94, 0.088]],
    ['prism_shin_l', [-0.095, 0.52, 0.088]],
    ['prism_shin_r', [0.095, 0.52, 0.088]],
    ['prism_foot_l', [-0.095, 0.135, 0.076]],
    ['prism_foot_r', [0.095, 0.135, 0.076]],
  ];
  for (const [name, position] of joints) {
    const node = new THREE.Object3D();
    node.name = name;
    node.position.set(position[0], position[1], position[2]);
    root.add(node);
  }
  return root;
}

interface SlideRig {
  readonly scene: THREE.Scene;
  readonly view: PlayerView;
  readonly root: THREE.Group;
  z: number;
  run(frames: number, height: number): void;
}

function slideRig(): SlideRig {
  const appearance = APPEARANCES[0];
  if (appearance === undefined) throw new Error('缺少默认外观');
  const scene = new THREE.Scene();
  const view = new PlayerView(scene);
  const root = fakeCharacter();
  view.setCharacter(root, appearance, 'procedural');
  const rig: SlideRig = {
    scene,
    view,
    root,
    z: 0,
    run(frames, height) {
      for (let f = 0; f < frames; f += 1) {
        rig.z += SPEED * DT;
        view.update(
          { x: 0, y: 0, z: rig.z, height, groundY: 0, hurtFlashRemaining: 0 },
          DT,
        );
      }
    },
  };
  return rig;
}

function joint(rig: SlideRig, name: string): THREE.Object3D {
  const node = rig.root.getObjectByName(name);
  if (node === undefined) throw new Error(`缺少关节 ${name}`);
  return node;
}

function visibleDust(rig: SlideRig): number {
  return rig.scene.children.filter(
    (child) =>
      child instanceof THREE.Mesh &&
      child.geometry instanceof THREE.OctahedronGeometry &&
      child.visible,
  ).length;
}

describe('角色滑铲姿态（2026-12-19 第十四批：天天酷跑式前倾流线滑铲）', () => {
  it('低姿前倾流线：髋下沉 0.58m、躯干前倾约 64°（不后仰）、抬头看路、左腿前伸脚跟着地、右腿收折抬膝、双臂后垂微屈', () => {
    const rig = slideRig();
    rig.run(60, CONFIG.player.standHeight);
    rig.run(24, CONFIG.player.slideHeight);

    // 整身下沉到髋约 0.36m，并绕 Y 微侧转 / 绕 Z 微侧倾
    expect(rig.view.group.position.y).toBeCloseTo(-0.58, 1);
    expect(rig.view.group.rotation.y).toBeCloseTo(-0.12, 1);
    expect(rig.view.group.rotation.z).toBeCloseTo(0.08, 1);

    // 躯干大幅前倾约 64°（正值 = 前倾，明确不允许后仰）
    const torso = joint(rig, 'prism_torso');
    const head = joint(rig, 'prism_head');
    expect(torso.rotation.x).toBeCloseTo(1.12, 1);
    expect(torso.rotation.x).toBeGreaterThan(0.8);
    // 头在前倾躯干上抬起看前方：累计俯仰约 +0.10 rad（接近水平、略朝下看路）
    expect(head.rotation.x).toBeCloseTo(-1.02, 1);
    expect(torso.rotation.x + head.rotation.x).toBeGreaterThan(-0.1);
    expect(torso.rotation.x + head.rotation.x).toBeLessThan(0.35);
    expect(torso.rotation.y).toBeCloseTo(0.12, 1);
    expect(head.rotation.y).toBeCloseTo(-0.1, 1);

    // 前腿（左）：前伸、膝盖微屈、脚跟着地脚尖上翘
    const legL = joint(rig, 'prism_leg_l');
    const shinL = joint(rig, 'prism_shin_l');
    const footL = joint(rig, 'prism_foot_l');
    expect(legL.rotation.x).toBeCloseTo(-1.42, 1);
    expect(legL.rotation.x).toBeLessThan(-1.2);
    expect(shinL.rotation.x).toBeCloseTo(0.3, 1);
    expect(footL.rotation.x).toBeCloseTo(0.44, 1);

    // 后腿（右）：折叠收起但膝盖离地（大腿 -1.25、小腿累计 +1.35），靴底平贴地面收在身下
    const legR = joint(rig, 'prism_leg_r');
    const shinR = joint(rig, 'prism_shin_r');
    const footR = joint(rig, 'prism_foot_r');
    expect(legR.rotation.x).toBeCloseTo(-1.25, 1);
    expect(shinR.rotation.x).toBeCloseTo(2.6, 1);
    expect(shinR.rotation.x + legR.rotation.x).toBeCloseTo(1.35, 1);
    expect(footR.rotation.x).toBeCloseTo(-1.35, 1);
    expect(legR.rotation.z).toBeCloseTo(0.26, 1);
    expect(Math.abs(legL.rotation.z)).toBeLessThan(0.15);

    // 双臂顺着前倾躯干向后下方拖曳、肘微屈（既不撑地也不平举张翅）
    const armL = joint(rig, 'prism_arm_l');
    const armR = joint(rig, 'prism_arm_r');
    const foreL = joint(rig, 'prism_forearm_l');
    const foreR = joint(rig, 'prism_forearm_r');
    expect(armL.rotation.x).toBeCloseTo(0.16, 1);
    expect(armL.rotation.z).toBeCloseTo(-0.18, 1);
    expect(armR.rotation.x).toBeCloseTo(0.28, 1);
    expect(armR.rotation.z).toBeCloseTo(0.2, 1);
    expect(foreL.rotation.x).toBeCloseTo(-0.62, 1);
    expect(foreR.rotation.x).toBeCloseTo(-0.78, 1);
  });

  it('滑铲特效：贴地光带 / 纸屑尾尘 / 拉长阴影出现，起身后全部收起并回到站跑姿态', () => {
    const rig = slideRig();
    rig.run(60, CONFIG.player.standHeight);
    rig.run(20, CONFIG.player.slideHeight);

    // 接触阴影沿前进方向拉长
    expect(rig.view.shadow.mesh.scale.y).toBeGreaterThan(1.3);
    // 贴地速度光带可见且不透明度 > 0.1
    const streaks = rig.scene.children.filter(
      (child) =>
        child instanceof THREE.Mesh &&
        child.geometry instanceof THREE.BufferGeometry &&
        (child.material as THREE.MeshBasicMaterial).blending === THREE.AdditiveBlending &&
        child.visible &&
        child !== rig.scene.children[0] &&
        (child.material as THREE.MeshBasicMaterial).map !== null,
    );
    expect(streaks.length).toBeGreaterThanOrEqual(2);
    // 持续下滑期间尾尘粒子（scene 直属的八面体小纸屑）被发射出来
    expect(visibleDust(rig)).toBeGreaterThan(0);

    // 起身：站立跑 1.2s 后姿态回到跑 / 待机（跑动骨盆起伏约 ±0.2m），不再处于 -0.64m 的滑铲下沉
    rig.run(72, CONFIG.player.standHeight);
    expect(rig.view.group.position.y).toBeGreaterThan(-0.3);
    expect(rig.view.group.position.y).toBeLessThan(0.08);
    expect(joint(rig, 'prism_torso').rotation.x).toBeGreaterThan(-0.4);
    expect(joint(rig, 'prism_leg_l').rotation.x).toBeGreaterThan(-1);
    expect(joint(rig, 'prism_shin_r').rotation.x).toBeLessThan(1.5);
    expect(visibleDust(rig)).toBe(0);
    // 阴影恢复原比例
    expect(rig.view.shadow.mesh.scale.y).toBeLessThan(1.05);
  });
});

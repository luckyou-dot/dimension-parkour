import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../../src/app/config';
import { PlayerView } from '../../../src/render/PlayerView';

describe('道具外观：护盾 / 磁铁', () => {
  it('护盾生效时显示棱晶护盾与线框；无敌残影期继续闪烁；磁铁生效时显示磁场环；失效后隐藏', () => {
    const scene = new THREE.Scene();
    const view = new PlayerView(scene);
    const base = {
      x: 0,
      y: 0,
      z: 10,
      height: CONFIG.player.standHeight,
      groundY: 0,
      hurtFlashRemaining: 0,
    };
    const bubble = scene.children.find(
      (child) => child instanceof THREE.Mesh && child.geometry instanceof THREE.IcosahedronGeometry,
    );
    const wire = scene.children.find((child) => child instanceof THREE.LineSegments);
    // 第二十五批：磁铁特效升级为多环陀螺 + 螺旋晶片，挂在 magnet-field 组下
    const field = scene.children.find((child) => child instanceof THREE.Group && child.name === 'magnet-field');
    let ringCount = 0;
    let sparkCount = 0;
    // 只在磁场组内统计（P8 起角色光环的五枚浮游晶片也合并成了 Octahedron 的 InstancedMesh，count = 5）
    field?.traverse((node) => {
      if (node instanceof THREE.InstancedMesh && node.geometry instanceof THREE.OctahedronGeometry) {
        sparkCount += 1;
        expect(node.count).toBeGreaterThanOrEqual(20);
      } else if (node instanceof THREE.Mesh && node.geometry instanceof THREE.TorusGeometry) {
        ringCount += 1;
      }
    });
    expect(bubble).toBeDefined();
    expect(wire).toBeDefined();
    expect(field).toBeDefined();
    expect(ringCount).toBeGreaterThanOrEqual(3);
    expect(sparkCount).toBeGreaterThanOrEqual(1);

    view.update({ ...base, shieldRemaining: 5, magnetRemaining: 4 }, 1 / 60);
    expect(bubble?.visible).toBe(true);
    expect(wire?.visible).toBe(true);
    expect(field?.visible).toBe(true);
    expect(bubble?.position.y).toBeGreaterThan(0);
    expect(field?.position.z).toBeCloseTo(base.z, 6);

    // 护盾破碎后的短暂无敌：护盾球体仍以残影形式显示
    view.update({ ...base, shieldRemaining: 0, invulnerableRemaining: 1, magnetRemaining: 0 }, 1 / 60);
    expect(bubble?.visible).toBe(true);
    expect(wire?.visible).toBe(true);
    expect(field?.visible).toBe(false);

    view.update(base, 1 / 60);
    expect(bubble?.visible).toBe(false);
    expect(wire?.visible).toBe(false);
    expect(field?.visible).toBe(false);
  });
});

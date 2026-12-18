import { CONFIG } from '../app/config';
import { clamp } from '../core/math';
import type { ChunkDefinition } from './chunks/ChunkTypes';

/**
 * 主题变体（原 P6 第三段；2026-12-17 起主题收敛为单一的「纸雕白昼」，另两套主题及其变体已删除）：
 * 按纸雕白昼的参数改写 chunk 里的两个障碍参数，不新增判定类型。
 * - 周期激光：周期按「`CONFIG.theme.variant.laserPeriod`（3.0s）÷ `obstacle.laser.period`（2.4s）」等比缩放；
 *   常亮激光（JSON 没有 `period`）保持常亮。
 * - 崩塌平台：长度按「`crumbleLength`（7.2m）÷ 默认长度（7.5m）」等比缩放并钳制在
 *   `[crumble.minLength, crumble.maxLength]`（7.2–7.8m），保证不会长到跳不过去。
 *
 * 返回新的 chunk 定义（参数没变时原样返回）；生成器在创建运行时实例之前调用，
 * 所以碰撞、表现、拾取物与无头求解用的是同一份参数。
 */
export function applyThemeVariant(definition: ChunkDefinition): ChunkDefinition {
  const { laserPeriod, crumbleLength } = CONFIG.theme.variant;
  const laserScale = laserPeriod / CONFIG.obstacle.laser.period;
  const crumbleDefault = CONFIG.obstacle.depth.crumble;
  const crumbleScale = crumbleLength / crumbleDefault;
  const { minLength, maxLength } = CONFIG.obstacle.crumble;

  let changed = false;
  const obstacles = definition.obstacles.map((obstacle) => {
    if (obstacle.type === 'laser_gate' && obstacle.period !== undefined) {
      changed = true;
      return { ...obstacle, period: obstacle.period * laserScale };
    }
    if (obstacle.type === 'crumble') {
      changed = true;
      const depth = clamp(
        (obstacle.depth ?? crumbleDefault) * crumbleScale,
        minLength,
        maxLength,
      );
      return { ...obstacle, depth };
    }
    return obstacle;
  });
  return changed ? { ...definition, obstacles } : definition;
}

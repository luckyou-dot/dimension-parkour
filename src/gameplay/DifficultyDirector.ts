import { CONFIG } from '../app/config';
import type { ChunkDefinition } from './chunks/ChunkTypes';

export interface DifficultyStage {
  /** 阶段序号（0 起） */
  readonly index: number;
  /** 阶段起点距离（m） */
  readonly fromDistance: number;
  /** 障碍密度上限：任意 `difficulty.densityWindow` 米内最多几组障碍 */
  readonly maxGroups: number;
}

const STAGES = CONFIG.difficulty.stages;

/**
 * 难度导演（P6 第三段）：按距离给出**内容变体**、**障碍密度上限**与**喘息排期**。
 *
 * 速度全程恒定（`run.speed`），难度不靠提速，靠两件事：
 * - **内容阶梯**：chunk JSON 里每个障碍有 `stage`（最早出现的阶段，缺省 0），阶段 s 只放出 `stage ≤ s` 的障碍。
 *   完整 chunk 是最难的变体，只校验 / 求解一次，子集自动合法（删障碍不会产生新的必死组合）。
 * - **密度上限**：任意 `densityWindow`（100m）内障碍数不超过当前阶段上限，2500m 后封顶；
 *   超限时按「stage 标签由高到低」兜底剔除，也就是先去掉本阶段新增的障碍，核心阶梯不动。
 * - **高台不计入密度**：`high_platform` 是可选地形（可从下方直接跑过 / 二段跳上去小跑），
 *   不占难度名额、永不被抽稀，只按 `stage` 门楣放出（缺省 0）。
 *
 * 无状态：所有查询都是距离的纯函数；抽稀结果只取决于生成顺序（与玩家推进节奏无关，可重放）。
 */
export class DifficultyDirector {
  /** 距离所在阶段：取 `fromDistance` 不大于它的最后一个阶段；非法 / 负距离按第一阶段 */
  stageAt(distance: number): DifficultyStage {
    let index = 0;
    for (let i = 0; i < STAGES.length; i += 1) {
      const stage = STAGES[i];
      if (stage !== undefined && Number.isFinite(distance) && distance >= stage.fromDistance) {
        index = i;
      }
    }
    const stage = STAGES[index] ?? STAGES[0];
    return { index, fromDistance: stage.fromDistance, maxGroups: stage.maxGroups };
  }

  /** 距离处的障碍密度上限（组 / `densityWindow` 米） */
  densityCapAt(distance: number): number {
    return this.stageAt(distance).maxGroups;
  }

  /**
   * 距离之后的下一次喘息段排期点（m）：500、1000、1500m…
   * 生成器在前沿第一次到达或越过排期点时放一段喘息段；起点段（`start`）算第 0 段。
   */
  nextBreatherAt(distance: number): number {
    const interval = CONFIG.difficulty.breatherInterval;
    const from = Number.isFinite(distance) && distance > 0 ? distance : 0;
    return Math.floor(from / interval) * interval + interval;
  }

  /**
   * 取 chunk 在该距离所在阶段的变体，并用**严格滑窗**兜底密度上限：
   * 1. 只放出 `stage ≤ 当前阶段` 的障碍（缺省 0）；
   * 2. 候选按「stage 标签升序 → z 由近到远」逐个尝试保留；保留后若有任何障碍的
   *    「以它结尾的 100m 窗口」超出该位置的上限，就剔除这个候选。
   *
   * 「以 p 结尾的窗口」`(p − 100, p]` 覆盖了所有窗口：任意 100m 区间内障碍最多的那个区间，
   * 一定可以右移到「右端刚好压在某个障碍上」而不减少障碍数。
   *
   * @param startZ chunk 起点的世界 z
   * @param history 已保留障碍的世界 z；本方法就地追加新保留的并裁掉窗口之前的旧记录
   */
  thin(definition: ChunkDefinition, startZ: number, history: number[]): ChunkDefinition {
    const window = CONFIG.difficulty.densityWindow;
    // 窗口起点不早于 startZ − window 的旧记录对之后的判定没有影响
    for (let i = history.length - 1; i >= 0; i -= 1) {
      const z = history[i];
      if (z !== undefined && z <= startZ - window) history.splice(i, 1);
    }
    if (definition.obstacles.length === 0) return definition;

    const stage = this.stageAt(startZ).index;
    const candidates = definition.obstacles
      .map((obstacle, index) => ({
        obstacle,
        index,
        z: startZ + obstacle.z,
        stage: obstacle.stage ?? 0,
      }))
      .filter((candidate) => candidate.obstacle.type !== 'high_platform')
      .filter((candidate) => candidate.stage <= stage)
      .sort((a, b) => a.stage - b.stage || a.z - b.z || a.index - b.index);

    // 高台是可选地形：不参与密度配对、不会被抽稀，只按阶段门楣放出
    const kept: boolean[] = definition.obstacles.map(
      (obstacle) => obstacle.type === 'high_platform' && (obstacle.stage ?? 0) <= stage,
    );
    for (const candidate of candidates) {
      history.push(candidate.z);
      if (this.withinDensity(history)) {
        kept[candidate.index] = true;
      } else {
        history.pop();
      }
    }
    if (kept.every(Boolean)) return definition;
    return {
      ...definition,
      obstacles: definition.obstacles.filter((_obstacle, index) => kept[index]),
    };
  }

  /** 每个障碍「以它结尾的 100m 窗口」内的障碍数都不超过该位置的上限 */
  private withinDensity(history: readonly number[]): boolean {
    const window = CONFIG.difficulty.densityWindow;
    return history.every((end) => {
      let count = 0;
      for (const z of history) {
        if (z > end - window && z <= end) count += 1;
      }
      return count <= this.densityCapAt(end);
    });
  }
}

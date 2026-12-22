/** 可复现随机数（mulberry32）：chunk 与飞行物生成都用它，保证同种子可重放。 */
export type Rng = () => number;

export function createRng(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** [min, max) 上的均匀分布 */
export function randomRange(rng: Rng, min: number, max: number): number {
  return min + (max - min) * rng();
}

/** [min, max] 上的均匀整数 */
export function randomInt(rng: Rng, min: number, max: number): number {
  return Math.floor(randomRange(rng, min, max + 1));
}

export function randomPick<T>(rng: Rng, items: readonly T[]): T {
  const index = Math.floor(rng() * items.length);
  const item = items[index];
  if (item === undefined) {
    throw new Error('randomPick 需要非空数组');
  }
  return item;
}

/** 随机 32 位种子（每局新开时使用；测试与复现仍可显式传入固定种子） */
export function randomSeed(): number {
  return (Math.random() * 0x100000000) >>> 0;
}

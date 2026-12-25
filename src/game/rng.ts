// ============================================================================
// 可注入种子的确定性随机数生成器（mulberry32），保证同一 seed 下结果可复现
// ============================================================================

export interface RNG {
  next(): number; // [0, 1)
  pick<T>(items: T[]): T;
  pickMany<T>(items: T[], count: number): T[];
}

function mulberry32(seed: number) {
  let a = seed;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashStringToInt(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i++) {
    h = (Math.imul(31, h) + input.charCodeAt(i)) | 0;
  }
  return h;
}

export function createSeededRng(seed: string | number): RNG {
  const seedInt = typeof seed === 'string' ? hashStringToInt(seed) : seed;
  const gen = mulberry32(seedInt);

  return {
    next(): number {
      return gen();
    },
    pick<T>(items: T[]): T {
      if (items.length === 0) {
        throw new Error('rng.pick: items 不能为空数组');
      }
      const idx = Math.floor(gen() * items.length);
      return items[Math.min(idx, items.length - 1)];
    },
    pickMany<T>(items: T[], count: number): T[] {
      if (count > items.length) {
        throw new Error('rng.pickMany: count 不能大于 items.length');
      }
      const pool = [...items];
      const result: T[] = [];
      for (let i = 0; i < count; i++) {
        const idx = Math.floor(gen() * pool.length);
        result.push(pool.splice(idx, 1)[0]);
      }
      return result;
    },
  };
}

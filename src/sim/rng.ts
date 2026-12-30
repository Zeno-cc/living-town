// mulberry32 种子随机，按 stream 派生（设计文档 §9）。
// 纯函数式确定性：同 seed + 同 stream 得到同一序列。

export function fnv1a32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function deriveSeed(seed: number, stream: string): number {
  const mixed = Math.imul((seed >>> 0) ^ fnv1a32(stream), 0x9e3779b1);
  return (mixed ^ (mixed >>> 15) ^ (seed >>> 0)) >>> 0;
}

function mulberry32Uint(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
}

export function mulberry32(seed: number): () => number {
  const nextUint = mulberry32Uint(seed);
  return () => nextUint() / 4294967296;
}

export interface Rng {
  readonly seed: number;
  readonly stream: string;
  next(): number;
  uint32(): number;
  int(min: number, max: number): number;
  float(min: number, max: number): number;
  chance(probability: number): boolean;
  pick<T>(items: readonly T[]): T;
  shuffle<T>(items: readonly T[]): T[];
  fork(stream: string): Rng;
}

export function createRng(seed: number, stream = 'default'): Rng {
  const effectiveSeed = deriveSeed(seed, stream);
  const nextUint = mulberry32Uint(effectiveSeed);

  const rng: Rng = {
    seed: effectiveSeed,
    stream,
    next() {
      return nextUint() / 4294967296;
    },
    uint32() {
      return nextUint();
    },
    int(min, max) {
      if (!Number.isInteger(min) || !Number.isInteger(max) || max < min) {
        throw new RangeError(`invalid int range: ${min}..${max}`);
      }
      return min + (nextUint() % (max - min + 1));
    },
    float(min, max) {
      return min + (nextUint() / 4294967296) * (max - min);
    },
    chance(probability) {
      return nextUint() / 4294967296 < probability;
    },
    pick(items) {
      if (items.length === 0) {
        throw new RangeError('cannot pick from an empty list');
      }
      return items[nextUint() % items.length];
    },
    shuffle(items) {
      const out = items.slice();
      for (let i = out.length - 1; i > 0; i -= 1) {
        const j = nextUint() % (i + 1);
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
    fork(nextStream) {
      return createRng(seed, nextStream);
    },
  };
  return rng;
}

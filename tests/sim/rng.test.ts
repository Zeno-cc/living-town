import { describe, expect, it } from 'vitest';
import {
  createRng,
  deriveSeed,
  fnv1a32,
  mulberry32,
} from '../../src/sim/rng';

describe('mulberry32', () => {
  it('is deterministic for the same seed', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const seqA = [a(), a(), a(), a(), a()];
    const seqB = [b(), b(), b(), b(), b()];
    expect(seqA).toEqual(seqB);
  });

  it('stays in [0, 1)', () => {
    const next = mulberry32(7);
    for (let i = 0; i < 1000; i += 1) {
      const value = next();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('pins the known sequence for seed 1', () => {
    const next = mulberry32(1);
    const first = next();
    const second = next();
    expect(first).toBeCloseTo(0.6270739405881613, 12);
    expect(second).toBeCloseTo(0.002735721180215478, 12);
  });
});

describe('deriveSeed', () => {
  it('differs across streams and seeds', () => {
    expect(deriveSeed(1, 'weather')).not.toBe(deriveSeed(1, 'crops'));
    expect(deriveSeed(1, 'weather')).not.toBe(deriveSeed(2, 'weather'));
    expect(deriveSeed(1, 'weather')).toBe(deriveSeed(1, 'weather'));
  });

  it('returns an unsigned 32-bit integer', () => {
    const value = deriveSeed(0xffffffff, 'npc');
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThan(2 ** 32);
    expect(Number.isInteger(value)).toBe(true);
  });

  it('hashes strings with FNV-1a', () => {
    expect(fnv1a32('hello')).toBe(0x4f9f2cab);
    expect(fnv1a32('')).toBe(0x811c9dc5);
  });
});

describe('createRng', () => {
  it('reproduces the same sequence for the same seed and stream', () => {
    const a = createRng(123, 'crops');
    const b = createRng(123, 'crops');
    expect([a.next(), a.next(), a.next()]).toEqual([b.next(), b.next(), b.next()]);
  });

  it('separates streams', () => {
    const a = createRng(123, 'crops');
    const b = createRng(123, 'weather');
    expect(a.next()).not.toBe(b.next());
    expect(a.stream).toBe('crops');
    expect(b.stream).toBe('weather');
  });

  it('defaults to the default stream', () => {
    const a = createRng(5);
    const b = createRng(5, 'default');
    expect(a.seed).toBe(b.seed);
    expect(a.next()).toBe(b.next());
  });

  it('produces uint32 values', () => {
    const rng = createRng(9, 'quest');
    for (let i = 0; i < 100; i += 1) {
      const value = rng.uint32();
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(2 ** 32);
    }
  });

  it('generates integers within inclusive bounds', () => {
    const rng = createRng(11, 'quest');
    const seen = new Set<number>();
    for (let i = 0; i < 500; i += 1) {
      const value = rng.int(2, 5);
      expect(value).toBeGreaterThanOrEqual(2);
      expect(value).toBeLessThanOrEqual(5);
      seen.add(value);
    }
    expect(seen.size).toBe(4);
    expect(rng.int(3, 3)).toBe(3);
  });

  it('rejects invalid integer ranges', () => {
    const rng = createRng(1, 'quest');
    expect(() => rng.int(5, 2)).toThrow(RangeError);
    expect(() => rng.int(1.5, 3)).toThrow(RangeError);
    expect(() => rng.int(0, 2.5)).toThrow(RangeError);
  });

  it('generates floats within bounds', () => {
    const rng = createRng(13, 'economy');
    for (let i = 0; i < 200; i += 1) {
      const value = rng.float(-2, 3);
      expect(value).toBeGreaterThanOrEqual(-2);
      expect(value).toBeLessThan(3);
    }
  });

  it('checks chance deterministically', () => {
    const rngA = createRng(21, 'weather');
    const rngB = createRng(21, 'weather');
    const resultsA = Array.from({ length: 50 }, () => rngA.chance(0.5));
    const resultsB = Array.from({ length: 50 }, () => rngB.chance(0.5));
    expect(resultsA).toEqual(resultsB);
    expect(rngA.chance(1)).toBe(true);
    expect(rngA.chance(0)).toBe(false);
  });

  it('picks from a list and rejects empty lists', () => {
    const rng = createRng(17, 'loot');
    const items = ['a', 'b', 'c'];
    for (let i = 0; i < 50; i += 1) {
      expect(items).toContain(rng.pick(items));
    }
    expect(() => rng.pick([])).toThrow(RangeError);
  });

  it('shuffles without mutating the input', () => {
    const rngA = createRng(31, 'festival');
    const rngB = createRng(31, 'festival');
    const input = [1, 2, 3, 4, 5, 6, 7, 8];
    const shuffledA = rngA.shuffle(input);
    const shuffledB = rngB.shuffle(input);
    expect(shuffledA).toEqual(shuffledB);
    expect(input).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect([...shuffledA].sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('forks independent streams from the original seed', () => {
    const parent = createRng(55, 'npc');
    const fork = parent.fork('npc:12');
    const direct = createRng(55, 'npc:12');
    expect(fork.next()).toBe(direct.next());
  });
});

import { describe, expect, it } from 'vitest';
import { npcs } from '../../src/data';
import {
  TRAIT_FLIP_CHANCE,
  activeTraitsFor,
  calendarFor,
  calendarHeadline,
  calendarSeasonName,
  festivalVariantsFor,
  flippedTraitsFor,
  hasTrait,
  priceBiasFor,
  priceyCropFor,
  rainDeltaFor,
  shopTraitFactor,
  tastesForCrop,
  traitFlipped,
  type TraitNpcRef,
} from '../../src/sim/traits';

const table = npcs as unknown as TraitNpcRef[];

function findSeed(npc: TraitNpcRef, index: number, flipped: boolean): number {
  for (let seed = 0; seed < 500; seed += 1) {
    if (traitFlipped(seed, npc.id, index) === flipped) return seed;
  }
  throw new Error('no seed found');
}

describe('trait flips', () => {
  it('is deterministic per seed and npc and uses a 50% flip rate', () => {
    expect(TRAIT_FLIP_CHANCE).toBe(0.5);
    expect(traitFlipped(7, 'alan', 0)).toBe(traitFlipped(7, 'alan', 0));
    let flips = 0;
    for (let seed = 0; seed < 100; seed += 1) {
      if (traitFlipped(seed, 'alan', 0)) flips += 1;
    }
    expect(flips).toBeGreaterThan(30);
    expect(flips).toBeLessThan(70);
  });

  it('reads active and flipped traits from the npc table', () => {
    const alan = table[0];
    const active = activeTraitsFor(42, alan);
    expect(active).toHaveLength(3);
    const flipped = flippedTraitsFor(42, alan);
    for (const trait of active) {
      expect(alan.personality.flippable.some((p) => p.on === trait || p.off === trait)).toBe(true);
    }
    expect(flipped.every((t) => active.includes(t))).toBe(true);
    expect(hasTrait(42, alan, active[0])).toBe(true);
    expect(hasTrait(42, alan, '__nope__')).toBe(false);
  });

  it('allows a seed where a trait stays on', () => {
    const alan = table[0];
    const seed = findSeed(alan, 0, false);
    expect(activeTraitsFor(seed, alan)[0]).toBe(alan.personality.flippable[0].on);
    const offSeed = findSeed(alan, 0, true);
    expect(activeTraitsFor(offSeed, alan)[0]).toBe(alan.personality.flippable[0].off);
  });
});

describe('year calendar', () => {
  it('derives rain, price bias and festival variants from the seed', () => {
    expect(rainDeltaFor(42)).toBe(rainDeltaFor(42));
    expect(Math.abs(rainDeltaFor(42))).toBeLessThanOrEqual(0.13);
    const bias = priceBiasFor(42);
    for (const value of Object.values(bias)) {
      expect(value).toBeGreaterThanOrEqual(0.79);
      expect(value).toBeLessThanOrEqual(1.21);
    }
    expect(priceyCropFor(42, bias)).toBe(priceyCropFor(42, bias));
    const variants = festivalVariantsFor(42);
    expect(variants).toHaveLength(2);
    expect(variants[0]).not.toBe(variants[1]);
    expect(festivalVariantsFor(43)).toEqual(festivalVariantsFor(43));
  });

  it('builds a calendar for every resident and summarises it', () => {
    const calendar = calendarFor(42, table);
    expect(Object.keys(calendar.flipped)).toHaveLength(table.length);
    expect(calendar.activeTraits.alan).toHaveLength(3);
    expect(calendar.priceyCrop).toBe(priceyCropFor(42, calendar.priceBias));
    expect(calendar.priceyDelta).toBeCloseTo(calendar.priceBias[calendar.priceyCrop] - 1, 2);
    const lines = calendarHeadline(calendar, (id) => id);
    expect(lines[0]).toMatch(/今年：/);
    expect(lines[1]).toMatch(/贵/);
    expect(lines.length).toBeGreaterThan(1);
    const calm = calendarHeadline({ ...calendar, rainDelta: -0.1, flipped: { alan: [] } }, (id) => id);
    expect(calm[0]).toBe('今年：晴天多');
    expect(calendarSeasonName(0)).toBe('春');
    expect(calendarSeasonName(7)).toBe('冬');
  });

  it('differs across seeds', () => {
    const a = calendarFor(1, table);
    const b = calendarFor(2, table);
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(b));
    expect(calendarFor(1, table)).toEqual(a);
  });

  it('maps shop keeper traits to a price factor', () => {
    const keeper: TraitNpcRef = {
      id: 'keeper',
      name: '掌柜',
      personality: { flippable: [{ on: '精打细算', off: '大手大脚' }, { on: 'a', off: 'b' }, { on: 'c', off: 'd' }] },
      tastes: { loves: ['parsnip'], likes: ['potato'], dislikes: ['corn'] },
    };
    expect(shopTraitFactor(findSeed(keeper, 0, false), keeper)).toBe(1.08);
    expect(shopTraitFactor(findSeed(keeper, 0, true), keeper)).toBe(0.92);
    const other: TraitNpcRef = {
      ...keeper,
      personality: { flippable: [{ on: 'x', off: 'y' }, { on: 'a', off: 'b' }, { on: 'c', off: 'd' }] },
    };
    expect(shopTraitFactor(1, other)).toBe(1);
  });

  it('flips tastes with the second trait', () => {
    const npc: TraitNpcRef = {
      id: 'taster',
      name: '尝味人',
      personality: {
        flippable: [
          { on: 'a', off: 'b' },
          { on: '健忘', off: '过目不忘' },
          { on: 'c', off: 'd' },
        ],
      },
      tastes: { loves: ['parsnip'], likes: ['potato'], dislikes: ['corn'] },
    };
    const forgetful = tastesForCrop(findSeed(npc, 1, false), npc, npc.tastes);
    expect(forgetful.loves).toContain('potato');
    const sharp = tastesForCrop(findSeed(npc, 1, true), npc, npc.tastes);
    expect(sharp.likes).toContain('parsnip');
    const empty = tastesForCrop(1, npc, { loves: [], likes: [], dislikes: [] });
    expect(empty.loves).toEqual([]);
  });
});

// M09 年历种子与性格翻转（设计文档 §4 M09、§3.3）。
// 种子决定：天气偏雨/偏晴、作物价格偏向（±20%）、每位居民 3 个 trait 的取值、
// 以及两个节日变体。全部确定性，不读时间、不用 Math.random。

import { CROP_IDS, SEASON_NAMES } from './constants';
import { createRng, deriveSeed } from './rng';
import type { CropId } from './state';

export interface FlippableTrait {
  on: string;
  off: string;
}

export interface TraitNpcRef {
  id: string;
  name: string;
  personality: { flippable: readonly FlippableTrait[] };
  tastes: { loves: readonly string[]; likes: readonly string[]; dislikes: readonly string[] };
}

export interface YearCalendar {
  seed: number;
  rainDelta: number;
  priceyCrop: CropId;
  priceyDelta: number;
  priceBias: Record<CropId, number>;
  flipped: Record<string, string[]>;
  activeTraits: Record<string, string[]>;
  festivalVariants: [string, string];
}

export const TRAIT_FLIP_CHANCE = 0.5;
export const YEAR_RAIN_BIAS = 0.12;
export const YEAR_PRICE_BIAS = 0.2;

export const FESTIVAL_VARIANTS = ['early', 'late', 'lantern_edge', 'lantern_mid'] as const;
export type FestivalVariant = (typeof FESTIVAL_VARIANTS)[number];

/** 某位居民第 i 个 trait 是否翻转（取 off）。 */
export function traitFlipped(seed: number, npcId: string, index: number): boolean {
  const rng = createRng(deriveSeed(seed, `trait:${npcId}:${index}`), 'trait');
  return rng.next() < TRAIT_FLIP_CHANCE;
}

export function activeTraitsFor(seed: number, npc: TraitNpcRef): string[] {
  return npc.personality.flippable.map((pair, index) =>
    traitFlipped(seed, npc.id, index) ? pair.off : pair.on,
  );
}

export function flippedTraitsFor(seed: number, npc: TraitNpcRef): string[] {
  const out: string[] = [];
  npc.personality.flippable.forEach((pair, index) => {
    if (traitFlipped(seed, npc.id, index)) out.push(pair.off);
  });
  return out;
}

export function hasTrait(seed: number, npc: TraitNpcRef, trait: string): boolean {
  return activeTraitsFor(seed, npc).includes(trait);
}

export function rainDeltaFor(seed: number): number {
  const rng = createRng(deriveSeed(seed, 'year:rain'), 'year');
  return Math.round((rng.next() * 2 - 1) * YEAR_RAIN_BIAS * 100) / 100;
}

export function priceBiasFor(seed: number): Record<CropId, number> {
  const rng = createRng(deriveSeed(seed, 'year:price'), 'year');
  const out = {} as Record<CropId, number>;
  for (const id of CROP_IDS) {
    out[id] = Math.round((1 + (rng.next() * 2 - 1) * YEAR_PRICE_BIAS) * 100) / 100;
  }
  return out;
}

export function priceyCropFor(seed: number, bias: Record<CropId, number>): CropId {
  let best: CropId = CROP_IDS[0];
  for (const id of CROP_IDS) {
    if (bias[id] > bias[best]) best = id;
  }
  return best;
}

export function festivalVariantsFor(seed: number): [string, string] {
  const rng = createRng(deriveSeed(seed, 'year:festival'), 'year');
  const pool = [...FESTIVAL_VARIANTS];
  const first = pool.splice(rng.next() * pool.length, 1)[0] ?? pool[0];
  const second = pool.splice(rng.next() * pool.length, 1)[0] ?? pool[0];
  return [first, second];
}

export function calendarFor(seed: number, npcs: readonly TraitNpcRef[]): YearCalendar {
  const priceBias = priceBiasFor(seed);
  const flipped: Record<string, string[]> = {};
  const activeTraits: Record<string, string[]> = {};
  for (const npc of npcs) {
    flipped[npc.id] = flippedTraitsFor(seed, npc);
    activeTraits[npc.id] = activeTraitsFor(seed, npc);
  }
  const pricey = priceyCropFor(seed, priceBias);
  return {
    seed,
    rainDelta: rainDeltaFor(seed),
    priceyCrop: pricey,
    priceyDelta: Math.round((priceBias[pricey] - 1) * 100) / 100,
    priceBias,
    flipped,
    activeTraits,
    festivalVariants: festivalVariantsFor(seed),
  };
}

export function calendarHeadline(calendar: YearCalendar, cropName: (id: CropId) => string): string[] {
  const lines: string[] = [];
  lines.push(calendar.rainDelta >= 0 ? '今年：雨多' : '今年：晴天多');
  lines.push(`${cropName(calendar.priceyCrop)}贵 ${Math.round(Math.abs(calendar.priceyDelta) * 100)}%`);
  for (const [npcId, traits] of Object.entries(calendar.flipped)) {
    if (traits.length === 0) continue;
    lines.push(`${npcId}·${traits.join('/')}`);
  }
  return lines;
}

/** 季节名（供台词与 UI 用）。 */
export function calendarSeasonName(season: number): string {
  return SEASON_NAMES[(season % 4) as 0 | 1 | 2 | 3];
}

/** 报价倍率：周棠「精打细算」时种子 +8%，翻转成「大手大脚」时 −8%。 */
export function shopTraitFactor(seed: number, npc: TraitNpcRef): number {
  const traits = activeTraitsFor(seed, npc);
  if (traits.includes('精打细算')) return 1.08;
  if (traits.includes('大手大脚')) return 0.92;
  return 1;
}

/** 口味随第二 trait 翻转：健忘把最爱降成喜欢，过目不忘把喜欢升成最爱。 */
export function tastesForCrop(
  seed: number,
  npc: TraitNpcRef,
  tastes: { loves: readonly string[]; likes: readonly string[]; dislikes: readonly string[] },
): { loves: string[]; likes: string[]; dislikes: string[] } {
  const loves = tastes.loves.slice();
  const likes = tastes.likes.slice();
  if (npc.personality.flippable.length > 1 && traitFlipped(seed, npc.id, 1)) {
    if (loves.length > 0 && !likes.includes(loves[0])) likes.push(loves[0]);
  } else if (likes.length > 0 && !loves.includes(likes[0])) {
    loves.push(likes[0]);
  }
  return { loves, likes, dislikes: tastes.dislikes.slice() };
}

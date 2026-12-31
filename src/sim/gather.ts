// v1/M2 采集、河边钓鱼与简单制作（设计文档 §2.5 动词清单、§8 v1「钓鱼、采集、简单制作」）。
// 全部确定性：同 seed + 同 day + 同区域得到同一些采集点。

import { createRng, deriveSeed } from './rng';
import { addItem, countItem, removeItem } from './inventory';
import { ENERGY_COST } from './constants';
import type { GameState, RegionId } from './state';

export interface GatherItemDef {
  id: string;
  name: string;
  price: number;
  night?: boolean;
  season?: number[];
}

export const GATHER_ITEMS: Record<string, GatherItemDef> = {
  wild_mint: { id: 'wild_mint', name: '野薄荷', price: 15 },
  river_reed: { id: 'river_reed', name: '河芦', price: 18 },
  wild_mushroom: { id: 'wild_mushroom', name: '野菇', price: 22 },
  resin: { id: 'resin', name: '树脂', price: 20 },
  hazelnut: { id: 'hazelnut', name: '榛子', price: 26 },
  honeycomb: { id: 'honeycomb', name: '蜂巢', price: 35 },
  silver_scale: { id: 'silver_scale', name: '银鳞', price: 45 },
  truffle: { id: 'truffle', name: '松露', price: 60 },
  moonlight_grass: { id: 'moonlight_grass', name: '月光草', price: 70, night: true },
  dew_drop: { id: 'dew_drop', name: '夜露', price: 80, night: true },
};

export const GATHER_ITEM_IDS = Object.keys(GATHER_ITEMS);

export const DAY_GATHER_ITEMS = [
  'wild_mint',
  'river_reed',
  'wild_mushroom',
  'resin',
  'hazelnut',
  'honeycomb',
  'silver_scale',
  'truffle',
] as const;

export const NIGHT_GATHER_ITEMS = ['moonlight_grass', 'dew_drop'] as const;

export function isGatherItem(item: string): boolean {
  return Object.prototype.hasOwnProperty.call(GATHER_ITEMS, item);
}

export function gatherItemName(item: string): string {
  return GATHER_ITEMS[item]?.name ?? item;
}

export const FISH_REGIONS: readonly RegionId[] = ['river'];
export const GATHER_REGIONS: readonly RegionId[] = ['farm', 'river', 'town', 'square'];

export const GATHER_SPOTS_PER_REGION = 4;

export interface GatherSpot {
  x: number;
  y: number;
  item: string;
  night: boolean;
}

function spotKey(region: RegionId, x: number, y: number): string {
  return `gather:${region}:${x}:${y}`;
}

/** 某区域当天的采集点。夜间点只在 22:00 后出现。 */
export function gatherSpots(seed: number, day: number, region: RegionId): GatherSpot[] {
  if (!GATHER_REGIONS.includes(region)) return [];
  const rng = createRng(deriveSeed(seed, `gather:${region}:${day}`), 'gather');
  const spots: GatherSpot[] = [];
  for (let i = 0; i < GATHER_SPOTS_PER_REGION; i += 1) {
    const x = 12 + rng.int(0, 36);
    const y = 12 + rng.int(0, 36);
    const night = i === GATHER_SPOTS_PER_REGION - 1;
    const item = night
      ? rng.pick(NIGHT_GATHER_ITEMS)
      : rng.pick(DAY_GATHER_ITEMS);
    spots.push({ x, y, item, night });
  }
  return spots;
}

export function isNightTime(minutes: number): boolean {
  return minutes >= 22 * 60;
}

/** 站在采集点上拾取。返回拾到的物品，或 null。 */
export function gatherAt(
  state: GameState,
  region: RegionId,
  x: number,
  y: number,
): string | null {
  const night = isNightTime(state.minutes);
  const spot = gatherSpots(state.seed, state.day, region).find(
    (s) => s.x === x && s.y === y && (s.night === night || !s.night),
  );
  if (!spot) return null;
  if (spot.night && !night) return null;
  const key = spotKey(region, x, y);
  if (state.flags[key] === state.day) return null;
  state.flags[key] = state.day;
  addItem(state, spot.item, 1);
  return spot.item;
}

// ── 钓鱼进度条 ─────────────────────────────────────────────

export interface FishingSession {
  active: boolean;
  cursor: number;
  zoneStart: number;
  zoneWidth: number;
  caught: string | null;
  failed: boolean;
}

export const FISH_ZONE_WIDTH = 0.24;
export const FISH_CURSOR_SPEED = 0.9; // 每秒走过的进度条比例
export const FISH_ITEMS = ['silver_scale', 'river_reed', 'wild_mint', 'honeycomb'] as const;

export function startFishing(seed: number, day: number, minutes: number): FishingSession {
  const rng = createRng(deriveSeed(seed, `fish:${day}:${Math.floor(minutes / 5)}`), 'fish');
  return {
    active: true,
    cursor: 0,
    zoneStart: rng.float(0.08, 0.68),
    zoneWidth: FISH_ZONE_WIDTH,
    caught: null,
    failed: false,
  };
}

export function tickFishing(session: FishingSession, seconds: number): void {
  if (!session.active || !Number.isFinite(seconds) || seconds <= 0) return;
  session.cursor = (session.cursor + seconds * FISH_CURSOR_SPEED) % 1;
}

export function fishingInZone(session: FishingSession): boolean {
  return session.cursor >= session.zoneStart && session.cursor <= session.zoneStart + session.zoneWidth;
}

/** 收杆：落在绿区内成功，否则失败。返回本次钓到的物品名。 */
export function reelFishing(session: FishingSession, seed: number, day: number): string | null {
  if (!session.active) return null;
  session.active = false;
  if (!fishingInZone(session)) {
    session.failed = true;
    return null;
  }
  const rng = createRng(deriveSeed(seed, `fish-catch:${day}:${Math.round(session.zoneStart * 1000)}`), 'fish');
  const item = rng.pick(FISH_ITEMS);
  session.caught = item;
  return item;
}

export interface FishResult {
  ok: boolean;
  item: string | null;
  message: string;
}

export function catchFish(state: GameState, item: string): FishResult {
  if (!isGatherItem(item)) return { ok: false, item: null, message: '什么也没钓到' };
  addItem(state, item, 1);
  return {
    ok: true,
    item,
    message: `钓到一条${gatherItemName(item)}（体力 -${ENERGY_COST.fish}）`,
  };
}

// ── 简单制作（背包 / 工作台） ───────────────────────────────

export interface RecipeDef {
  id: string;
  name: string;
  inputs: { item: string; count: number }[];
  output: { item: string; count: number };
  energy?: number;
}

export const RECIPES: readonly RecipeDef[] = [
  {
    id: 'herb_salve',
    name: '草药膏',
    inputs: [
      { item: 'wild_mint', count: 2 },
      { item: 'resin', count: 1 },
    ],
    output: { item: 'herb_salve', count: 1 },
  },
  {
    id: 'moon_tea',
    name: '月光茶',
    inputs: [
      { item: 'moonlight_grass', count: 1 },
      { item: 'dew_drop', count: 1 },
    ],
    output: { item: 'moon_tea', count: 1 },
  },
  {
    id: 'berry_jam',
    name: '果酱',
    inputs: [
      { item: 'honeycomb', count: 1 },
      { item: 'hazelnut', count: 2 },
    ],
    output: { item: 'berry_jam', count: 1 },
  },
];

export const CRAFTED_ITEMS: Record<string, { name: string; price: number }> = {
  herb_salve: { name: '草药膏', price: 45 },
  moon_tea: { name: '月光茶', price: 160 },
  berry_jam: { name: '果酱', price: 70 },
};

export function recipeById(id: string): RecipeDef | undefined {
  return RECIPES.find((recipe) => recipe.id === id);
}

export function canCraft(state: GameState, recipe: RecipeDef): boolean {
  return recipe.inputs.every((input) => countItem(state, input.item) >= input.count);
}

export function craft(state: GameState, recipeId: string): { ok: boolean; message: string } {
  const recipe = recipeById(recipeId);
  if (!recipe) return { ok: false, message: '没有这个配方' };
  if (!canCraft(state, recipe)) return { ok: false, message: `材料不够做${recipe.name}` };
  for (const input of recipe.inputs) removeItem(state, input.item, input.count);
  addItem(state, recipe.output.item, recipe.output.count);
  return { ok: true, message: `做好了${(recipe.output.count > 1 ? recipe.output.count + '份' : '')}${recipe.name}` };
}

export function itemPrice(item: string): number | null {
  if (isGatherItem(item)) return GATHER_ITEMS[item].price;
  return CRAFTED_ITEMS[item]?.price ?? null;
}

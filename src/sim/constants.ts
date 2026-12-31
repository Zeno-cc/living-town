// 时间、经济与节奏数值（设计文档 §2）。

import type { CropDef, CropId, Facing, Season } from './state';

export const DAYS_PER_SEASON = 28;
export const SEASONS_PER_YEAR = 4;
export const DAYS_PER_YEAR = DAYS_PER_SEASON * SEASONS_PER_YEAR;

export const DAY_START_MINUTES = 6 * 60;
export const DAY_END_MINUTES = 24 * 60;
export const GAME_HOURS_PER_DAY = (DAY_END_MINUTES - DAY_START_MINUTES) / 60;
export const REAL_MS_PER_DAY = 8 * 60 * 1000;
export const GAME_MINUTES_PER_REAL_MS =
  (DAY_END_MINUTES - DAY_START_MINUTES) / REAL_MS_PER_DAY;

// v1 六个区域，每区 64×64；存档用 region * 4096 + y * 64 + x 做稀疏 key。
export const REGION_SIZE = 64;
export const REGION_COUNT = 6;
export const MAP_W = 128;
export const MAP_H = (REGION_COUNT * REGION_SIZE * REGION_SIZE) / MAP_W; // 192
export const MAP_TILE_COUNT = MAP_W * MAP_H;

export const WEATHER = {
  rainChance: 0.3,
} as const;

export const PRICE_SWING = 0.2;

export const FESTIVAL = {
  dayOfSeason: 7,
  startMinutes: 10 * 60,
  endMinutes: 16 * 60,
  durationMs: 60_000,
  stallCount: 6,
  orderCount: 5,
  goldPerOrder: 25,
  allOrdersBonus: 50,
  heartsReward: 1,
} as const;

export const SAVE_SLOTS = 3;

export const MAX_ENERGY = 100;
export const STARTING_GOLD = 500;
export const STARTING_ENERGY = MAX_ENERGY;
export const STARTING_DAY = 1;
export const STARTING_MINUTES = DAY_START_MINUTES;
export const STARTING_SEEDS = 6;
export const STARTING_FACING: Facing = 'down';
export const PLAYER_START = { x: 64, y: 64 } as const;

export const ENERGY_COST = {
  hoe: 2,
  water: 1,
  harvest: 1,
  chop: 4,
  fish: 5,
} as const;

export const ENERGY_RESTORE = {
  bread: 15,
  meal: 40,
} as const;

export const LATE_NIGHT = {
  fromMinutes: 22 * 60,
  penaltyPerHour: 5,
  maxPenalty: 20,
} as const;

export const COLLAPSE_GOLD_PENALTY = 10;

export const SHOP = {
  openMinutes: 9 * 60,
  closeMinutes: 17 * 60,
} as const;

export const SHIP_BOX = {
  deadlineMinutes: 20 * 60,
  payoutMinutes: 6 * 60,
} as const;

export const CROP_STAGES = 4;

export const MAX_HEART = 10;

export const GIFT = {
  maxPerDay: 1,
  correctDelta: 2,
  wrongDelta: -0.5,
  repeatFrom: 4,
  repeatDelta: 0.5,
} as const;

export const HEART_UNLOCKS = {
  discount5: 2,
  personalQuest: 4,
  discount10: 6,
  festivalInvite: 8,
} as const;

export const SHOP_DISCOUNT_5 = 0.05;
export const SHOP_DISCOUNT_10 = 0.1;

export const BACKPACK = {
  start: 12,
  expanded: 20,
  expansionCost: 500,
} as const;

export const QUEST_REWARD = {
  min: 80,
  max: 200,
  unlockAfterDone: 3,
} as const;

export const RUMOR = {
  defaultTtl: 3,
  confidenceDecay: 0.8,
  confidenceFloor: 0.2,
  observedConfidence: 0.9,
  inferredConfidence: 0.7,
  seedImportance: 7,
} as const;

export const SEASON_NAMES: Record<Season, string> = {
  0: '春',
  1: '夏',
  2: '秋',
  3: '冬',
};

export const CROPS: Record<CropId, CropDef> = {
  parsnip: {
    id: 'parsnip',
    season: 0,
    name: '防风草',
    seasons: [0],
    seedPrice: 8,
    days: 3,
    yield: 1,
    price: 20,
  },
  potato: {
    id: 'potato',
    season: 0,
    name: '土豆',
    seasons: [0, 1],
    seedPrice: 20,
    days: 5,
    yield: 1,
    price: 50,
  },
  strawberry: {
    id: 'strawberry',
    season: 1,
    name: '草莓',
    seasons: [1],
    seedPrice: 45,
    days: 8,
    yield: 2,
    price: 35,
  },
  blueberry: {
    id: 'blueberry',
    season: 1,
    name: '蓝莓',
    seasons: [1],
    seedPrice: 30,
    days: 6,
    yield: 2,
    price: 25,
  },
  corn: {
    id: 'corn',
    season: 2,
    name: '玉米',
    seasons: [2],
    seedPrice: 25,
    days: 7,
    yield: 1,
    price: 60,
  },
  pumpkin: {
    id: 'pumpkin',
    season: 2,
    name: '南瓜',
    seasons: [2],
    seedPrice: 60,
    days: 10,
    yield: 1,
    price: 150,
  },
};

export const CROP_IDS = Object.keys(CROPS) as CropId[];

export function seasonOfDay(day: number): Season {
  return (Math.floor((day - 1) / DAYS_PER_SEASON) % SEASONS_PER_YEAR) as Season;
}

export function weekOfDay(day: number): number {
  return Math.floor((day - 1) / 7) + 1;
}

export function cropNetProfit(def: CropDef): number {
  return def.price * def.yield - def.seedPrice;
}

export function cropGoldPerDay(def: CropDef): number {
  return cropNetProfit(def) / def.days;
}

// 耕种状态机 raw → tilled → seeded → grown → harvestable（设计文档 §2.2、§2.3）。

import { CROPS, CROP_STAGES, DAYS_PER_SEASON, ENERGY_COST, MAP_TILE_COUNT, seasonOfDay } from './constants';
import { spendEnergy } from './energy';
import { addItem, canAdd, hasItem, removeItem } from './inventory';
import type { CropId, CropState, GameState, Season, TileState } from './state';

export type TilePhase = 'raw' | 'tilled' | 'seeded' | 'grown' | 'harvestable';

export interface GrowthReport {
  grown: number;
  withered: number[];
}

const FARMABLE_KINDS = ['grass', 'soil'] as const;

export function seedItemId(crop: CropId): string {
  return `${crop}_seed`;
}

export function tilePhase(tile: TileState | undefined): TilePhase {
  if (!tile || !tile.tilled) return 'raw';
  if (!tile.crop) return 'tilled';
  if (tile.crop.stage === 0) return 'seeded';
  if (tile.crop.stage >= CROP_STAGES) return 'harvestable';
  return 'grown';
}

export function stageFor(daysGrown: number, days: number): CropState['stage'] {
  if (daysGrown >= days) return 4;
  if (daysGrown <= 0) return 0;
  const stage = Math.floor((daysGrown / days) * CROP_STAGES);
  return Math.min(3, Math.max(0, stage)) as CropState['stage'];
}

export function isHarvestable(tile: TileState | undefined): boolean {
  return tilePhase(tile) === 'harvestable';
}

function isValidTileIndex(index: number): boolean {
  return Number.isInteger(index) && index >= 0 && index < MAP_TILE_COUNT;
}

function farmableKind(tile: TileState): boolean {
  if (tile.kind === undefined) return true;
  return (FARMABLE_KINDS as readonly string[]).includes(tile.kind);
}

export function till(state: GameState, tileIndex: number): boolean {
  if (!isValidTileIndex(tileIndex)) return false;
  const existing = state.tiles[tileIndex];
  if (existing && (existing.tilled || existing.crop)) return false;
  if (existing && !farmableKind(existing)) return false;
  if (!spendEnergy(state, ENERGY_COST.hoe)) return false;
  const tile: TileState = existing ?? {};
  tile.tilled = true;
  tile.watered = false;
  state.tiles[tileIndex] = tile;
  return true;
}

export function plant(state: GameState, tileIndex: number, cropId: CropId): boolean {
  if (!isValidTileIndex(tileIndex)) return false;
  const tile = state.tiles[tileIndex];
  if (!tile || !tile.tilled || tile.crop) return false;
  const def = CROPS[cropId];
  if (!def) return false;
  if (!def.seasons.includes(seasonOfDay(state.day))) return false;
  const seed = seedItemId(cropId);
  if (!hasItem(state, seed, 1)) return false;
  removeItem(state, seed, 1);
  tile.crop = { crop: cropId, stage: 0, daysGrown: 0 };
  tile.watered = false;
  return true;
}

export function water(state: GameState, tileIndex: number): boolean {
  if (!isValidTileIndex(tileIndex)) return false;
  const tile = state.tiles[tileIndex];
  if (!tile || !tile.tilled || tile.watered) return false;
  if (!spendEnergy(state, ENERGY_COST.water)) return false;
  tile.watered = true;
  return true;
}

export function harvest(
  state: GameState,
  tileIndex: number,
): { crop: CropId; count: number } | null {
  if (!isValidTileIndex(tileIndex)) return null;
  const tile = state.tiles[tileIndex];
  if (!tile || !tile.crop || tile.crop.stage < CROP_STAGES) return null;
  const def = CROPS[tile.crop.crop];
  if (!canAdd(state, def.id, def.yield)) return null;
  if (!spendEnergy(state, ENERGY_COST.harvest)) return null;
  const leftover = addItem(state, def.id, def.yield);
  if (leftover > 0) return null;
  tile.crop = undefined;
  tile.watered = false;
  return { crop: def.id, count: def.yield };
}

export function growCrops(state: GameState, nextSeason: Season = seasonOfDay(state.day)): GrowthReport {
  const report: GrowthReport = { grown: 0, withered: [] };
  for (const [key, tile] of Object.entries(state.tiles)) {
    if (!tile.crop) continue;
    const def = CROPS[tile.crop.crop];
    if (!def.seasons.includes(nextSeason)) {
      tile.crop = undefined;
      tile.watered = false;
      report.withered.push(Number(key));
      continue;
    }
    if (tile.watered) {
      tile.crop.daysGrown += 1;
      tile.crop.stage = stageFor(tile.crop.daysGrown, def.days);
      report.grown += 1;
    }
    tile.watered = false;
  }
  report.withered.sort((a, b) => a - b);
  return report;
}

export function isSeasonEnd(day: number): boolean {
  return (day - 1) % DAYS_PER_SEASON === DAYS_PER_SEASON - 1;
}

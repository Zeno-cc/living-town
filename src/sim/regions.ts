// 区域表与存档 tile key（v1 六区域，每区 64×64）。
// tile key = regionIndex * 4096 + y * 64 + x，落在 MAP_TILE_COUNT 内。

import { REGION_SIZE } from './constants';
import type { GameState, RegionId, TileState } from './state';

export const REGION_IDS: readonly RegionId[] = [
  'farm',
  'town',
  'shop',
  'tavern',
  'river',
  'square',
];

export const REGION_NAMES: Record<RegionId, string> = {
  farm: '农场',
  town: '镇中心',
  shop: '杂货店',
  tavern: '酒馆',
  river: '河边',
  square: '广场',
};

export const REGION_FLAG = 'region';

export function regionIndex(region: RegionId): number {
  return REGION_IDS.indexOf(region);
}

export function isRegionId(value: unknown): value is RegionId {
  return typeof value === 'string' && (REGION_IDS as readonly string[]).includes(value);
}

export function regionTileKey(region: RegionId, x: number, y: number): number {
  return regionIndex(region) * REGION_SIZE * REGION_SIZE + y * REGION_SIZE + x;
}

export function regionOfTileKey(key: number): RegionId {
  const index = Math.floor(key / (REGION_SIZE * REGION_SIZE));
  return REGION_IDS[index] ?? 'farm';
}

export function regionOfState(state: GameState): RegionId {
  const index = state.flags[REGION_FLAG] ?? 0;
  return REGION_IDS[index] ?? 'farm';
}

export function setRegionOfState(state: GameState, region: RegionId): void {
  state.flags[REGION_FLAG] = regionIndex(region);
}

/** 当前区域里被改过的格子。 */
export function regionTiles(
  state: GameState,
  region: RegionId,
): { x: number; y: number; key: number; tile: TileState }[] {
  const base = regionIndex(region) * REGION_SIZE * REGION_SIZE;
  const out: { x: number; y: number; key: number; tile: TileState }[] = [];
  for (const [rawKey, tile] of Object.entries(state.tiles)) {
    const key = Number(rawKey);
    if (key < base || key >= base + REGION_SIZE * REGION_SIZE) continue;
    const local = key - base;
    out.push({ x: local % REGION_SIZE, y: Math.floor(local / REGION_SIZE), key, tile });
  }
  return out;
}

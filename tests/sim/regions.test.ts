import { describe, expect, it } from 'vitest';
import { REGION_COUNT, REGION_SIZE } from '../../src/sim/constants';
import {
  REGION_FLAG,
  REGION_IDS,
  REGION_NAMES,
  isRegionId,
  regionIndex,
  regionOfState,
  regionOfTileKey,
  regionTileKey,
  regionTiles,
  setRegionOfState,
} from '../../src/sim/regions';
import { createNewSave } from '../../src/sim/save';

describe('region table', () => {
  it('lists the six v1 regions with Chinese names', () => {
    expect(REGION_IDS).toHaveLength(REGION_COUNT);
    expect(REGION_IDS).toEqual(['farm', 'town', 'shop', 'tavern', 'river', 'square']);
    for (const region of REGION_IDS) {
      expect(REGION_NAMES[region].length).toBeGreaterThan(0);
      expect(regionIndex(region)).toBeGreaterThanOrEqual(0);
    }
    expect(isRegionId('farm')).toBe(true);
    expect(isRegionId('moon')).toBe(false);
    expect(isRegionId(3)).toBe(false);
  });

  it('gives every region its own 64x64 tile block', () => {
    const keys = new Set<number>();
    for (const region of REGION_IDS) {
      for (const [x, y] of [
        [0, 0],
        [63, 63],
        [12, 40],
      ] as const) {
        const key = regionTileKey(region, x, y);
        expect(keys.has(key)).toBe(false);
        keys.add(key);
        expect(regionOfTileKey(key)).toBe(region);
        expect(key).toBeGreaterThanOrEqual(0);
        expect(key).toBeLessThan(REGION_COUNT * REGION_SIZE * REGION_SIZE);
      }
    }
    expect(regionTileKey('farm', 7, 3)).toBe(3 * REGION_SIZE + 7);
  });

  it('falls back to farm for unknown keys and regions', () => {
    expect(regionOfTileKey(999999)).toBe('farm');
    const state = createNewSave(1, 1);
    state.flags[REGION_FLAG] = 99;
    expect(regionOfState(state)).toBe('farm');
  });

  it('stores and reads the current region through flags', () => {
    const state = createNewSave(1, 1);
    expect(regionOfState(state)).toBe('farm');
    setRegionOfState(state, 'square');
    expect(regionOfState(state)).toBe('square');
    expect(state.flags[REGION_FLAG]).toBe(regionIndex('square'));
  });

  it('filters modified tiles to the requested region', () => {
    const state = createNewSave(1, 1);
    state.tiles[regionTileKey('farm', 1, 1)] = { tilled: true };
    state.tiles[regionTileKey('town', 2, 2)] = { tilled: true };
    state.tiles[regionTileKey('square', 5, 6)] = { tilled: true };
    const town = regionTiles(state, 'town');
    expect(town).toHaveLength(1);
    expect(town[0].x).toBe(2);
    expect(town[0].y).toBe(2);
    expect(town[0].key).toBe(regionTileKey('town', 2, 2));
    expect(regionTiles(state, 'river')).toEqual([]);
  });
});

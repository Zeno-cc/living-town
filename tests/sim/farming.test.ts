import { describe, expect, it } from 'vitest';
import { STARTING_SEEDS } from '../../src/sim/constants';
import {
  growCrops,
  harvest,
  isHarvestable,
  isSeasonEnd,
  plant,
  seedItemId,
  stageFor,
  tilePhase,
  till,
  water,
} from '../../src/sim/farming';
import { createNewSave } from '../../src/sim/save';
import type { GameState } from '../../src/sim/state';

function fresh(): GameState {
  return createNewSave(7, 1);
}

function plantedTilled(): GameState {
  const state = fresh();
  state.tiles[10] = { tilled: true, watered: false };
  return state;
}

describe('tile phase', () => {
  it('maps empty, tilled and crop stages', () => {
    expect(tilePhase(undefined)).toBe('raw');
    expect(tilePhase({})).toBe('raw');
    expect(tilePhase({ watered: true })).toBe('raw');
    expect(tilePhase({ tilled: true })).toBe('tilled');
    expect(tilePhase({ tilled: true, crop: { crop: 'parsnip', stage: 0, daysGrown: 0 } })).toBe('seeded');
    expect(tilePhase({ tilled: true, crop: { crop: 'parsnip', stage: 2, daysGrown: 2 } })).toBe('grown');
    expect(tilePhase({ tilled: true, crop: { crop: 'parsnip', stage: 4, daysGrown: 3 } })).toBe('harvestable');
  });

  it('reports harvestability', () => {
    expect(isHarvestable(undefined)).toBe(false);
    expect(isHarvestable({ tilled: true })).toBe(false);
    expect(isHarvestable({ tilled: true, crop: { crop: 'parsnip', stage: 4, daysGrown: 3 } })).toBe(true);
  });
});

describe('stageFor', () => {
  it('clamps early and late growth', () => {
    expect(stageFor(0, 3)).toBe(0);
    expect(stageFor(-1, 3)).toBe(0);
    expect(stageFor(3, 3)).toBe(4);
    expect(stageFor(9, 3)).toBe(4);
  });

  it('spreads intermediate growth across stages 1..3', () => {
    expect(stageFor(1, 3)).toBe(1);
    expect(stageFor(2, 3)).toBe(2);
    expect(stageFor(1, 10)).toBe(0);
    expect(stageFor(9, 10)).toBe(3);
  });
});

describe('till', () => {
  it('creates a tilled tile and spends energy', () => {
    const state = fresh();
    expect(till(state, 12)).toBe(true);
    expect(state.tiles[12]).toEqual({ tilled: true, watered: false });
    expect(state.energy).toBe(98);
  });

  it('accepts grass and soil tiles', () => {
    const state = fresh();
    state.tiles[1] = { kind: 'grass' };
    state.tiles[2] = { kind: 'soil', decor: 2 };
    expect(till(state, 1)).toBe(true);
    expect(till(state, 2)).toBe(true);
    expect(state.tiles[2].decor).toBe(2);
  });

  it('rejects invalid indexes and non-farmable tiles', () => {
    const state = fresh();
    expect(till(state, -1)).toBe(false);
    expect(till(state, 1.5)).toBe(false);
    expect(till(state, 999999)).toBe(false);
    state.tiles[3] = { kind: 'water' };
    state.tiles[4] = { kind: 'stone' };
    expect(till(state, 3)).toBe(false);
    expect(till(state, 4)).toBe(false);
    expect(state.energy).toBe(100);
  });

  it('rejects already tilled tiles and crops', () => {
    const state = plantedTilled();
    state.tiles[11] = { kind: 'grass', crop: { crop: 'parsnip', stage: 0, daysGrown: 0 } };
    expect(till(state, 10)).toBe(false);
    expect(till(state, 11)).toBe(false);
  });

  it('rejects when energy is insufficient', () => {
    const state = fresh();
    state.energy = 1;
    expect(till(state, 5)).toBe(false);
    expect(state.tiles[5]).toBeUndefined();
    expect(state.energy).toBe(1);
  });
});

describe('plant', () => {
  it('consumes a seed and starts stage 0', () => {
    const state = plantedTilled();
    expect(plant(state, 10, 'parsnip')).toBe(true);
    expect(state.tiles[10].crop).toEqual({ crop: 'parsnip', stage: 0, daysGrown: 0 });
    expect(state.inventory.find((s) => s.item === seedItemId('parsnip'))?.count).toBe(STARTING_SEEDS - 1);
  });

  it('rejects untilled, occupied, out-of-season and unseeded attempts', () => {
    const state = plantedTilled();
    expect(plant(state, 99, 'parsnip')).toBe(false);
    expect(plant(state, 10, 'parsnip')).toBe(true);
    expect(plant(state, 10, 'parsnip')).toBe(false);
    expect(plant(state, 20, 'parsnip')).toBe(false);
    state.day = 85;
    state.tiles[30] = { tilled: true };
    expect(plant(state, 30, 'parsnip')).toBe(false);
    expect(plant(state, 30, 'corn')).toBe(false);
    state.inventory = [];
    state.tiles[40] = { tilled: true };
    expect(plant(state, 40, 'parsnip')).toBe(false);
  });

  it('rejects unknown crop ids', () => {
    const state = plantedTilled();
    expect(plant(state, 10, 'nope' as never)).toBe(false);
  });
});

describe('water', () => {
  it('waters tilled soil once per day', () => {
    const state = plantedTilled();
    expect(water(state, 10)).toBe(true);
    expect(state.tiles[10].watered).toBe(true);
    expect(state.energy).toBe(99);
    expect(water(state, 10)).toBe(false);
    expect(state.energy).toBe(99);
  });

  it('rejects raw tiles, invalid indexes and low energy', () => {
    const state = plantedTilled();
    expect(water(state, -5)).toBe(false);
    expect(water(state, 20)).toBe(false);
    expect(water(state, 999999)).toBe(false);
    state.energy = 0;
    expect(water(state, 10)).toBe(false);
  });
});

describe('harvest', () => {
  it('yields crops and clears the tile when mature', () => {
    const state = fresh();
    state.tiles[10] = { tilled: true, watered: true, crop: { crop: 'parsnip', stage: 4, daysGrown: 3 } };
    const result = harvest(state, 10);
    expect(result).toEqual({ crop: 'parsnip', count: 1 });
    expect(state.tiles[10].crop).toBeUndefined();
    expect(state.tiles[10].tilled).toBe(true);
    expect(state.tiles[10].watered).toBe(false);
    expect(state.energy).toBe(99);
    expect(state.inventory.find((s) => s.item === 'parsnip')?.count).toBe(1);
  });

  it('yields multi-harvest crops by definition', () => {
    const state = fresh();
    state.day = 29;
    state.tiles[10] = { tilled: true, crop: { crop: 'strawberry', stage: 4, daysGrown: 8 } };
    const result = harvest(state, 10);
    expect(result).toEqual({ crop: 'strawberry', count: 2 });
    expect(state.inventory.find((s) => s.item === 'strawberry')?.count).toBe(2);
  });

  it('rejects immature, empty and invalid tiles', () => {
    const state = fresh();
    expect(harvest(state, -1)).toBeNull();
    expect(harvest(state, 1.2)).toBeNull();
    expect(harvest(state, 10)).toBeNull();
    state.tiles[11] = { tilled: true, crop: { crop: 'parsnip', stage: 3, daysGrown: 2 } };
    expect(harvest(state, 11)).toBeNull();
    expect(harvest(state, 999999)).toBeNull();
  });

  it('rejects harvest when energy is empty or the backpack is full', () => {
    const state = fresh();
    state.tiles[10] = { tilled: true, crop: { crop: 'parsnip', stage: 4, daysGrown: 3 } };
    state.energy = 0;
    expect(harvest(state, 10)).toBeNull();
    expect(state.tiles[10].crop).toBeDefined();

    state.energy = 100;
    state.inventory = [];
    for (let i = 0; i < 12; i += 1) {
      state.inventory.push({ item: `junk_${i}`, count: 1 });
    }
    expect(harvest(state, 10)).toBeNull();
    expect(state.tiles[10].crop).toBeDefined();
    expect(state.energy).toBe(100);
  });
});

describe('growCrops', () => {
  it('advances watered crops and clears watering', () => {
    const state = fresh();
    state.tiles[1] = { tilled: true, watered: true, crop: { crop: 'parsnip', stage: 0, daysGrown: 0 } };
    state.tiles[2] = { tilled: true, watered: false, crop: { crop: 'parsnip', stage: 0, daysGrown: 0 } };
    state.tiles[3] = { tilled: true };
    const report = growCrops(state);
    expect(report.grown).toBe(1);
    expect(state.tiles[1].crop?.daysGrown).toBe(1);
    expect(state.tiles[1].crop?.stage).toBe(1);
    expect(state.tiles[2].crop?.daysGrown).toBe(0);
  });

  it('matures a parsnip after three watered days', () => {
    const state = fresh();
    state.tiles[1] = { tilled: true, watered: true, crop: { crop: 'parsnip', stage: 0, daysGrown: 0 } };
    for (let day = 1; day <= 3; day += 1) {
      state.tiles[1].watered = true;
      growCrops(state);
    }
    expect(state.tiles[1].crop).toEqual({ crop: 'parsnip', stage: 4, daysGrown: 3 });
  });

  it('withers crops that cannot grow in the next season', () => {
    const state = fresh();
    state.day = 28;
    state.tiles[7] = { tilled: true, watered: true, crop: { crop: 'parsnip', stage: 3, daysGrown: 2 } };
    state.tiles[8] = { tilled: true, watered: true, crop: { crop: 'potato', stage: 1, daysGrown: 1 } };
    const report = growCrops(state, 1);
    expect(report.withered).toEqual([7]);
    expect(report.grown).toBe(1);
    expect(state.tiles[7].crop).toBeUndefined();
    expect(state.tiles[8].crop?.daysGrown).toBe(2);
  });
});

describe('season helpers', () => {
  it('detects season end days', () => {
    expect(isSeasonEnd(1)).toBe(false);
    expect(isSeasonEnd(27)).toBe(false);
    expect(isSeasonEnd(28)).toBe(true);
    expect(isSeasonEnd(56)).toBe(true);
  });

  it('builds seed item ids', () => {
    expect(seedItemId('parsnip')).toBe('parsnip_seed');
  });
});

import { describe, expect, it } from 'vitest';
import {
  CROP_IDS,
  CROPS,
  CROP_STAGES,
  DAYS_PER_SEASON,
  DAYS_PER_YEAR,
  DAY_END_MINUTES,
  DAY_START_MINUTES,
  ENERGY_COST,
  ENERGY_RESTORE,
  GAME_HOURS_PER_DAY,
  GAME_MINUTES_PER_REAL_MS,
  LATE_NIGHT,
  MAP_TILE_COUNT,
  MAP_W,
  MAP_H,
  MAX_ENERGY,
  REAL_MS_PER_DAY,
  SHOP,
  cropGoldPerDay,
  cropNetProfit,
  seasonOfDay,
  weekOfDay,
} from '../../src/sim/constants';

describe('time constants', () => {
  it('maps one game day to 8 real minutes', () => {
    expect(REAL_MS_PER_DAY).toBe(8 * 60 * 1000);
    expect(GAME_MINUTES_PER_REAL_MS * REAL_MS_PER_DAY).toBe(
      DAY_END_MINUTES - DAY_START_MINUTES,
    );
    expect(GAME_HOURS_PER_DAY).toBe(18);
    expect(DAY_START_MINUTES).toBe(360);
    expect(DAY_END_MINUTES).toBe(1440);
  });

  it('uses 28-day seasons and a 112-day year', () => {
    expect(DAYS_PER_SEASON).toBe(28);
    expect(DAYS_PER_YEAR).toBe(112);
  });

  it('derives seasons from the day number', () => {
    expect(seasonOfDay(1)).toBe(0);
    expect(seasonOfDay(28)).toBe(0);
    expect(seasonOfDay(29)).toBe(1);
    expect(seasonOfDay(56)).toBe(1);
    expect(seasonOfDay(57)).toBe(2);
    expect(seasonOfDay(84)).toBe(2);
    expect(seasonOfDay(85)).toBe(3);
    expect(seasonOfDay(112)).toBe(3);
    expect(seasonOfDay(113)).toBe(0);
  });

  it('derives weeks from the day number', () => {
    expect(weekOfDay(1)).toBe(1);
    expect(weekOfDay(7)).toBe(1);
    expect(weekOfDay(8)).toBe(2);
    expect(weekOfDay(29)).toBe(5);
  });
});

describe('map and energy constants', () => {
  it('reserves tile space for six 64x64 regions', () => {
    expect(MAP_W).toBe(128);
    expect(MAP_H).toBe(192);
    expect(MAP_TILE_COUNT).toBe(6 * 64 * 64);
  });

  it('matches the §2.2 energy table', () => {
    expect(MAX_ENERGY).toBe(100);
    expect(ENERGY_COST).toEqual({ hoe: 2, water: 1, harvest: 1, chop: 4, fish: 5 });
    expect(ENERGY_RESTORE).toEqual({ bread: 15, meal: 40 });
  });

  it('caps late-night energy penalty at 20', () => {
    expect(LATE_NIGHT.fromMinutes).toBe(22 * 60);
    expect(LATE_NIGHT.penaltyPerHour).toBe(5);
    expect(LATE_NIGHT.maxPenalty).toBe(20);
    expect(LATE_NIGHT.penaltyPerHour * 4).toBe(LATE_NIGHT.maxPenalty);
  });

  it('sets shop hours to 09:00-17:00', () => {
    expect(SHOP.openMinutes).toBe(540);
    expect(SHOP.closeMinutes).toBe(1020);
  });
});

describe('crop table', () => {
  it('has four growth stages', () => {
    expect(CROP_STAGES).toBe(4);
  });

  it('lists all six crops', () => {
    expect(CROP_IDS).toHaveLength(6);
    expect(CROP_IDS).toEqual([
      'parsnip',
      'potato',
      'strawberry',
      'blueberry',
      'corn',
      'pumpkin',
    ]);
    for (const id of CROP_IDS) {
      expect(CROPS[id].id).toBe(id);
    }
  });

  it('matches seed price, days, yield, price and net profit', () => {
    const expected = [
      { id: 'parsnip', seedPrice: 8, days: 3, yield: 1, price: 20, net: 12 },
      { id: 'potato', seedPrice: 20, days: 5, yield: 1, price: 50, net: 30 },
      { id: 'strawberry', seedPrice: 45, days: 8, yield: 2, price: 35, net: 25 },
      { id: 'blueberry', seedPrice: 30, days: 6, yield: 2, price: 25, net: 20 },
      { id: 'corn', seedPrice: 25, days: 7, yield: 1, price: 60, net: 35 },
      { id: 'pumpkin', seedPrice: 60, days: 10, yield: 1, price: 150, net: 90 },
    ] as const;

    for (const row of expected) {
      const def = CROPS[row.id];
      expect(def.seedPrice).toBe(row.seedPrice);
      expect(def.days).toBe(row.days);
      expect(def.yield).toBe(row.yield);
      expect(def.price).toBe(row.price);
      expect(cropNetProfit(def)).toBe(row.net);
    }
  });

  it('keeps the documented gold-per-day anchors', () => {
    expect(cropGoldPerDay(CROPS.parsnip)).toBeCloseTo(4.0, 1);
    expect(cropGoldPerDay(CROPS.potato)).toBeCloseTo(6.0, 1);
    expect(cropGoldPerDay(CROPS.strawberry)).toBeCloseTo(3.1, 1);
    expect(cropGoldPerDay(CROPS.blueberry)).toBeCloseTo(3.3, 1);
    expect(cropGoldPerDay(CROPS.corn)).toBeCloseTo(5.0, 1);
    expect(cropGoldPerDay(CROPS.pumpkin)).toBeCloseTo(9.0, 1);
  });

  it('assigns season availability', () => {
    expect(CROPS.parsnip.season).toBe(0);
    expect(CROPS.strawberry.season).toBe(1);
    expect(CROPS.pumpkin.season).toBe(2);
    expect(CROPS.parsnip.seasons).toEqual([0]);
    expect(CROPS.potato.seasons).toEqual([0, 1]);
    expect(CROPS.strawberry.seasons).toEqual([1]);
    expect(CROPS.blueberry.seasons).toEqual([1]);
    expect(CROPS.corn.seasons).toEqual([2]);
    expect(CROPS.pumpkin.seasons).toEqual([2]);
  });
});

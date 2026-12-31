import { describe, expect, it } from 'vitest';
import { advanceMinutes, endDay, seasonOf, sleep, weekOf } from '../../src/sim/clock';
import { DAY_END_MINUTES, DAY_START_MINUTES, MAX_ENERGY, STARTING_GOLD } from '../../src/sim/constants';
import { createNewSave } from '../../src/sim/save';
import { sellPriceFor } from '../../src/sim/pricing';
import { weatherForDay } from '../../src/sim/weather';
import type { GameState } from '../../src/sim/state';

function fresh(): GameState {
  return createNewSave(42, 1700000000000);
}

describe('clock minute advance', () => {
  it('adds minutes within a day', () => {
    const state = fresh();
    const reports = advanceMinutes(state, 90);
    expect(reports).toEqual([]);
    expect(state.minutes).toBe(DAY_START_MINUTES + 90);
    expect(state.day).toBe(1);
  });

  it('treats zero minutes as a no-op', () => {
    const state = fresh();
    expect(advanceMinutes(state, 0)).toEqual([]);
    expect(state.minutes).toBe(DAY_START_MINUTES);
  });

  it('rejects negative or non-finite deltas', () => {
    const state = fresh();
    expect(() => advanceMinutes(state, -1)).toThrow(RangeError);
    expect(() => advanceMinutes(state, Number.NaN)).toThrow(RangeError);
    expect(() => advanceMinutes(state, Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });

  it('reaches 24:00 and collapses into the next day', () => {
    const state = fresh();
    const reports = advanceMinutes(state, DAY_END_MINUTES - DAY_START_MINUTES);
    expect(reports).toHaveLength(1);
    const report = reports[0];
    expect(report.collapsed).toBe(true);
    expect(report.collapsePenalty).toBe(10);
    expect(report.day).toBe(2);
    expect(report.lateNightPenalty).toBe(10);
    expect(report.energyCap).toBe(MAX_ENERGY - 10);
    expect(state.day).toBe(2);
    expect(state.minutes).toBe(DAY_START_MINUTES);
    expect(state.gold).toBe(STARTING_GOLD - 10);
    expect(state.energy).toBe(MAX_ENERGY - 10);
  });

  it('caps the collapse penalty at the remaining gold', () => {
    const state = fresh();
    state.gold = 4;
    const report = advanceMinutes(state, 1080)[0];
    expect(report.collapsePenalty).toBe(4);
    expect(state.gold).toBe(0);
  });

  it('rolls over multiple days when advancing past midnight repeatedly', () => {
    const state = fresh();
    const reports = advanceMinutes(state, 18 * 60 * 3);
    expect(reports).toHaveLength(3);
    expect(state.day).toBe(4);
    expect(state.minutes).toBe(DAY_START_MINUTES);
    expect(state.gold).toBe(STARTING_GOLD - 30);
  });

  it('keeps the leftover minutes after rollover', () => {
    const state = fresh();
    state.minutes = DAY_END_MINUTES;
    const reports = advanceMinutes(state, 30);
    expect(reports).toHaveLength(1);
    expect(state.day).toBe(2);
    expect(state.minutes).toBe(DAY_START_MINUTES + 30);
  });

  it('handles a collapse when minutes are already 24:00 without advancing', () => {
    const state = fresh();
    state.minutes = DAY_END_MINUTES;
    const reports = advanceMinutes(state, 10);
    expect(reports).toHaveLength(1);
    expect(state.day).toBe(2);
    expect(state.minutes).toBe(DAY_START_MINUTES + 10);
  });
});

describe('sleep and late night penalties', () => {
  it('sleeps without collapse penalty and refills energy', () => {
    const state = fresh();
    state.minutes = 22 * 60;
    state.energy = 3;
    const report = sleep(state);
    expect(report.collapsed).toBe(false);
    expect(report.collapsePenalty).toBe(0);
    expect(report.lateNightPenalty).toBe(0);
    expect(state.day).toBe(2);
    expect(state.minutes).toBe(DAY_START_MINUTES);
    expect(state.energy).toBe(MAX_ENERGY);
    expect(state.gold).toBe(STARTING_GOLD);
  });

  it('applies a five point cap penalty per late hour', () => {
    const state = fresh();
    state.minutes = 22 * 60 + 1;
    const report = sleep(state);
    expect(report.lateNightPenalty).toBe(5);
    expect(report.energyCap).toBe(95);
    expect(state.energy).toBe(95);
    expect(state.flags['lateNight:penalty']).toBe(5);
  });

  it('applies a ten point penalty when staying up until 24:00', () => {
    const state = fresh();
    state.minutes = 24 * 60;
    const report = sleep(state);
    expect(report.lateNightPenalty).toBe(10);
  });

  it('resets the penalty on a normal next day', () => {
    const state = fresh();
    state.minutes = 23 * 60 + 30;
    sleep(state);
    expect(state.flags['lateNight:penalty']).toBe(10);
    state.minutes = 20 * 60;
    const report = sleep(state);
    expect(report.lateNightPenalty).toBe(0);
    expect(state.energy).toBe(MAX_ENERGY);
  });
});

describe('endDay settlement', () => {
  it('ships boxed crops and pays the day price on rollover', () => {
    const state = fresh();
    state.inventory.push({ item: 'parsnip', count: 3 });
    state.flags['ship:parsnip'] = 3;
    const unit = sellPriceFor(state, 'parsnip') as number;
    expect(unit).toBeGreaterThanOrEqual(16);
    expect(unit).toBeLessThanOrEqual(24);
    const report = endDay(state);
    expect(report.shippedGold).toBe(unit * 3);
    expect(report.shippedItems).toEqual([{ item: 'parsnip', count: 3 }]);
    expect(state.gold).toBe(STARTING_GOLD + unit * 3);
    expect(state.flags['ship:parsnip']).toBeUndefined();
  });

  it('grows watered crops and withers out-of-season crops', () => {
    const state = fresh();
    state.tiles[0] = { tilled: true, watered: true, crop: { crop: 'parsnip', stage: 0, daysGrown: 0 } };
    const report = endDay(state);
    expect(report.grown).toBe(1);
    expect(state.tiles[0].crop?.daysGrown).toBe(1);
    expect(state.tiles[0].watered).toBe(weatherForDay(42, 2) === 'rainy');
    expect(report.weather).toBe(weatherForDay(42, 2));

    const winter = createNewSave(42, 1);
    winter.day = 28;
    winter.tiles[5] = { tilled: true, watered: true, crop: { crop: 'parsnip', stage: 3, daysGrown: 2 } };
    const witherReport = endDay(winter);
    expect(witherReport.withered).toEqual([5]);
    expect(witherReport.grown).toBe(0);
    expect(winter.tiles[5].crop).toBeUndefined();
  });
});

describe('season and week helpers', () => {
  it('maps days to seasons and weeks', () => {
    const state = fresh();
    expect(seasonOf(state)).toBe(0);
    expect(weekOf(state)).toBe(1);
    state.day = 8;
    expect(weekOf(state)).toBe(2);
    state.day = 29;
    expect(seasonOf(state)).toBe(1);
    state.day = 85;
    expect(seasonOf(state)).toBe(3);
  });
});

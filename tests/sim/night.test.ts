import { describe, expect, it } from 'vitest';
import { createNewSave } from '../../src/sim/save';
import {
  NIGHT_SHIFTS,
  NIGHT_SHIFT_IDS,
  NIGHT_START_MINUTES,
  NIGHT_UNLOCK_DAY,
  listenNightSecret,
  nextDayEnergyCap,
  nightGather,
  nightSecretAvailable,
  nightSecretLine,
  nightShiftActive,
  nightShiftFor,
  nightShiftsAt,
  nightWorkerAt,
} from '../../src/sim/night';
import { gatherSpots, isGatherItem } from '../../src/sim/gather';

describe('night shifts', () => {
  it('runs three residents after 22:00 from day 2', () => {
    expect(NIGHT_SHIFTS).toHaveLength(3);
    expect(NIGHT_SHIFT_IDS).toEqual(['age', 'linyan', 'baizhi']);
    expect(NIGHT_UNLOCK_DAY).toBe(2);
    expect(NIGHT_START_MINUTES).toBe(22 * 60);
    expect(nightShiftActive(1, 23 * 60)).toBe(false);
    expect(nightShiftActive(2, 21 * 60)).toBe(false);
    expect(nightShiftActive(2, 22 * 60)).toBe(true);
    expect(nightShiftsAt(2, 22 * 60)).toHaveLength(3);
    expect(nightShiftsAt(1, 23 * 60)).toEqual([]);
    expect(nightWorkerAt(2, 23 * 60, 'age')).toBe(true);
    expect(nightWorkerAt(2, 23 * 60, 'alan')).toBe(false);
    expect(nightShiftFor('baizhi')?.place).toBe('后山');
    expect(nightShiftFor('alan')).toBeUndefined();
  });

  it('gives each worker a deterministic secret line', () => {
    const line = nightSecretLine(42, 'age', 5);
    expect(line).toEqual(nightSecretLine(42, 'age', 5));
    expect(line.text.length).toBeGreaterThan(0);
    expect(nightSecretLine(42, 'nobody', 5).text).toBe('夜里没什么好说的。');
    expect(nightSecretLine(42, 'linyan', 5).text.length).toBeGreaterThan(0);
    expect(nightSecretLine(42, 'baizhi', 5).text.length).toBeGreaterThan(0);
  });

  it('lets the player listen once per night to a shift worker', () => {
    const state = createNewSave(42, 1);
    state.day = 2;
    state.minutes = 23 * 60;
    expect(nightSecretAvailable(state, 'age')).toBe(true);
    expect(nightSecretAvailable(state, 'alan')).toBe(false);
    const first = listenNightSecret(state, 'age');
    expect(first).not.toBeNull();
    expect(listenNightSecret(state, 'age')).toBeNull();
    state.minutes = 21 * 60;
    expect(listenNightSecret(state, 'linyan')).toBeNull();
  });

  it('gathers rare night items only during an active shift', () => {
    const state = createNewSave(42, 2);
    state.day = 2;
    const spots = gatherSpots(42, 2, 'farm');
    const nightSpot = spots.find((s) => s.night)!;
    state.minutes = 21 * 60;
    expect(nightGather(state, 'farm', nightSpot.x, nightSpot.y)).toBeNull();
    state.minutes = 23 * 60;
    const item = nightGather(state, 'farm', nightSpot.x, nightSpot.y);
    expect(item).not.toBeNull();
    expect(isGatherItem(item as string)).toBe(true);
  });

  it('reduces next day energy cap by 5 per hour after 22:00 up to 20', () => {
    expect(nextDayEnergyCap(21 * 60)).toBe(100);
    expect(nextDayEnergyCap(23 * 60)).toBe(95);
    expect(nextDayEnergyCap(25 * 60)).toBe(85);
    expect(nextDayEnergyCap(30 * 60)).toBe(80);
  });
});

import { describe, expect, it } from 'vitest';
import { WEATHER } from '../../src/sim/constants';
import { createNewSave } from '../../src/sim/save';
import { applyWeather, isRainy, weatherForDay, weatherOf, WEATHER_NAMES } from '../../src/sim/weather';
import type { GameState } from '../../src/sim/state';

function findDay(seed: number, weather: 'rainy' | 'sunny', from = 1): number {
  for (let day = from; day < from + 200; day += 1) {
    if (weatherForDay(seed, day) === weather) return day;
  }
  throw new Error(`no ${weather} day for seed ${seed}`);
}

describe('weatherForDay', () => {
  it('is deterministic for the same seed and day', () => {
    expect(weatherForDay(42, 5)).toBe(weatherForDay(42, 5));
    expect(weatherForDay(42, 7)).toBe(weatherForDay(42, 7));
  });

  it('produces both rainy and sunny days across a season', () => {
    const days = Array.from({ length: 28 }, (_, i) => weatherForDay(42, i + 1));
    expect(days).toContain('rainy');
    expect(days).toContain('sunny');
  });

  it('varies by seed and by day', () => {
    const a = Array.from({ length: 28 }, (_, i) => weatherForDay(1, i + 1)).join('');
    const b = Array.from({ length: 28 }, (_, i) => weatherForDay(2, i + 1)).join('');
    expect(a).not.toBe(b);
    expect(WEATHER.rainChance).toBeGreaterThan(0);
    expect(WEATHER.rainChance).toBeLessThan(1);
  });

  it('keeps roughly the configured rain rate', () => {
    let rainy = 0;
    for (let day = 1; day <= 400; day += 1) {
      if (weatherForDay(7, day) === 'rainy') rainy += 1;
    }
    expect(rainy / 400).toBeGreaterThan(0.15);
    expect(rainy / 400).toBeLessThan(0.45);
  });
});

describe('weatherOf and applyWeather', () => {
  it('reports the current day weather with a Chinese name', () => {
    const state = createNewSave(42, 1);
    expect(weatherOf(state)).toBe(weatherForDay(42, 1));
    expect(WEATHER_NAMES.rainy).toBe('雨');
    expect(WEATHER_NAMES.sunny).toBe('晴');
  });

  it('waters tilled tiles without energy on rainy days', () => {
    const state: GameState = createNewSave(42, 1);
    state.day = findDay(42, 'rainy');
    expect(isRainy(state)).toBe(true);
    state.tiles[1] = { tilled: true, watered: false };
    state.tiles[2] = { tilled: true, watered: true };
    state.tiles[3] = { watered: false };
    state.tiles[4] = { tilled: true, watered: false, crop: { crop: 'parsnip', stage: 0, daysGrown: 0 } };
    expect(applyWeather(state)).toBe(2);
    expect(state.tiles[1].watered).toBe(true);
    expect(state.tiles[2].watered).toBe(true);
    expect(state.tiles[3].watered).toBe(false);
    expect(state.tiles[4].watered).toBe(true);
  });

  it('does nothing on sunny days', () => {
    const state = createNewSave(42, 1);
    state.day = findDay(42, 'sunny');
    state.tiles[1] = { tilled: true, watered: false };
    expect(isRainy(state)).toBe(false);
    expect(applyWeather(state)).toBe(0);
    expect(state.tiles[1].watered).toBe(false);
  });
});

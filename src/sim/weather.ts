// 天气：由种子与日期确定（设计文档 §8 v1 雨天）。
// 纯函数，不读时间、不用 Math.random。

import { WEATHER } from './constants';
import { createRng, deriveSeed } from './rng';
import { rainDeltaFor } from './traits';
import type { GameState, Weather } from './state';

export const WEATHER_NAMES: Record<Weather, string> = {
  sunny: '晴',
  rainy: '雨',
};

export function rainChanceFor(seed: number): number {
  return Math.min(0.9, Math.max(0.05, WEATHER.rainChance + rainDeltaFor(seed)));
}

export function weatherForDay(seed: number, day: number): Weather {
  const roll = createRng(deriveSeed(seed, `weather:${day}`), 'weather').next();
  return roll < rainChanceFor(seed) ? 'rainy' : 'sunny';
}

export function weatherOf(state: GameState): Weather {
  return weatherForDay(state.seed, state.day);
}

export function isRainy(state: GameState): boolean {
  return weatherOf(state) === 'rainy';
}

/** 雨天给所有已翻的地自动浇水，返回新浇的格数。 */
export function applyWeather(state: GameState): number {
  if (!isRainy(state)) return 0;
  let watered = 0;
  for (const tile of Object.values(state.tiles)) {
    if (!tile.tilled || tile.watered) continue;
    tile.watered = true;
    watered += 1;
  }
  return watered;
}

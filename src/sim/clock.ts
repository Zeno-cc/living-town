// 时钟推进、24:00 强制昏倒、日切、季节与周（设计文档 §2.1、§2.2）。

import {
  COLLAPSE_GOLD_PENALTY,
  DAY_END_MINUTES,
  DAY_START_MINUTES,
  MAX_ENERGY,
  seasonOfDay,
  weekOfDay,
} from './constants';
import { settleShipBox } from './economy';
import { lateNightPenaltyFor, setLateNightPenalty } from './energy';
import { growCrops } from './farming';
import { applyWeather, weatherOf } from './weather';
import { resetLights } from './lights';
import type { GameState, ItemStack, Season, Weather } from './state';

export interface DayReport {
  day: number;
  collapsed: boolean;
  collapsePenalty: number;
  shippedItems: ItemStack[];
  shippedGold: number;
  grown: number;
  withered: number[];
  lateNightPenalty: number;
  energyCap: number;
  weather: Weather;
}

export function seasonOf(state: GameState): Season {
  return seasonOfDay(state.day);
}

export function weekOf(state: GameState): number {
  return weekOfDay(state.day);
}

export function endDay(state: GameState, options: { collapsed?: boolean } = {}): DayReport {
  const collapsed = options.collapsed === true;
  let collapsePenalty = 0;
  if (collapsed) {
    collapsePenalty = Math.min(state.gold, COLLAPSE_GOLD_PENALTY);
    state.gold -= collapsePenalty;
  }
  const penalty = lateNightPenaltyFor(state.minutes);
  const settlement = settleShipBox(state);
  const growth = growCrops(state, seasonOfDay(state.day + 1));
  state.day += 1;
  state.minutes = DAY_START_MINUTES;
  applyWeather(state);
  resetLights(state);
  setLateNightPenalty(state, penalty);
  state.energy = Math.max(0, MAX_ENERGY - penalty);
  return {
    day: state.day,
    collapsed,
    collapsePenalty,
    shippedItems: settlement.items,
    shippedGold: settlement.gold,
    grown: growth.grown,
    withered: growth.withered,
    lateNightPenalty: penalty,
    energyCap: MAX_ENERGY - penalty,
    weather: weatherOf(state),
  };
}

export function advanceMinutes(state: GameState, minutes: number): DayReport[] {
  if (!Number.isFinite(minutes) || minutes < 0) {
    throw new RangeError(`invalid minute delta: ${minutes}`);
  }
  const reports: DayReport[] = [];
  let remaining = minutes;
  while (remaining > 0) {
    const toEnd = DAY_END_MINUTES - state.minutes;
    if (toEnd <= 0) {
      state.minutes = DAY_END_MINUTES;
      reports.push(endDay(state, { collapsed: true }));
      continue;
    }
    if (remaining >= toEnd) {
      remaining -= toEnd;
      state.minutes = DAY_END_MINUTES;
      reports.push(endDay(state, { collapsed: true }));
      continue;
    }
    state.minutes += remaining;
    remaining = 0;
  }
  return reports;
}

export function sleep(state: GameState): DayReport {
  return endDay(state, { collapsed: false });
}

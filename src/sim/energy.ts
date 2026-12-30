// 体力消耗、食物恢复、下限与深夜惩罚（设计文档 §2.2）。

import { ENERGY_RESTORE, LATE_NIGHT, MAX_ENERGY } from './constants';
import { hasItem, removeItem } from './inventory';
import type { GameState } from './state';

export const LATE_NIGHT_FLAG = 'lateNight:penalty';

export type FoodId = keyof typeof ENERGY_RESTORE;

export const FOOD_IDS: readonly FoodId[] = ['bread', 'meal'];

export function lateNightPenalty(state: GameState): number {
  return state.flags[LATE_NIGHT_FLAG] ?? 0;
}

export function energyCap(state: GameState): number {
  return Math.max(0, MAX_ENERGY - lateNightPenalty(state));
}

export function setLateNightPenalty(state: GameState, penalty: number): void {
  state.flags[LATE_NIGHT_FLAG] = Math.max(0, Math.min(LATE_NIGHT.maxPenalty, penalty));
}

export function lateNightPenaltyFor(minutes: number): number {
  if (minutes <= LATE_NIGHT.fromMinutes) return 0;
  const hours = Math.ceil((minutes - LATE_NIGHT.fromMinutes) / 60);
  return Math.min(LATE_NIGHT.maxPenalty, hours * LATE_NIGHT.penaltyPerHour);
}

export function canSpend(state: GameState, cost: number): boolean {
  if (!Number.isFinite(cost) || cost < 0) return false;
  return state.energy >= cost;
}

export function spendEnergy(state: GameState, cost: number): boolean {
  if (!Number.isFinite(cost) || cost < 0) return false;
  if (state.energy < cost) return false;
  state.energy -= cost;
  return true;
}

export function restoreEnergy(state: GameState, amount: number): void {
  if (!Number.isFinite(amount) || amount <= 0) return;
  state.energy = Math.min(energyCap(state), state.energy + amount);
}

export function refillEnergy(state: GameState): void {
  state.energy = energyCap(state);
}

export function consumeFood(state: GameState, food: FoodId): boolean {
  if (!hasItem(state, food, 1)) return false;
  removeItem(state, food, 1);
  restoreEnergy(state, ENERGY_RESTORE[food]);
  return true;
}

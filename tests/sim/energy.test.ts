import { describe, expect, it } from 'vitest';
import { MAX_ENERGY } from '../../src/sim/constants';
import {
  LATE_NIGHT_FLAG,
  canSpend,
  consumeFood,
  energyCap,
  lateNightPenalty,
  lateNightPenaltyFor,
  refillEnergy,
  restoreEnergy,
  setLateNightPenalty,
  spendEnergy,
} from '../../src/sim/energy';
import { createNewSave } from '../../src/sim/save';
import type { GameState } from '../../src/sim/state';

function fresh(): GameState {
  return createNewSave(3, 1);
}

describe('spending energy', () => {
  it('subtracts the cost and reports success', () => {
    const state = fresh();
    expect(canSpend(state, 5)).toBe(true);
    expect(spendEnergy(state, 5)).toBe(true);
    expect(state.energy).toBe(95);
  });

  it('blocks spending below zero', () => {
    const state = fresh();
    state.energy = 4;
    expect(canSpend(state, 5)).toBe(false);
    expect(spendEnergy(state, 5)).toBe(false);
    expect(state.energy).toBe(4);
    expect(spendEnergy(state, 4)).toBe(true);
    expect(state.energy).toBe(0);
  });

  it('rejects negative and non-finite costs', () => {
    const state = fresh();
    expect(canSpend(state, -1)).toBe(false);
    expect(canSpend(state, Number.NaN)).toBe(false);
    expect(spendEnergy(state, -1)).toBe(false);
    expect(spendEnergy(state, Number.POSITIVE_INFINITY)).toBe(false);
    expect(state.energy).toBe(100);
  });
});

describe('restoring energy', () => {
  it('caps at the day energy cap', () => {
    const state = fresh();
    state.energy = 80;
    restoreEnergy(state, 15);
    expect(state.energy).toBe(95);
    restoreEnergy(state, 40);
    expect(state.energy).toBe(MAX_ENERGY);
  });

  it('ignores non-positive or non-finite amounts', () => {
    const state = fresh();
    state.energy = 10;
    restoreEnergy(state, 0);
    restoreEnergy(state, -5);
    restoreEnergy(state, Number.NaN);
    expect(state.energy).toBe(10);
  });

  it('refills to the cap when penalised by a late night', () => {
    const state = fresh();
    state.flags[LATE_NIGHT_FLAG] = 15;
    state.energy = 1;
    refillEnergy(state);
    expect(state.energy).toBe(MAX_ENERGY - 15);
    expect(energyCap(state)).toBe(MAX_ENERGY - 15);
  });
});

describe('late night penalty', () => {
  it('is zero up to 22:00 and rises by 5 per hour after', () => {
    expect(lateNightPenaltyFor(21 * 60)).toBe(0);
    expect(lateNightPenaltyFor(22 * 60)).toBe(0);
    expect(lateNightPenaltyFor(22 * 60 + 1)).toBe(5);
    expect(lateNightPenaltyFor(23 * 60)).toBe(5);
    expect(lateNightPenaltyFor(23 * 60 + 1)).toBe(10);
    expect(lateNightPenaltyFor(24 * 60)).toBe(10);
  });

  it('caps at the configured maximum', () => {
    expect(lateNightPenaltyFor(22 * 60 + 5 * 60)).toBe(20);
  });

  it('clamps stored penalties into range', () => {
    const state = fresh();
    expect(lateNightPenalty(state)).toBe(0);
    setLateNightPenalty(state, -5);
    expect(state.flags[LATE_NIGHT_FLAG]).toBe(0);
    setLateNightPenalty(state, 99);
    expect(state.flags[LATE_NIGHT_FLAG]).toBe(20);
    expect(energyCap(state)).toBe(80);
  });
});

describe('food', () => {
  it('restores bread and meal values', () => {
    const state = fresh();
    state.inventory = [
      { item: 'bread', count: 1 },
      { item: 'meal', count: 1 },
    ];
    state.energy = 10;
    expect(consumeFood(state, 'bread')).toBe(true);
    expect(state.energy).toBe(25);
    expect(consumeFood(state, 'meal')).toBe(true);
    expect(state.energy).toBe(65);
    expect(state.inventory).toEqual([]);
  });

  it('fails when the food is missing', () => {
    const state = fresh();
    state.energy = 50;
    expect(consumeFood(state, 'bread')).toBe(false);
    expect(state.energy).toBe(50);
  });
});

import { describe, expect, it } from 'vitest';
import { BACKPACK } from '../../src/sim/constants';
import {
  BACKPACK_CAPACITY_FLAG,
  STACK_LIMIT,
  addItem,
  canAdd,
  capacityOf,
  countItem,
  expandBackpack,
  hasItem,
  removeItem,
  usedSlots,
} from '../../src/sim/inventory';
import { createNewSave } from '../../src/sim/save';
import type { GameState } from '../../src/sim/state';

function fresh(): GameState {
  return createNewSave(11, 1);
}

describe('capacity', () => {
  it('defaults to the starting backpack size', () => {
    const state = fresh();
    expect(capacityOf(state)).toBe(BACKPACK.start);
    expect(usedSlots(state)).toBe(1);
  });

  it('clamps stored capacity into the legal range', () => {
    const state = fresh();
    state.flags[BACKPACK_CAPACITY_FLAG] = 1;
    expect(capacityOf(state)).toBe(BACKPACK.start);
    state.flags[BACKPACK_CAPACITY_FLAG] = 999;
    expect(capacityOf(state)).toBe(BACKPACK.expanded);
    state.flags[BACKPACK_CAPACITY_FLAG] = 16.9;
    expect(capacityOf(state)).toBe(16);
  });
});

describe('stacking and overflow', () => {
  it('fills existing stacks before opening new slots', () => {
    const state = fresh();
    state.inventory = [{ item: 'parsnip', count: 50 }];
    expect(addItem(state, 'parsnip', 60)).toBe(0);
    expect(state.inventory).toEqual([
      { item: 'parsnip', count: STACK_LIMIT },
      { item: 'parsnip', count: 11 },
    ]);
  });

  it('opens new slots until capacity and returns the leftover', () => {
    const state = fresh();
    state.inventory = [];
    const leftover = addItem(state, 'parsnip', STACK_LIMIT * BACKPACK.start + 5);
    expect(leftover).toBe(5);
    expect(usedSlots(state)).toBe(BACKPACK.start);
    expect(countItem(state, 'parsnip')).toBe(STACK_LIMIT * BACKPACK.start);
  });

  it('ignores zero-count stacks and zero adds', () => {
    const state = fresh();
    state.inventory = [{ item: 'parsnip', count: 0 }];
    expect(usedSlots(state)).toBe(0);
    expect(addItem(state, 'parsnip', 0)).toBe(0);
    expect(canAdd(state, 'parsnip', 0)).toBe(true);
  });

  it('reports whether items fit', () => {
    const state = fresh();
    state.inventory = [];
    expect(canAdd(state, 'parsnip', STACK_LIMIT * BACKPACK.start)).toBe(true);
    expect(canAdd(state, 'parsnip', STACK_LIMIT * BACKPACK.start + 1)).toBe(false);
  });

  it('rejects invalid counts', () => {
    const state = fresh();
    expect(() => addItem(state, 'parsnip', -1)).toThrow(RangeError);
    expect(() => removeItem(state, 'parsnip', 1.5)).toThrow(RangeError);
    expect(() => hasItem(state, 'parsnip', -2)).toThrow(RangeError);
    expect(() => canAdd(state, 'parsnip', Number.NaN)).toThrow(RangeError);
  });
});

describe('removeItem', () => {
  it('removes across stacks and drops empty stacks', () => {
    const state = fresh();
    state.inventory = [
      { item: 'parsnip', count: 2 },
      { item: 'potato', count: 1 },
      { item: 'parsnip', count: 3 },
    ];
    expect(removeItem(state, 'parsnip', 4)).toBe(4);
    expect(state.inventory).toEqual([
      { item: 'potato', count: 1 },
      { item: 'parsnip', count: 1 },
    ]);
  });

  it('removes only what exists and handles zero', () => {
    const state = fresh();
    state.inventory = [{ item: 'parsnip', count: 2 }];
    expect(removeItem(state, 'parsnip', 0)).toBe(0);
    expect(removeItem(state, 'parsnip', 5)).toBe(2);
    expect(state.inventory).toEqual([]);
  });
});

describe('queries', () => {
  it('counts and checks items', () => {
    const state = fresh();
    state.inventory = [
      { item: 'parsnip', count: 2 },
      { item: 'parsnip', count: 3 },
    ];
    expect(countItem(state, 'parsnip')).toBe(5);
    expect(countItem(state, 'corn')).toBe(0);
    expect(hasItem(state, 'parsnip')).toBe(true);
    expect(hasItem(state, 'parsnip', 5)).toBe(true);
    expect(hasItem(state, 'parsnip', 6)).toBe(false);
  });
});

describe('expandBackpack', () => {
  it('spends gold and raises capacity to the expanded size', () => {
    const state = fresh();
    state.gold = BACKPACK.expansionCost;
    expect(expandBackpack(state)).toBe(true);
    expect(capacityOf(state)).toBe(BACKPACK.expanded);
    expect(state.gold).toBe(0);
    expect(expandBackpack(state)).toBe(false);
  });

  it('rejects when gold is short', () => {
    const state = fresh();
    state.gold = BACKPACK.expansionCost - 1;
    expect(expandBackpack(state)).toBe(false);
    expect(capacityOf(state)).toBe(BACKPACK.start);
    expect(state.gold).toBe(BACKPACK.expansionCost - 1);
  });
});

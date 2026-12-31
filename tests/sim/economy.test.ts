import { describe, expect, it } from 'vitest';
import { STARTING_GOLD } from '../../src/sim/constants';
import {
  SHIP_FLAG_PREFIX,
  buySeed,
  isShipBoxOpen,
  isShopOpen,
  quotePrice,
  settleShipBox,
  shipBoxPreview,
  shipItem,
} from '../../src/sim/economy';
import { createNewSave } from '../../src/sim/save';
import { sellPriceFor } from '../../src/sim/pricing';
import type { GameState } from '../../src/sim/state';

function fresh(): GameState {
  return createNewSave(21, 1);
}

function midMorning(): GameState {
  const state = fresh();
  state.minutes = 10 * 60;
  return state;
}

describe('shop hours', () => {
  it('opens at 09:00 and closes at 17:00', () => {
    expect(isShopOpen(8 * 60 + 59)).toBe(false);
    expect(isShopOpen(9 * 60)).toBe(true);
    expect(isShopOpen(16 * 60 + 59)).toBe(true);
    expect(isShopOpen(17 * 60)).toBe(false);
  });

  it('closes the ship box at 20:00', () => {
    expect(isShipBoxOpen(0)).toBe(true);
    expect(isShipBoxOpen(20 * 60 - 1)).toBe(true);
    expect(isShipBoxOpen(20 * 60)).toBe(false);
    expect(isShipBoxOpen(-1)).toBe(false);
  });
});

describe('quotes', () => {
  it('prices crops and seeds, and rejects unknown items', () => {
    expect(quotePrice('parsnip')).toBe(20);
    expect(quotePrice('pumpkin')).toBe(150);
    expect(quotePrice('parsnip_seed')).toBe(8);
    expect(quotePrice('strawberry_seed')).toBe(45);
    expect(quotePrice('uranium')).toBeNull();
    expect(quotePrice('uranium_seed')).toBeNull();
    expect(quotePrice('toString')).toBeNull();
  });
});

describe('ship box', () => {
  it('moves crops from inventory into the box before 20:00', () => {
    const state = midMorning();
    state.inventory = [{ item: 'parsnip', count: 5 }];
    expect(shipItem(state, 'parsnip', 3)).toBe(true);
    expect(state.flags[`${SHIP_FLAG_PREFIX}parsnip`]).toBe(3);
    expect(state.inventory).toEqual([{ item: 'parsnip', count: 2 }]);
    expect(shipItem(state, 'parsnip', 2)).toBe(true);
    expect(state.flags[`${SHIP_FLAG_PREFIX}parsnip`]).toBe(5);
  });

  it('refuses after the box closes, seeds, unknown items and bad counts', () => {
    const state = midMorning();
    state.inventory = [
      { item: 'parsnip', count: 5 },
      { item: 'parsnip_seed', count: 5 },
    ];
    expect(shipItem(state, 'parsnip', 0)).toBe(false);
    expect(shipItem(state, 'parsnip', 1.5)).toBe(false);
    expect(shipItem(state, 'parsnip_seed', 1)).toBe(false);
    expect(shipItem(state, 'uranium', 1)).toBe(false);
    state.minutes = 20 * 60;
    expect(shipItem(state, 'parsnip', 1)).toBe(false);
    expect(state.inventory[0].count).toBe(5);
  });

  it('rolls back a partial removal when there are not enough crops', () => {
    const state = midMorning();
    state.inventory = [{ item: 'parsnip', count: 2 }];
    expect(shipItem(state, 'parsnip', 3)).toBe(false);
    expect(state.inventory).toEqual([{ item: 'parsnip', count: 2 }]);
    expect(state.flags[`${SHIP_FLAG_PREFIX}parsnip`]).toBeUndefined();
  });

  it('previews and settles the box, clearing ship flags', () => {
    const state = midMorning();
    state.flags[`${SHIP_FLAG_PREFIX}parsnip`] = 3;
    state.flags[`${SHIP_FLAG_PREFIX}potato`] = 1;
    state.flags[`${SHIP_FLAG_PREFIX}parsnip_seed`] = 2;
    state.flags[`${SHIP_FLAG_PREFIX}uranium`] = 4;
    state.flags[`${SHIP_FLAG_PREFIX}corn`] = 0;
    state.flags.lateNight = 1;
    const preview = shipBoxPreview(state);
    expect(preview.gold).toBe(
      3 * (sellPriceFor(state, 'parsnip') as number) + (sellPriceFor(state, 'potato') as number),
    );
    expect(preview.items).toEqual([
      { item: 'parsnip', count: 3 },
      { item: 'potato', count: 1 },
    ]);
    const settlement = settleShipBox(state);
    expect(settlement).toEqual(preview);
    expect(state.gold).toBe(STARTING_GOLD + preview.gold);
    expect(Object.keys(state.flags).filter((k) => k.startsWith(SHIP_FLAG_PREFIX))).toEqual([]);
    expect(state.flags.lateNight).toBe(1);
  });

  it('settles an empty box at zero', () => {
    const state = midMorning();
    expect(settleShipBox(state)).toEqual({ items: [], gold: 0 });
    expect(state.gold).toBe(STARTING_GOLD);
  });
});

describe('buying seeds', () => {
  it('charges seed price during shop hours', () => {
    const state = midMorning();
    state.gold = 100;
    expect(buySeed(state, 'parsnip', 3)).toBe(24);
    expect(state.gold).toBe(76);
    expect(state.inventory.find((s) => s.item === 'parsnip_seed')?.count).toBe(9);
  });

  it('rejects outside shop hours, bad quantities and unknown crops', () => {
    const state = fresh();
    state.minutes = 8 * 60;
    expect(buySeed(state, 'parsnip', 1)).toBeNull();
    state.minutes = 10 * 60;
    expect(buySeed(state, 'parsnip', 0)).toBeNull();
    expect(buySeed(state, 'parsnip', 2.5)).toBeNull();
    expect(buySeed(state, 'nope' as never, 1)).toBeNull();
  });

  it('rejects when gold is insufficient', () => {
    const state = midMorning();
    state.gold = 7;
    expect(buySeed(state, 'parsnip', 1)).toBeNull();
    expect(state.gold).toBe(7);
    expect(state.inventory.find((s) => s.item === 'parsnip_seed')?.count).toBe(6);
  });

  it('rolls back when the backpack cannot hold the seeds', () => {
    const state = midMorning();
    state.gold = 500;
    state.inventory = [];
    for (let i = 0; i < 12; i += 1) {
      state.inventory.push({ item: `junk_${i}`, count: 1 });
    }
    expect(buySeed(state, 'parsnip', 1)).toBeNull();
    expect(state.gold).toBe(500);
    expect(state.inventory.every((stack) => stack.item.startsWith('junk_'))).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import { CROP_IDS, FESTIVAL } from '../../src/sim/constants';
import {
  FESTIVAL_FLAG_PREFIX,
  FESTIVAL_SCORE_FLAG,
  addFestivalHearts,
  applyFestivalReward,
  deliverAt,
  festivalDone,
  festivalOfDay,
  isFestivalDay,
  isFestivalPaused,
  marketOrders,
  marketProgress,
  marketReward,
  nextOrder,
  startMarket,
  tickMarket,
} from '../../src/sim/festival';
import { createNewSave } from '../../src/sim/save';

function festivalDay(): number {
  return 7;
}

describe('festival calendar', () => {
  it('marks day 7 of spring and its yearly repeat', () => {
    expect(festivalOfDay(7)).toBe('spring_market');
    expect(festivalOfDay(7 + 112)).toBe('spring_market');
    expect(isFestivalDay(7)).toBe(true);
    expect(isFestivalDay(1)).toBe(false);
    expect(isFestivalDay(35)).toBe(true);
    expect(festivalOfDay(35)).toBe('summer_lantern');
    expect(festivalOfDay(63)).toBe('autumn_feast');
    expect(festivalOfDay(91)).toBe('winter_vigil');
    expect(isFestivalDay(36)).toBe(false);
    expect(festivalOfDay(8)).toBeNull();
    expect(festivalOfDay(28)).toBeNull();
  });

  it('pauses the clock 10:00–16:00 until the market is done', () => {
    const state = createNewSave(42, 1);
    state.day = festivalDay();
    state.minutes = 9 * 60;
    expect(isFestivalPaused(state)).toBe(false);
    state.minutes = FESTIVAL.startMinutes;
    expect(isFestivalPaused(state)).toBe(true);
    state.minutes = FESTIVAL.endMinutes - 1;
    expect(isFestivalPaused(state)).toBe(true);
    state.minutes = FESTIVAL.endMinutes;
    expect(isFestivalPaused(state)).toBe(false);
    state.minutes = FESTIVAL.startMinutes;
    state.flags[`${FESTIVAL_FLAG_PREFIX}${state.day}`] = 1;
    expect(festivalDone(state)).toBe(true);
    expect(isFestivalPaused(state)).toBe(false);
  });

  it('does not pause on ordinary days', () => {
    const state = createNewSave(42, 1);
    state.day = 3;
    state.minutes = FESTIVAL.startMinutes;
    expect(isFestivalPaused(state)).toBe(false);
  });
});

describe('market orders', () => {
  it('creates five distinct stall orders from six crops', () => {
    const orders = marketOrders(42, 7);
    expect(orders).toHaveLength(FESTIVAL.orderCount);
    expect(FESTIVAL.stallCount).toBe(CROP_IDS.length);
    expect(new Set(orders.map((order) => order.stall)).size).toBe(orders.length);
    for (const order of orders) {
      expect(CROP_IDS).toContain(order.crop);
      expect(order.stall).toBe(order.crop);
    }
  });

  it('is deterministic for the same seed and day', () => {
    expect(marketOrders(42, 7)).toEqual(marketOrders(42, 7));
    expect(marketOrders(1, 7)).not.toEqual(marketOrders(2, 7));
  });
});

describe('market session', () => {
  it('starts with a 60 second timer and completes one order per matching stall', () => {
    const session = startMarket(42, 7);
    expect(session.remainingMs).toBe(FESTIVAL.durationMs);
    expect(marketProgress(session)).toBe(0);
    expect(session.finished).toBe(false);
    const first = nextOrder(session);
    expect(first).not.toBeNull();
    const other = CROP_IDS.find((crop) => crop !== first?.stall) as (typeof CROP_IDS)[number];
    expect(deliverAt(session, other)).toBe('wrong');
    expect(deliverAt(session, first!.stall)).toBe('ok');
    expect(marketProgress(session)).toBe(1);
    expect(nextOrder(session)).not.toBeNull();
  });

  it('finishes when all five orders are delivered', () => {
    const session = startMarket(42, 7);
    for (const order of session.orders) {
      expect(deliverAt(session, order.stall)).toBe('ok');
    }
    expect(marketProgress(session)).toBe(5);
    expect(session.finished).toBe(true);
    expect(nextOrder(session)).toBeNull();
    expect(deliverAt(session, 'parsnip')).toBe('finished');
  });

  it('counts down the timer and finishes at zero', () => {
    const session = startMarket(42, 7);
    tickMarket(session, 10_000);
    expect(session.remainingMs).toBe(50_000);
    tickMarket(session, -5);
    tickMarket(session, Number.NaN);
    expect(session.remainingMs).toBe(50_000);
    tickMarket(session, 60_000);
    expect(session.remainingMs).toBe(0);
    expect(session.finished).toBe(true);
    tickMarket(session, 10_000);
    expect(session.remainingMs).toBe(0);
  });
});

describe('festival reward', () => {
  it('pays per order plus an all-orders bonus', () => {
    const partial = startMarket(42, 7);
    deliverAt(partial, partial.orders[0].stall);
    deliverAt(partial, partial.orders[1].stall);
    const reward = marketReward(partial);
    expect(reward.ordersDone).toBe(2);
    expect(reward.allDone).toBe(false);
    expect(reward.gold).toBe(2 * FESTIVAL.goldPerOrder);
    expect(reward.hearts).toBe(FESTIVAL.heartsReward);

    const full = startMarket(42, 7);
    for (const order of full.orders) deliverAt(full, order.stall);
    const fullReward = marketReward(full);
    expect(fullReward.allDone).toBe(true);
    expect(fullReward.gold).toBe(5 * FESTIVAL.goldPerOrder + FESTIVAL.allOrdersBonus);
  });

  it('writes gold, done flag and best score into the save', () => {
    const state = createNewSave(42, 1);
    state.day = 7;
    const session = startMarket(42, 7);
    deliverAt(session, session.orders[0].stall);
    const reward = marketReward(session);
    const goldBefore = state.gold;
    applyFestivalReward(state, reward);
    expect(state.gold).toBe(goldBefore + reward.gold);
    expect(state.flags[`${FESTIVAL_FLAG_PREFIX}7`]).toBe(1);
    expect(state.flags[FESTIVAL_SCORE_FLAG]).toBe(1);

    const better = startMarket(42, 7);
    for (const order of better.orders) deliverAt(better, order.stall);
    applyFestivalReward(state, marketReward(better));
    expect(state.flags[FESTIVAL_SCORE_FLAG]).toBe(5);
  });

  it('adds hearts to every resident clamped at max', () => {
    const state = createNewSave(42, 1);
    state.npcs.alan = { id: 'alan', x: 0, y: 0, facing: 'down', hearts: 9 };
    state.npcs.suhe = { id: 'suhe', x: 0, y: 0, facing: 'down', hearts: 10 };
    expect(addFestivalHearts(state, 1)).toBe(1);
    expect(state.npcs.alan.hearts).toBe(10);
    expect(state.npcs.suhe.hearts).toBe(10);
  });
});

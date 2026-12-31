// 春分集市（设计文档 §4 M08、§5.3、§8 v1 节日）：第 7 天 60 秒赶集小游戏。
// 6 个摊位、5 个订单；节日当天 10:00–16:00 时间暂停，结算给金币与全体好感。

import { CROP_IDS, FESTIVAL } from './constants';
import { createRng, deriveSeed } from './rng';
import { clampHearts } from './npc';
import type { CropId, GameState } from './state';

export const FESTIVAL_FLAG_PREFIX = 'festival:done:';
export const FESTIVAL_SCORE_FLAG = 'festival:score';

export type FestivalId = 'spring_market' | 'summer_lantern' | 'autumn_feast' | 'winter_vigil';

export const FESTIVAL_BY_SEASON: readonly FestivalId[] = [
  'spring_market',
  'summer_lantern',
  'autumn_feast',
  'winter_vigil',
];

export function festivalOfDay(day: number): FestivalId | null {
  const dayOfSeason = ((day - 1) % 28) + 1;
  const season = Math.floor((day - 1) / 28) % 4;
  if (dayOfSeason !== FESTIVAL.dayOfSeason) return null;
  return FESTIVAL_BY_SEASON[season] ?? null;
}

export function festivalDayFor(season: number): number {
  return season * 28 + FESTIVAL.dayOfSeason;
}

export function isFestivalDay(day: number): boolean {
  return festivalOfDay(day) !== null;
}

export function festivalDone(state: GameState): boolean {
  return state.flags[`${FESTIVAL_FLAG_PREFIX}${state.day}`] === 1;
}

/** 节日当天 10:00–16:00，做完集市前时间暂停。 */
export function isFestivalPaused(state: GameState): boolean {
  if (!isFestivalDay(state.day)) return false;
  if (festivalDone(state)) return false;
  return state.minutes >= FESTIVAL.startMinutes && state.minutes < FESTIVAL.endMinutes;
}

export interface MarketOrder {
  stall: CropId;
  crop: CropId;
}

export interface MarketSession {
  orders: MarketOrder[];
  done: boolean[];
  remainingMs: number;
  finished: boolean;
}

export function marketOrders(seed: number, day: number): MarketOrder[] {
  const pool = createRng(deriveSeed(seed, `market:${day}`), 'market').shuffle(CROP_IDS);
  return pool.slice(0, FESTIVAL.orderCount).map((crop) => ({ stall: crop, crop }));
}

export function startMarket(seed: number, day: number): MarketSession {
  const orders = marketOrders(seed, day);
  return {
    orders,
    done: orders.map(() => false),
    remainingMs: FESTIVAL.durationMs,
    finished: false,
  };
}

export function tickMarket(session: MarketSession, ms: number): void {
  if (session.finished || !Number.isFinite(ms) || ms <= 0) return;
  session.remainingMs = Math.max(0, session.remainingMs - ms);
  if (session.remainingMs === 0) session.finished = true;
}

export function marketProgress(session: MarketSession): number {
  return session.done.filter(Boolean).length;
}

export function nextOrder(session: MarketSession): MarketOrder | null {
  for (let i = 0; i < session.orders.length; i += 1) {
    if (!session.done[i]) return session.orders[i];
  }
  return null;
}

export type DeliverResult = 'ok' | 'wrong' | 'finished';

export function deliverAt(session: MarketSession, stall: CropId): DeliverResult {
  if (session.finished) return 'finished';
  for (let i = 0; i < session.orders.length; i += 1) {
    if (session.done[i]) continue;
    if (session.orders[i].stall !== stall) return 'wrong';
    session.done[i] = true;
    if (marketProgress(session) >= session.orders.length) session.finished = true;
    return 'ok';
  }
  session.finished = true;
  return 'finished';
}

export interface FestivalReward {
  ordersDone: number;
  allDone: boolean;
  gold: number;
  hearts: number;
}

export function marketReward(session: MarketSession): FestivalReward {
  const ordersDone = marketProgress(session);
  const allDone = ordersDone >= session.orders.length;
  return {
    ordersDone,
    allDone,
    gold: ordersDone * FESTIVAL.goldPerOrder + (allDone ? FESTIVAL.allOrdersBonus : 0),
    hearts: FESTIVAL.heartsReward,
  };
}

/** 结算写回存档：金币、节日完成标记、最高分。好感由调用方分发给全体居民。 */
export function applyFestivalReward(state: GameState, reward: FestivalReward): void {
  state.gold += reward.gold;
  state.flags[`${FESTIVAL_FLAG_PREFIX}${state.day}`] = 1;
  state.flags[FESTIVAL_SCORE_FLAG] = Math.max(
    state.flags[FESTIVAL_SCORE_FLAG] ?? 0,
    reward.ordersDone,
  );
}

export function addFestivalHearts(state: GameState, delta: number): number {
  let touched = 0;
  for (const npc of Object.values(state.npcs)) {
    const before = npc.hearts;
    npc.hearts = clampHearts(npc.hearts + delta);
    if (npc.hearts !== before) touched += 1;
  }
  return touched;
}

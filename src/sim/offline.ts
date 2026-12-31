// M15 离线编年史（设计文档 §4.1 M15）：
// 再次打开存档且现实时间过 ≥1 天，按种子与当前状态确定性补算离开期间
// （作物、天气、流言、日程结算，不逐帧模拟），弹一页三行摘要。不惩罚、不扣钱、作物不枯萎。

import { createRng, deriveSeed } from './rng';
import { weatherForDay, WEATHER_NAMES } from './weather';
import type { GameState, OfflineLog, Rumor } from './state';

export const OFFLINE_DAY_MS = 24 * 60 * 60 * 1000;

export function offlineDaysBetween(savedAt: number, now: number): number {
  if (!Number.isFinite(savedAt) || !Number.isFinite(now) || now <= savedAt) return 0;
  return Math.floor((now - savedAt) / OFFLINE_DAY_MS);
}

export function emptyOffline(): OfflineLog {
  return { days: 0, lines: [], shown: true };
}

const SHOP_CLOSED_LINES = ['{npc}的店没开门。', '{npc}把门关了半日。', '{npc}一整天没露面。'];
const QUIET_LINES = ['{npc}昨晚没喝酒。', '{npc}今天起得比鸡早。', '{npc}在广场坐了一下午。'];
const NO_RUMOR_LINES = ['镇上没人提起你。', '镇上照旧，没什么新鲜事。'];

function pickNames(names: readonly string[]): readonly string[] {
  return names.length > 0 ? names : ['镇上的人'];
}

export interface OfflineNames {
  names: readonly string[];
  rumor?: Rumor;
}

/** 三行摘要：今天与天气 / 镇上的流言 / 一位居民的日常。同种子同状态得出同一结果。 */
export function offlineSummary(state: GameState, days: number, input: OfflineNames): string[] {
  const rng = createRng(deriveSeed(state.seed, `offline:${state.day}:${days}`), 'offline');
  const pool = pickNames(input.names);
  const weather = WEATHER_NAMES[weatherForDay(state.seed, state.day)];
  const first = pickShopClosed(pool, rng);
  const line1 = `第 ${state.day} 天，${weather}。${first}`;
  const line2 =
    input.rumor && input.rumor.subject === 'player'
      ? `镇上在传：${input.rumor.claim}。`
      : rng.pick(NO_RUMOR_LINES);
  const npc = rng.pick(pool);
  const line3 = rng.pick(QUIET_LINES).replace('{npc}', npc);
  return [line1, line2, line3];
}

function pickShopClosed(pool: readonly string[], rng: ReturnType<typeof createRng>): string {
  const npc = rng.pick(pool);
  return rng.pick(SHOP_CLOSED_LINES).replace('{npc}', npc);
}

/** 打开存档时补算：只在离开 ≥1 天时写入三行摘要。 */
export function recordOffline(
  state: GameState,
  days: number,
  input: OfflineNames,
): OfflineLog {
  if (days < 1) return state.offline;
  const log: OfflineLog = {
    days,
    lines: offlineSummary(state, days, input),
    shown: false,
  };
  state.offline = log;
  return log;
}

/** 高好感居民代浇：离线回来不惩罚作物（只补浇水，不推进生长、不枯萎）。 */
export function waterOnReturn(state: GameState): number {
  let watered = 0;
  for (const tile of Object.values(state.tiles)) {
    if (!tile.tilled || tile.watered) continue;
    tile.watered = true;
    watered += 1;
  }
  return watered;
}

export function hasCaretaker(state: GameState): boolean {
  return Object.values(state.npcs).some((npc) => npc.hearts >= 6);
}

export function acknowledgeOffline(state: GameState): void {
  if (state.offline.lines.length === 0) return;
  state.offline.shown = true;
}

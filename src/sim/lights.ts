// M06 窗灯与烟囱（设计文档 §4 M06）：每户窗户 4 种状态严格映射居民当天状态。
// 0 暗 = 出差，1 亮 = 心情低，2 闪烁 = 生病，3 冒烟 = 在做饭。

import { createRng, deriveSeed } from './rng';
import type { GameState } from './state';

export type WindowState = 0 | 1 | 2 | 3;
export type NpcDayStatus = 'away' | 'low' | 'sick' | 'cooking';

export const WINDOW_STATES: Record<WindowState, { key: WindowState; name: string; color: string; status: NpcDayStatus }> = {
  0: { key: 0, name: '暗', color: '#3a3240', status: 'away' },
  1: { key: 1, name: '亮', color: '#ffb35c', status: 'low' },
  2: { key: 2, name: '闪烁', color: '#ff7a4a', status: 'sick' },
  3: { key: 3, name: '冒烟', color: '#c8c0b0', status: 'cooking' },
};

export const STATUS_NAMES: Record<NpcDayStatus, string> = {
  away: '出差',
  low: '心情低',
  sick: '生病',
  cooking: '在做饭',
};

export function statusForWindow(state: WindowState): NpcDayStatus {
  return WINDOW_STATES[state].status;
}

export function windowForStatus(status: NpcDayStatus): WindowState {
  switch (status) {
    case 'away':
      return 0;
    case 'low':
      return 1;
    case 'sick':
      return 2;
    case 'cooking':
      return 3;
  }
}

export interface DayStatusOptions {
  hearts?: number;
  ignored?: boolean;
}

/** 某位居民当天的状态：由种子、日期、好感决定，天天不同。 */
export function npcDayStatus(
  seed: number,
  day: number,
  npcId: string,
  options: DayStatusOptions = {},
): NpcDayStatus {
  const rng = createRng(deriveSeed(seed, `light:${npcId}:${day}`), 'light');
  const roll = rng.next();
  const hearts = options.hearts ?? 0;
  const lowBias = hearts >= 6 || options.ignored ? 0.34 : 0.18;
  if (roll < 0.14) return 'away';
  if (roll < 0.14 + lowBias) return 'low';
  if (roll < 0.14 + lowBias + 0.14) return 'sick';
  return 'cooking';
}

export function windowStateFor(state: GameState, npcId: string): WindowState {
  const npc = state.npcs[npcId];
  const status = npcDayStatus(state.seed, state.day, npcId, {
    hearts: npc?.hearts ?? 0,
  });
  return windowForStatus(status);
}

/** 玩家在居民家附近看到窗户后记下状态。 */
export function markWindowSeen(state: GameState, npcId: string): WindowState {
  const code = windowStateFor(state, npcId);
  state.lights[npcId] = code;
  return code;
}

export function seenWindow(state: GameState, npcId: string): WindowState | null {
  const value = state.lights[npcId];
  if (value === undefined) return null;
  return value as WindowState;
}

export interface SeenWindow {
  npcId: string;
  state: WindowState;
  name: string;
  status: string;
}

/** Tab 手绘地图上显示的已见窗灯。 */
export function seenWindows(state: GameState): SeenWindow[] {
  const out: SeenWindow[] = [];
  for (const [npcId, value] of Object.entries(state.lights)) {
    const code = value as WindowState;
    const def = WINDOW_STATES[code];
    if (!def) continue;
    out.push({
      npcId,
      state: code,
      name: def.name,
      status: STATUS_NAMES[def.status],
    });
  }
  return out;
}

/** 日切清空当天的窗灯记录。 */
export function resetLights(state: GameState): void {
  state.lights = {};
}

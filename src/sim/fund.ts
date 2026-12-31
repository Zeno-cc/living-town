// M07 共建基金与镇容变化（设计文档 §4 M07）：
// 每季最后一天贴账本，3 项提案各有金币门槛；捐款达标后写进存档 tile 状态。

import { regionTileKey } from './regions';
import type { GameState, TileState } from './state';

export type ProposalId = 'bridge' | 'lamps' | 'flowerbed';

export interface ProposalDef {
  id: ProposalId;
  name: string;
  summary: string;
  cost: number;
}

export const PROPOSALS: readonly ProposalDef[] = [
  { id: 'bridge', name: '修桥', summary: '把河上那座断桥接上，过河不用绕路。', cost: 300 },
  { id: 'lamps', name: '装路灯', summary: '镇中心的主路装三盏灯，夜里亮起来。', cost: 200 },
  { id: 'flowerbed', name: '修花坛', summary: '广场边补两个花坛，春天开花。', cost: 150 },
];

export const LEDGER_DAY_OF_SEASON = 28;

export function proposalById(id: string): ProposalDef | undefined {
  return PROPOSALS.find((p) => p.id === id);
}

export function isLedgerDay(day: number): boolean {
  return ((day - 1) % 28) + 1 === LEDGER_DAY_OF_SEASON;
}

export function ledgerOpen(state: GameState): boolean {
  return isLedgerDay(state.day);
}

export function isBuilt(state: GameState, id: string): boolean {
  return state.fund.built.includes(id);
}

export function donatedTo(state: GameState, id: string): number {
  return state.fund.donations[id] ?? 0;
}

export interface CommunityParts {
  hearts: number;
  festivals: number;
  quests: number;
}

/** 全镇社区感（0–100）：好感总和 ×0.4 + 节日参与 ×0.3 + 委托完成度 ×0.3。 */
export function communityParts(state: GameState): CommunityParts {
  const ids = Object.keys(state.npcs);
  const heartSum = Object.values(state.npcs).reduce((sum, npc) => sum + npc.hearts, 0);
  const maxHearts = Math.max(1, ids.length * 10);
  const hearts = (heartSum / maxHearts) * 100;
  let festivals = 0;
  for (const key of Object.keys(state.flags)) {
    if (key.startsWith('festival:done:') && state.flags[key] === 1) festivals += 1;
  }
  let questsDone = 0;
  for (const quest of state.quests) {
    if (quest.state === 'done') questsDone += 1;
  }
  return {
    hearts,
    festivals: Math.min(100, (festivals / 4) * 100),
    quests: Math.min(100, (questsDone / 5) * 100),
  };
}

export function communityScore(state: GameState): number {
  const parts = communityParts(state);
  return Math.round(parts.hearts * 0.4 + parts.festivals * 0.3 + parts.quests * 0.3);
}

export interface LedgerRow {
  id: ProposalId;
  name: string;
  summary: string;
  cost: number;
  donated: number;
  built: boolean;
}

export function ledgerRows(state: GameState): LedgerRow[] {
  return PROPOSALS.map((p) => ({
    id: p.id,
    name: p.name,
    summary: p.summary,
    cost: p.cost,
    donated: donatedTo(state, p.id),
    built: isBuilt(state, p.id),
  }));
}

export function canDonate(state: GameState, id: string): boolean {
  const def = proposalById(id);
  if (!def) return false;
  if (isBuilt(state, id)) return false;
  return ledgerOpen(state);
}

const LAMP_TILES: readonly [number, number][] = [
  [32, 26],
  [9, 32],
  [43, 32],
  [52, 32],
];

const FLOWER_TILES: readonly [number, number][] = [
  [29, 33],
  [35, 33],
];

const BRIDGE_X = [30, 31];
const BRIDGE_Y = [52, 53, 54, 55, 56, 57, 58, 59, 60, 61];

function tileOf(state: GameState, key: number): TileState {
  const existing = state.tiles[key];
  if (existing) return existing;
  const created: TileState = {};
  state.tiles[key] = created;
  return created;
}

/** 提案达标后真的改地图：写进 tile 状态或 flags。 */
export function applyBuildEffects(state: GameState, id: ProposalId): void {
  if (id === 'bridge') {
    for (const x of BRIDGE_X) {
      for (const y of BRIDGE_Y) {
        tileOf(state, regionTileKey('river', x, y)).kind = 'bridge';
      }
    }
  } else if (id === 'lamps') {
    for (const [x, y] of LAMP_TILES) {
      const tile = tileOf(state, regionTileKey('town', x, y));
      tile.kind = 'path';
      tile.decor = 2;
    }
  } else if (id === 'flowerbed') {
    for (const [x, y] of FLOWER_TILES) {
      tileOf(state, regionTileKey('town', x, y)).kind = 'flowerbed';
    }
  }
  state.flags[`fund:built:${id}`] = 1;
}

export interface DonateResult {
  ok: boolean;
  built: boolean;
  message: string;
}

export function donate(state: GameState, id: string, amount: number): DonateResult {
  const def = proposalById(id);
  if (!def) return { ok: false, built: false, message: '账本上没有这项' };
  if (!ledgerOpen(state)) return { ok: false, built: false, message: '账本只在季末那一天贴出来' };
  if (isBuilt(state, id)) return { ok: false, built: false, message: `${def.name}已经动工了` };
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, built: false, message: '捐款金额不对' };
  }
  const need = def.cost - donatedTo(state, id);
  const paid = Math.min(Math.floor(amount), Math.max(0, need), Math.max(0, Math.floor(state.gold)));
  if (paid <= 0) return { ok: false, built: false, message: '金币不够' };
  state.gold -= paid;
  state.fund.donations[id] = donatedTo(state, id) + paid;
  if (donatedTo(state, id) >= def.cost) {
    state.fund.built.push(id);
    applyBuildEffects(state, def.id);
    return { ok: true, built: true, message: `${def.name}凑够了，全镇开工！` };
  }
  return {
    ok: true,
    built: false,
    message: `捐了 ${paid} 金币给${def.name}（${donatedTo(state, id)}/${def.cost}）`,
  };
}

/** 地图上已建成的东西。 */
export function fundBuilt(state: GameState): ProposalId[] {
  return state.fund.built.filter(
    (id): id is ProposalId => proposalById(id) !== undefined,
  ) as ProposalId[];
}

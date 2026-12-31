import { describe, expect, it } from 'vitest';
import { createNewSave } from '../../src/sim/save';
import { regionTileKey } from '../../src/sim/regions';
import {
  LEDGER_DAY_OF_SEASON,
  PROPOSALS,
  applyBuildEffects,
  canDonate,
  communityParts,
  communityScore,
  donate,
  donatedTo,
  fundBuilt,
  isBuilt,
  isLedgerDay,
  ledgerOpen,
  ledgerRows,
  proposalById,
} from '../../src/sim/fund';

function ledgerState() {
  const state = createNewSave(42, 1);
  state.day = LEDGER_DAY_OF_SEASON;
  state.gold = 1000;
  return state;
}

describe('ledger day', () => {
  it('opens on the last day of each season', () => {
    expect(isLedgerDay(28)).toBe(true);
    expect(isLedgerDay(56)).toBe(true);
    expect(isLedgerDay(1)).toBe(false);
    expect(isLedgerDay(27)).toBe(false);
    const state = createNewSave(42, 1);
    state.day = 28;
    expect(ledgerOpen(state)).toBe(true);
    state.day = 10;
    expect(ledgerOpen(state)).toBe(false);
  });
});

describe('community score', () => {
  it('combines hearts, festivals and quests', () => {
    const state = createNewSave(42, 1);
    state.npcs = {
      a: { id: 'a', x: 0, y: 0, facing: 'down', hearts: 10 },
      b: { id: 'b', x: 0, y: 0, facing: 'down', hearts: 10 },
    };
    state.flags['festival:done:7'] = 1;
    state.flags['festival:done:35'] = 1;
    state.quests = [
      { id: 'q1', state: 'done' },
      { id: 'q2', state: 'done' },
      { id: 'q3', state: 'active' },
    ];
    const parts = communityParts(state);
    expect(parts.hearts).toBe(100);
    expect(parts.festivals).toBe(50);
    expect(parts.quests).toBe(40);
    expect(communityScore(state)).toBe(Math.round(100 * 0.4 + 50 * 0.3 + 40 * 0.3));
  });

  it('handles an empty town', () => {
    const state = createNewSave(42, 1);
    const parts = communityParts(state);
    expect(parts.hearts).toBe(0);
    expect(parts.festivals).toBe(0);
    expect(communityScore(state)).toBe(0);
  });
});

describe('donations', () => {
  it('rejects donations outside the ledger day and unknown proposals', () => {
    const state = ledgerState();
    expect(proposalById('nope')).toBeUndefined();
    expect(donate(state, 'nope', 10).ok).toBe(false);
    state.day = 3;
    expect(donate(state, 'lamps', 10).ok).toBe(false);
    expect(canDonate(state, 'lamps')).toBe(false);
  });

  it('accepts partial donations and refuses bad amounts', () => {
    const state = ledgerState();
    expect(canDonate(state, 'flowerbed')).toBe(true);
    expect(donate(state, 'flowerbed', 0).ok).toBe(false);
    expect(donate(state, 'flowerbed', Number.NaN).ok).toBe(false);
    const partial = donate(state, 'flowerbed', 50);
    expect(partial.ok).toBe(true);
    expect(partial.built).toBe(false);
    expect(donatedTo(state, 'flowerbed')).toBe(50);
    expect(state.gold).toBe(950);
    state.gold = 0;
    expect(donate(state, 'flowerbed', 100).ok).toBe(false);
  });

  it('builds a proposal when the target is met and changes the map', () => {
    const state = ledgerState();
    const result = donate(state, 'flowerbed', 150);
    expect(result.ok).toBe(true);
    expect(result.built).toBe(true);
    expect(isBuilt(state, 'flowerbed')).toBe(true);
    expect(fundBuilt(state)).toEqual(['flowerbed']);
    expect(donate(state, 'flowerbed', 10).ok).toBe(false);
    const rows = ledgerRows(state);
    expect(rows.find((row) => row.id === 'flowerbed')?.built).toBe(true);
    expect(rows).toHaveLength(PROPOSALS.length);
    expect(state.tiles[regionTileKey('town', 29, 33)].kind).toBe('flowerbed');
  });

  it('caps donations at what is still needed and applies bridge and lamp effects', () => {
    const state = ledgerState();
    state.gold = 1000;
    const bridge = donate(state, 'bridge', 999);
    expect(bridge.built).toBe(true);
    expect(state.gold).toBe(1000 - 300);
    expect(state.tiles[regionTileKey('river', 30, 55)].kind).toBe('bridge');
    const lamps = donate(state, 'lamps', 500);
    expect(lamps.built).toBe(true);
    expect(state.tiles[regionTileKey('town', 32, 26)].decor).toBe(2);
    expect(state.flags['fund:built:lamps']).toBe(1);
    expect(fundBuilt(state).sort()).toEqual(['bridge', 'lamps']);
  });

  it('applies build effects idempotently', () => {
    const state = ledgerState();
    applyBuildEffects(state, 'bridge');
    applyBuildEffects(state, 'lamps');
    applyBuildEffects(state, 'flowerbed');
    expect(state.tiles[regionTileKey('river', 31, 61)].kind).toBe('bridge');
    expect(fundBuilt(state)).toEqual([]);
  });
});

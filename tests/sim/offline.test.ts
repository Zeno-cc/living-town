import { describe, expect, it } from 'vitest';
import { createNewSave } from '../../src/sim/save';
import {
  OFFLINE_DAY_MS,
  acknowledgeOffline,
  emptyOffline,
  hasCaretaker,
  offlineDaysBetween,
  offlineSummary,
  recordOffline,
  waterOnReturn,
} from '../../src/sim/offline';
import type { Rumor } from '../../src/sim/state';

const NAMES = ['阿岚', '苏禾', '周棠'];

function playerRumor(): Rumor {
  return {
    id: 'r1',
    subject: 'player',
    claim: '你把桥卖了',
    detail: {},
    valence: -1,
    confidence: 0.8,
    source: 'alan',
    ttl: 3,
    path: [],
    refs: [],
  };
}

describe('M15 offline chronicle', () => {
  it('counts whole missed days from savedAt to now', () => {
    expect(offlineDaysBetween(0, OFFLINE_DAY_MS - 1)).toBe(0);
    expect(offlineDaysBetween(0, OFFLINE_DAY_MS)).toBe(1);
    expect(offlineDaysBetween(0, OFFLINE_DAY_MS * 2 + 5)).toBe(2);
    expect(offlineDaysBetween(100, 50)).toBe(0);
    expect(offlineDaysBetween(Number.NaN, 50)).toBe(0);
    expect(emptyOffline()).toEqual({ days: 0, lines: [], shown: true });
  });

  it('writes three deterministic summary lines without penalising crops', () => {
    const state = createNewSave(42, 0);
    state.day = 12;
    const lines = offlineSummary(state, 2, { names: NAMES, rumor: playerRumor() });
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatch(/^第 12 天，[晴雨]。.+。$/);
    expect(lines[0]).toMatch(/店没开门|把门关了半日|一整天没露面/);
    expect(lines[1]).toBe('镇上在传：你把桥卖了。');
    expect(offlineSummary(state, 2, { names: NAMES, rumor: playerRumor() })).toEqual(lines);

    const quiet = offlineSummary(state, 1, { names: [] });
    expect(quiet[1]).toMatch(/没人提起你|没什么新鲜事/);
    expect(quiet[0]).toContain('镇上的人');

    const other = offlineSummary(state, 1, { names: NAMES, rumor: { ...playerRumor(), subject: 'alan' } });
    expect(other[1]).not.toContain('你把桥卖了');
  });

  it('records a log only after at least one missed day and waters the farm', () => {
    const state = createNewSave(42, 0);
    expect(recordOffline(state, 0, { names: NAMES })).toEqual(state.offline);
    const log = recordOffline(state, 3, { names: NAMES, rumor: playerRumor() });
    expect(log.days).toBe(3);
    expect(log.shown).toBe(false);
    expect(state.offline.lines).toHaveLength(3);

    state.tiles[1] = { tilled: true };
    state.tiles[2] = { tilled: true, watered: true };
    state.tiles[3] = { crop: { crop: 'parsnip', stage: 1, daysGrown: 1 } };
    expect(waterOnReturn(state)).toBe(1);
    expect(state.tiles[1].watered).toBe(true);
    expect(waterOnReturn(state)).toBe(0);

    expect(hasCaretaker(state)).toBe(false);
    state.npcs.alan = { id: 'alan', x: 0, y: 0, facing: 'down', hearts: 6 };
    expect(hasCaretaker(state)).toBe(true);

    acknowledgeOffline(state);
    expect(state.offline.shown).toBe(true);
    const empty = createNewSave(1, 0);
    acknowledgeOffline(empty);
    expect(empty.offline.shown).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import { createNewSave } from '../../src/sim/save';
import {
  STATUS_NAMES,
  WINDOW_STATES,
  markWindowSeen,
  npcDayStatus,
  resetLights,
  seenWindow,
  seenWindows,
  statusForWindow,
  windowForStatus,
  windowStateFor,
  type NpcDayStatus,
  type WindowState,
} from '../../src/sim/lights';

describe('window states', () => {
  it('maps four window states to four daily statuses', () => {
    for (const code of [0, 1, 2, 3] as WindowState[]) {
      const status = statusForWindow(code);
      expect(windowForStatus(status)).toBe(code);
      expect(WINDOW_STATES[code].name.length).toBeGreaterThan(0);
      expect(STATUS_NAMES[status].length).toBeGreaterThan(0);
    }
    const statuses: NpcDayStatus[] = ['away', 'low', 'sick', 'cooking'];
    expect(new Set(statuses.map((s) => windowForStatus(s))).size).toBe(4);
  });

  it('derives a deterministic daily status for every resident', () => {
    expect(npcDayStatus(42, 3, 'alan')).toBe(npcDayStatus(42, 3, 'alan'));
    const seen = new Set<NpcDayStatus>();
    for (let seed = 0; seed < 60; seed += 1) {
      seen.add(npcDayStatus(seed, 1, 'alan'));
      seen.add(npcDayStatus(seed, 2, 'alan', { hearts: 8, ignored: true }));
    }
    expect(seen.size).toBe(4);
  });
});

describe('seen window lights', () => {
  it('records the current window state when the player looks at a home', () => {
    const state = createNewSave(42, 3);
    expect(seenWindow(state, 'alan')).toBeNull();
    const code = markWindowSeen(state, 'alan');
    expect(code).toBe(windowStateFor(state, 'alan'));
    expect(seenWindow(state, 'alan')).toBe(code);
    const list = seenWindows(state);
    expect(list).toHaveLength(1);
    expect(list[0].npcId).toBe('alan');
    expect(list[0].state).toBe(code);
    expect(list[0].name).toBe(WINDOW_STATES[code].name);
  });

  it('ignores unknown stored codes and clears on day roll', () => {
    const state = createNewSave(42, 3);
    state.lights = { alan: 9, suhe: 1 };
    expect(seenWindows(state)).toHaveLength(1);
    expect(seenWindows(state)[0].npcId).toBe('suhe');
    resetLights(state);
    expect(seenWindows(state)).toEqual([]);
  });
});

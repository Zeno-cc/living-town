// 跨季确定性审计（验收 #7 / #8 / #10 的端到端形式）：npm run sim:season -- --assert-mention 3
// 由 tools/sim-season.mjs 传入 SIM_SEASON_ASSERT_MENTION / SIM_SEASON_SEED，不读系统时间。

import { describe, expect, it } from 'vitest';
import { npcs } from '../../src/data';
import { CHRONICLE_ANCHORS, chronicleMentionId } from '../../src/sim/chronicle';
import type { WorldEvent } from '../../src/sim/npc';
import { stateHash } from '../../src/sim/save';
import { SimBridge } from '../../src/ui/simBridge';

const SEED = Number(process.env.SIM_SEASON_SEED ?? '20260301');
const ASSERT_MENTION = Number(process.env.SIM_SEASON_ASSERT_MENTION ?? '3');
const NOW = () => 1_700_000_000_000;

function makeBridge(seed = SEED): SimBridge {
  return SimBridge.createNew(NOW, { seed, start: { x: 8, y: 52 } });
}

function sleepTo(bridge: SimBridge, day: number): void {
  while (bridge.state.day < day) bridge.sleep();
}

function allEvents(bridge: SimBridge): WorldEvent[] {
  const seen = new Map<string, WorldEvent>();
  for (const bank of Object.values(bridge.memory())) {
    for (const event of bank.eventLog) {
      if (!seen.has(event.id)) seen.set(event.id, event);
    }
  }
  return [...seen.values()];
}

describe(`sim:season（seed=${SEED}, assert-mention=${ASSERT_MENTION}）`, () => {
  it('clears rumors after 5 days and settles them into townlog.seeds', () => {
    const bridge = makeBridge();
    bridge.seedRumor({
      id: 'season_rumor',
      subject: 'player',
      claim: '农场主一夜收了十亩地',
      detail: { number: 10, degree: '很多', time: '昨天' },
      valence: 1,
      origin: 'observed',
      source: 'alan',
      refs: ['e_1_1'],
    });
    expect(bridge.spreadRumor('season_rumor', 'alan', 'suhe')).not.toBeNull();
    expect(bridge.spreadRumor('season_rumor', 'suhe', 'zhoutang')).not.toBeNull();
    expect(bridge.spreadRumor('season_rumor', 'zhoutang', 'laomai')).not.toBeNull();
    expect(bridge.rumors().find((rumor) => rumor.id === 'season_rumor')?.ttl).toBe(0);

    sleepTo(bridge, 6);
    expect(bridge.state.day).toBe(6);
    expect(bridge.rumors()).toHaveLength(0);
    const seed = bridge.townlogSeeds().find((entry) => entry.id === 'season_rumor');
    expect(seed).toBeDefined();
    expect(seed?.claim).toBe('农场主一夜收了十亩地');
  });

  it('queues at least the asserted number of residents to mention the week-1 chronicle on day 29', () => {
    const bridge = makeBridge();
    sleepTo(bridge, 28);
    expect(bridge.state.day).toBe(28);
    expect(bridge.chronicleAnchors()).toHaveLength(0);

    bridge.sleep();
    expect(bridge.state.day).toBe(29);
    expect(bridge.chronicleAnchors()).toHaveLength(npcs.length);

    const pending = npcs
      .map((npc) => npc.id)
      .filter((id) => bridge.memory()[id]?.pendingMention.includes(chronicleMentionId(28)) === true);
    expect(pending.length).toBeGreaterThanOrEqual(ASSERT_MENTION);

    for (const id of pending) {
      const anchor = bridge.chronicleOf(id)?.anchor ?? '';
      expect(CHRONICLE_ANCHORS).toContain(anchor);
      let line = '';
      for (let attempt = 0; attempt < 3; attempt += 1) {
        line = bridge.npcLine(id, 'greet');
        if (line.includes(anchor)) break;
      }
      expect(line).toContain(anchor);
    }
  });

  it('keeps every day <= 7 / importance >= 7 event referenced by a chronicle at day 112', () => {
    const bridge = makeBridge();
    sleepTo(bridge, 112);
    expect(bridge.state.day).toBe(112);

    const early = new Map<string, { day: number; importance: number }>();
    for (const bank of Object.values(bridge.memory())) {
      for (const event of bank.eventLog) {
        if (event.day <= 7 && event.importance >= 7) {
          early.set(event.id, { day: event.day, importance: event.importance });
        }
      }
    }
    expect(early.size).toBeGreaterThan(0);

    const refs = new Set<string>();
    for (const bank of Object.values(bridge.memory())) {
      for (const entry of bank.chronicle) {
        for (const ref of entry.refs) refs.add(ref);
      }
    }
    const missing = [...early.keys()].filter((id) => !refs.has(id));
    expect(missing).toEqual([]);
  });

  it('replays day 28 / 29 / 35 / 112 identically for the same seed', () => {
    const a = makeBridge();
    const b = makeBridge();
    sleepTo(a, 28);
    sleepTo(b, 28);
    expect(stateHash(a.state)).toBe(stateHash(b.state));

    sleepTo(a, 29);
    sleepTo(b, 29);
    expect(stateHash(a.state)).toBe(stateHash(b.state));

    sleepTo(a, 35);
    sleepTo(b, 35);
    expect(a.state.day).toBe(35);
    expect(stateHash(a.state)).toBe(stateHash(b.state));

    sleepTo(a, 112);
    sleepTo(b, 112);
    expect(a.state.day).toBe(112);
    expect(stateHash(a.state)).toBe(stateHash(b.state));

    expect(allEvents(a).some((event) => event.kind === 'npc_event')).toBe(true);
    expect(a.chronicleAnchors()).toHaveLength(npcs.length);
  });
});

import { describe, expect, it } from 'vitest';
import {
  CHRONICLE_DAYS,
  CHRONICLE_REFS_MIN,
  MENTION_SPEAKERS,
  buildChronicle,
  chronicleAnchor,
  chronicleMentionId,
  chronicleMentionLine,
  chronicleRefs,
  chronicleText,
  consumeChronicleMention,
  isChronicleDay,
  isChronicleDayAfter,
  latestChronicle,
  mentionSpeakers,
  pendingChronicleEntry,
  scheduleChronicleMentions,
  writeChronicle,
} from '../../src/sim/chronicle';
import {
  createMemoryBank,
  makeEvent,
  rememberEvent,
  type MemoryBank,
} from '../../src/sim/npc';
import type { Rumor } from '../../src/sim/state';

function bankWithEvents(): MemoryBank {
  const bank = createMemoryBank();
  rememberEvent(
    bank,
    makeEvent({
      seq: 1,
      day: 2,
      kind: 'npc_event',
      actor: 'alan',
      subjects: ['alan', 'player'],
      text: '阿岚和农场主吵了一架',
      valence: -1,
    }),
    { ownerId: 'alan' },
  );
  rememberEvent(
    bank,
    makeEvent({
      seq: 2,
      day: 3,
      kind: 'gift_correct',
      actor: 'alan',
      subjects: ['player'],
      text: '农场主送了阿岚一份礼',
      valence: 1,
    }),
    { ownerId: 'alan' },
  );
  rememberEvent(
    bank,
    makeEvent({ seq: 3, day: 4, kind: 'greet', actor: 'alan', subjects: ['alan'], text: '打过招呼' }),
    { ownerId: 'alan' },
  );
  return bank;
}

function rumor(overrides: Partial<Rumor> = {}): Rumor {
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
    refs: ['e_1_9'],
    ...overrides,
  };
}

describe('M01 pinned memory and season chronicle', () => {
  it('fires on days 28/56/84/112 and the day after', () => {
    expect(CHRONICLE_DAYS).toEqual([28, 56, 84, 112]);
    expect(isChronicleDay(28)).toBe(true);
    expect(isChronicleDay(29)).toBe(false);
    expect(isChronicleDay(0)).toBe(false);
    expect(isChronicleDayAfter(29)).toBe(true);
    expect(isChronicleDayAfter(30)).toBe(false);
    expect(isChronicleDayAfter(1)).toBe(false);
    expect(chronicleAnchor(42, 'alan', 28)).toBe(chronicleAnchor(42, 'alan', 28));
  });

  it('compresses pinned events, volatile weight and a confident rumor with >=3 refs', () => {
    const bank = bankWithEvents();
    const refs = chronicleRefs(bank, [rumor()], 'alan', 28);
    expect(refs.length).toBeGreaterThanOrEqual(CHRONICLE_REFS_MIN);
    expect(refs.length).toBeLessThanOrEqual(4);
    expect(refs).toContain('r1');
    expect(new Set(refs).size).toBe(refs.length);

    const entry = buildChronicle(42, 'alan', '阿岚', 28, bank, [rumor()]);
    expect(entry.day).toBe(28);
    expect(entry.anchor).toBe(chronicleAnchor(42, 'alan', 28));
    expect(entry.refs.length).toBeGreaterThanOrEqual(3);
    expect(entry.text).toContain(entry.anchor);
    expect(entry.text).toContain('阿岚');
    expect(entry.text).toContain('你把桥卖了');

    const empty = createMemoryBank();
    expect(chronicleRefs(empty, [], 'alan', 28)).toEqual([]);
    expect(chronicleText('阿岚', '那场雨', 28, undefined, undefined)).toContain('刚搬来的那个农场主');
    const copy = buildChronicle(42, 'alan', '阿岚', 28, bank, [rumor()]);
    expect(buildChronicle(42, 'alan', '阿岚', 28, bank, [rumor()])).toEqual(copy);
  });

  it('keeps chronicles once per day forever', () => {
    const bank = bankWithEvents();
    expect(latestChronicle(bank)).toBeUndefined();
    expect(latestChronicle(undefined)).toBeUndefined();
    const entry = buildChronicle(42, 'alan', '阿岚', 28, bank, []);
    expect(writeChronicle(bank, entry)).toBe(true);
    expect(writeChronicle(bank, entry)).toBe(false);
    expect(latestChronicle(bank)?.day).toBe(28);
    for (let i = 0; i < 6; i += 1) {
      writeChronicle(bank, { ...entry, day: 56 + i * 28 });
    }
    expect(bank.chronicle.length).toBeLessThanOrEqual(4);
    expect(latestChronicle(bank)?.day).toBe(196);
  });

  it('forces three speakers to mention the chronicle on first talk from day 29', () => {
    const ids = ['alan', 'suhe', 'zhoutang', 'laomai', 'achao', 'linyan'];
    expect(MENTION_SPEAKERS).toBe(3);
    const speakers = mentionSpeakers(42, 29, ids);
    expect(speakers).toHaveLength(3);
    expect(new Set(speakers).size).toBe(3);
    expect(mentionSpeakers(42, 29, ids)).toEqual(speakers);
    expect(mentionSpeakers(42, 29, [])).toEqual([]);

    const banks: Record<string, MemoryBank> = {};
    for (const id of ids) {
      banks[id] = createMemoryBank();
      writeChronicle(banks[id], { day: 28, anchor: '那场雨', text: '那场雨', refs: ['e_2_1'] });
    }
    expect(scheduleChronicleMentions(42, 30, ids, banks)).toEqual([]);
    const scheduled = scheduleChronicleMentions(42, 29, ids, banks);
    expect(scheduled).toEqual(speakers);
    expect(scheduleChronicleMentions(42, 29, ids, banks)).toEqual(speakers);
    for (const id of scheduled) {
      expect(banks[id].pendingMention).toEqual([chronicleMentionId(28)]);
    }
    const bank = banks[scheduled[0]];
    expect(pendingChronicleEntry(bank)?.anchor).toBe('那场雨');
    expect(consumeChronicleMention(bank)?.day).toBe(28);
    expect(consumeChronicleMention(bank)).toBeUndefined();
    expect(pendingChronicleEntry(bank)).toBeUndefined();

    const odd = createMemoryBank();
    odd.pendingMention.push('chronicle:99', 'e_1_1');
    expect(pendingChronicleEntry(odd)).toBeUndefined();
    expect(chronicleMentionLine({ day: 28, anchor: '那场雨', text: '', refs: [] }, undefined)).toBe(
      '「那场雨那天，我还记得。」',
    );
    expect(chronicleMentionLine({ day: 28, anchor: '那场雨', text: '', refs: [] }, '吵了一架')).toBe(
      '「那场雨那天——吵了一架，我还记得。」',
    );
  });
});

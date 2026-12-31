import { describe, expect, it } from 'vitest';
import {
  AFFINITY_MAX,
  AFFINITY_MIN,
  DECAY_PER_DAY,
  HEART_THRESHOLDS,
  IMPORTANCE,
  MEMORY_CAPACITY,
  addChronicle,
  addHearts,
  addReflection,
  adjustRelation,
  clampAffinity,
  clampHearts,
  clampTrust,
  consumeMention,
  createMemoryBank,
  createRelations,
  createSocialState,
  crossedHeartThresholds,
  decayedWeight,
  giveGift,
  giftDelta,
  importanceOf,
  makeEvent,
  peekMention,
  queueMention,
  rememberEvent,
  retrieveEvents,
  scoreEvent,
  shouldReflect,
  tagFor,
  tagOverlap,
} from '../../src/sim/npc';
import type { MemoryBank, WorldEvent } from '../../src/sim/npc';
import type { Tastes } from '../../src/sim/npc';

const tastes: Tastes = { loves: ['parsnip'], likes: ['potato'], dislikes: ['corn'] };

function event(overrides: Partial<Parameters<typeof makeEvent>[0]> = {}): WorldEvent {
  return makeEvent({
    seq: 1,
    day: 1,
    kind: 'greet',
    actor: 'alan',
    subjects: ['player'],
    text: '打了个招呼',
    ...overrides,
  });
}

describe('importance table', () => {
  it('matches design §7.6 for every kind', () => {
    expect(IMPORTANCE).toEqual({
      greet: 1,
      gift_correct: 6,
      gift_wrong: 3,
      ship_3plus: 4,
      quest_done: 5,
      festival_absent: 7,
      late_night: 5,
      refuse_invite: 6,
      threshold_heart: 8,
      rumor_false: 7,
      npc_event: 9,
      player_said: 8,
    });
  });

  it('adds 3 to quest_done that belongs to the npc', () => {
    expect(importanceOf('quest_done')).toBe(5);
    expect(importanceOf('quest_done', { forNpc: true })).toBe(8);
    expect(importanceOf('greet', { forNpc: true })).toBe(1);
  });
});

describe('makeEvent', () => {
  it('fills season, week and id from the day', () => {
    const e = event({ seq: 4, day: 29 });
    expect(e.id).toBe('e_29_4');
    expect(e.season).toBe(1);
    expect(e.week).toBe(5);
    expect(e.importance).toBe(1);
    expect(e.valence).toBe(0);
    expect(e.witnesses).toEqual([]);
    expect(e.taint).toBe(false);
    expect(e.pin).toBe(false);
  });

  it('keeps caller supplied importance, witnesses, valence and taint', () => {
    const e = event({
      kind: 'player_said',
      valence: -1,
      witnesses: ['alan', 'zhoutang'],
      taint: true,
      pin: true,
      importance: 5,
    });
    expect(e.importance).toBe(5);
    expect(e.pin).toBe(true);
    expect(e.taint).toBe(true);
    expect(e.valence).toBe(-1);
    expect(e.witnesses).toEqual(['alan', 'zhoutang']);
  });
});

describe('decayedWeight', () => {
  it('decays 0.85 per day and never goes negative in age', () => {
    const e = event({ kind: 'threshold_heart', day: 10 });
    expect(decayedWeight(e, 10)).toBe(8);
    expect(decayedWeight(e, 11)).toBeCloseTo(8 * DECAY_PER_DAY, 10);
    expect(decayedWeight(e, 9)).toBe(8);
    expect(decayedWeight(e, 30)).toBeLessThan(1);
  });
});

describe('rememberEvent', () => {
  it('routes high importance events about the player into pinned', () => {
    const bank = createMemoryBank();
    const slot = rememberEvent(bank, event({ kind: 'threshold_heart' }));
    expect(slot).toBe('pinned');
    expect(bank.pinned).toHaveLength(1);
    expect(bank.episodic).toHaveLength(0);
  });

  it('pins npc_event that names the owner or lists them as first witness', () => {
    const bank = createMemoryBank();
    const named = rememberEvent(bank, event({ kind: 'npc_event', subjects: ['alan'] }), {
      ownerId: 'alan',
    });
    expect(named).toBe('pinned');
    const witness = rememberEvent(
      bank,
      event({ seq: 2, kind: 'npc_event', subjects: ['zhoutang'], witnesses: ['alan'] }),
      { ownerId: 'alan' },
    );
    expect(witness).toBe('pinned');
  });

  it('keeps high importance events out of pinned when they involve nobody', () => {
    const bank = createMemoryBank();
    const slot = rememberEvent(bank, event({ kind: 'npc_event', subjects: ['zhoutang'] }), {
      ownerId: 'alan',
    });
    expect(slot).toBe('episodic');
  });

  it('treats the pin flag as a force pin for important events', () => {
    const bank = createMemoryBank();
    const slot = rememberEvent(
      bank,
      event({ kind: 'player_said', subjects: ['zhoutang'], pin: true }),
      { ownerId: 'alan' },
    );
    expect(slot).toBe('pinned');
  });

  it('evicts the lowest importance pinned event when full', () => {
    const bank = createMemoryBank();
    for (let i = 0; i < MEMORY_CAPACITY.pinned; i += 1) {
      rememberEvent(bank, event({ seq: i, kind: 'threshold_heart', importance: 8 }));
    }
    expect(bank.pinned).toHaveLength(MEMORY_CAPACITY.pinned);
    const replaced = event({ seq: 99, kind: 'npc_event', importance: 9 });
    rememberEvent(bank, replaced);
    expect(bank.pinned).toHaveLength(MEMORY_CAPACITY.pinned);
    expect(bank.pinned.map((e) => e.id)).toContain(replaced.id);
  });

  it('drops a new pinned event that is weaker than every resident one', () => {
    const bank = createMemoryBank();
    for (let i = 0; i < MEMORY_CAPACITY.pinned; i += 1) {
      rememberEvent(bank, event({ seq: i, kind: 'npc_event', subjects: ['alan'] }), {
        ownerId: 'alan',
      });
    }
    const weaker = event({ seq: 50, kind: 'threshold_heart', subjects: ['player'] });
    rememberEvent(bank, weaker);
    expect(bank.pinned).toHaveLength(MEMORY_CAPACITY.pinned);
    expect(bank.pinned.map((e) => e.id)).not.toContain(weaker.id);
  });

  it('keeps episodic at capacity by dropping the lowest decayed weight', () => {
    const bank = createMemoryBank();
    for (let i = 0; i < MEMORY_CAPACITY.episodic; i += 1) {
      rememberEvent(bank, event({ seq: i, day: 1, kind: 'greet' }), { day: 1 });
    }
    expect(bank.episodic).toHaveLength(MEMORY_CAPACITY.episodic);
    const oldHigh = event({ seq: 100, day: 1, kind: 'gift_correct' });
    rememberEvent(bank, oldHigh, { day: 1 });
    expect(bank.episodic).toHaveLength(MEMORY_CAPACITY.episodic);
    expect(bank.episodic.map((e) => e.id)).toContain(oldHigh.id);
    const fresh = event({ seq: 101, day: 20, kind: 'greet' });
    rememberEvent(bank, fresh, { day: 20 });
    expect(bank.episodic.map((e) => e.id)).toContain(fresh.id);
    expect(bank.episodic).toHaveLength(MEMORY_CAPACITY.episodic);
  });

  it('queues a mention when asked, without duplicates', () => {
    const bank = createMemoryBank();
    const e = event({ kind: 'gift_correct' });
    rememberEvent(bank, e, { mention: true });
    rememberEvent(bank, e, { mention: true });
    expect(bank.pendingMention).toEqual([e.id]);
    const pinnedEvent = event({ seq: 2, kind: 'threshold_heart' });
    rememberEvent(bank, pinnedEvent, { mention: true });
    expect(bank.pendingMention).toEqual([e.id, pinnedEvent.id]);
  });
});

describe('pendingMention queue', () => {
  it('peeks and consumes in order', () => {
    const bank = createMemoryBank();
    queueMention(bank, 'e_1_1');
    queueMention(bank, 'e_1_2');
    expect(peekMention(bank)).toBe('e_1_1');
    expect(consumeMention(bank)).toBe('e_1_1');
    expect(consumeMention(bank)).toBe('e_1_2');
    expect(consumeMention(bank)).toBeUndefined();
    expect(peekMention(bank)).toBeUndefined();
  });
});

describe('reflections and chronicle', () => {
  it('caps reflections at 8 and drops the lowest importance', () => {
    const bank = createMemoryBank();
    for (let i = 0; i < MEMORY_CAPACITY.reflections; i += 1) {
      addReflection(bank, { day: i + 1, text: `r${i}`, importance: 5 });
    }
    addReflection(bank, { day: 9, text: 'strong', importance: 9 });
    expect(bank.reflections).toHaveLength(MEMORY_CAPACITY.reflections);
    expect(bank.reflections.map((r) => r.text)).toContain('strong');
  });

  it('keeps a weaker reflection out of a full bank', () => {
    const bank = createMemoryBank();
    for (let i = 0; i < MEMORY_CAPACITY.reflections; i += 1) {
      addReflection(bank, { day: i + 1, text: `r${i}`, importance: 7 });
    }
    addReflection(bank, { day: 9, text: 'weak', importance: 2 });
    expect(bank.reflections.map((r) => r.text)).not.toContain('weak');
  });

  it('keeps at most 4 chronicle entries, oldest first', () => {
    const bank = createMemoryBank();
    for (let i = 1; i <= 6; i += 1) {
      addChronicle(bank, { day: i * 28, anchor: `a${i}`, text: `t${i}`, refs: ['e_1_1'] });
    }
    expect(bank.chronicle).toHaveLength(MEMORY_CAPACITY.chronicle);
    expect(bank.chronicle.map((c) => c.anchor)).toEqual(['a3', 'a4', 'a5', 'a6']);
  });
});

describe('reflection trigger', () => {
  it('fires when the day adds at least 12 importance', () => {
    const events = [
      event({ kind: 'gift_correct', day: 3 }),
      event({ seq: 2, kind: 'late_night', day: 3 }),
      event({ seq: 3, kind: 'greet', day: 3 }),
    ];
    expect(shouldReflect(events, 3)).toBe(true);
    expect(shouldReflect([event({ kind: 'greet', day: 3 })], 3)).toBe(false);
    expect(shouldReflect(events, 4)).toBe(false);
  });
});

describe('retrieval scoring', () => {
  it('scores recency, importance and tag overlap', () => {
    const fresh = event({ kind: 'gift_correct', day: 10 });
    const stale = event({ seq: 2, kind: 'gift_correct', day: 1 });
    const options = { day: 10, minutes: 360, tags: ['gift_correct'] };
    expect(scoreEvent(fresh, options)).toBeGreaterThan(scoreEvent(stale, options));
  });

  it('computes tag overlap against kind and subjects', () => {
    const e = event({ kind: 'gift_correct', subjects: ['player', 'alan'] });
    expect(tagOverlap(e, [])).toBe(0);
    expect(tagOverlap(e, ['gift_correct'])).toBe(1);
    expect(tagOverlap(e, ['gift_correct', 'alan'])).toBe(1);
    expect(tagOverlap(e, ['gift_correct', 'nobody'])).toBe(0.5);
  });

  it('returns the top events up to the limit', () => {
    const bank = createMemoryBank();
    rememberEvent(bank, event({ kind: 'greet', day: 1 }));
    rememberEvent(bank, event({ seq: 2, kind: 'gift_correct', day: 5 }));
    rememberEvent(bank, event({ seq: 3, kind: 'late_night', day: 5 }));
    const top = retrieveEvents(bank, { day: 5, minutes: 900, limit: 2 });
    expect(top).toHaveLength(2);
    expect(top[0].score).toBeGreaterThanOrEqual(top[1].score);
    expect(retrieveEvents(bank, { day: 5, minutes: 900 })).toHaveLength(3);
  });
});

describe('relations', () => {
  it('starts neutral with trust 0.5', () => {
    const relations = createRelations(['alan', 'zhoutang']);
    expect(relations.alan).toEqual({ affinity: 0, trust: 0.5, tag: 'neutral' });
  });

  it('clamps affinity and trust and derives the tag', () => {
    const relations = createRelations(['alan']);
    expect(tagFor(4)).toBe('friend');
    expect(tagFor(3.9)).toBe('neutral');
    expect(tagFor(-4)).toBe('rival');
    expect(tagFor(-3.9)).toBe('neutral');
    expect(clampAffinity(99)).toBe(AFFINITY_MAX);
    expect(clampAffinity(-99)).toBe(AFFINITY_MIN);
    expect(clampTrust(2)).toBe(1);
    expect(clampTrust(-2)).toBe(0);
    expect(adjustRelation(relations, 'alan', 5, 0.2).tag).toBe('friend');
    expect(adjustRelation(relations, 'alan', -20, -5)).toEqual({
      affinity: AFFINITY_MIN,
      trust: 0,
      tag: 'rival',
    });
  });

  it('creates a missing entry on demand', () => {
    const relations = createRelations([]);
    const relation = adjustRelation(relations, 'laomai', 1);
    expect(relation).toEqual({ affinity: 1, trust: 0.5, tag: 'neutral' });
  });
});

describe('hearts and gifts', () => {
  it('clamps hearts between 0 and 10', () => {
    expect(clampHearts(11)).toBe(10);
    expect(clampHearts(-1)).toBe(0);
    expect(addHearts(9, 2)).toBe(10);
    expect(addHearts(0.5, -1)).toBe(0);
  });

  it('gives +2 for a liked item and -0.5 for a wrong one', () => {
    const social = createSocialState();
    const loved = giveGift(social, 'parsnip', 1, tastes);
    expect(loved).toMatchObject({ ok: true, correct: true, delta: 2, hearts: 2, repeatCount: 1 });
    const wrong = giveGift(social, 'corn', 2, tastes);
    expect(wrong).toMatchObject({ ok: true, correct: false });
    expect(wrong.delta).toBe(-0.5);
    expect(wrong.hearts).toBe(1.5);
    const liked = giveGift(social, 'potato', 3, tastes);
    expect(liked).toMatchObject({ correct: true, delta: 2, hearts: 3.5 });
  });

  it('allows one gift per day', () => {
    const social = createSocialState();
    giveGift(social, 'parsnip', 4, tastes);
    const again = giveGift(social, 'potato', 4, tastes);
    expect(again).toMatchObject({ ok: false, delta: 0, hearts: 2 });
    expect(social.giftCounts.potato).toBeUndefined();
  });

  it('drops to +0.5 from the fourth repeated gift of the same item', () => {
    const social = createSocialState();
    for (let day = 1; day <= 4; day += 1) {
      giveGift(social, 'parsnip', day, tastes);
    }
    expect(social.giftCounts.parsnip).toBe(4);
    expect(social.hearts).toBe(6.5);
    expect(giftDelta(true, 3)).toBe(2);
    expect(giftDelta(true, 4)).toBe(0.5);
    expect(giftDelta(false, 4)).toBe(-0.5);
  });

  it('reports the applied delta when hearts are capped', () => {
    const social = createSocialState(9.5);
    const result = giveGift(social, 'parsnip', 1, tastes);
    expect(result.delta).toBe(0.5);
    expect(result.hearts).toBe(10);
  });

  it('never drops below zero hearts', () => {
    const social = createSocialState(0);
    const result = giveGift(social, 'corn', 1, tastes);
    expect(result.delta).toBe(0);
    expect(result.hearts).toBe(0);
  });

  it('reports crossed heart thresholds', () => {
    expect(HEART_THRESHOLDS).toEqual([2, 4, 6, 8]);
    expect(crossedHeartThresholds(0, 2)).toEqual([2]);
    expect(crossedHeartThresholds(1.5, 4)).toEqual([2, 4]);
    expect(crossedHeartThresholds(4, 4)).toEqual([]);
    expect(crossedHeartThresholds(8, 10)).toEqual([]);
  });
});

describe('memory bank isolation', () => {
  it('starts empty', () => {
    const bank: MemoryBank = createMemoryBank();
    expect(bank).toEqual({
      episodic: [],
      pinned: [],
      reflections: [],
      chronicle: [],
      pendingMention: [],
      eventLog: [],
    });
  });
});

import { describe, expect, it } from 'vitest';
import { RUMOR } from '../../src/sim/constants';
import {
  BELIEF_THRESHOLD,
  DEGREE_LADDER,
  ORIGIN_CONFIDENCE,
  SEED_BELIEVERS_MIN,
  addRumor,
  attenuateConfidence,
  canSeed,
  canSpread,
  clampConfidence,
  createRumor,
  createRumorBook,
  disproveRumor,
  findRumor,
  mutateDetail,
  propagateRumor,
  raiseDegree,
  receivesBelief,
  rumorCount,
  settleSeeds,
  spreadRumor,
  verifyRumor,
} from '../../src/sim/rumor';
import type { RumorRecord } from '../../src/sim/rumor';

function rumor(overrides: Partial<Parameters<typeof createRumor>[0]> = {}): RumorRecord {
  return createRumor({
    id: 'r1',
    subject: 'player',
    claim: '昨天出货了 3 个防风草',
    detail: { number: 3, degree: '一点', time: '昨天' },
    valence: 1,
    origin: 'observed',
    source: 'zhoutang',
    refs: ['e_1_1'],
    ...overrides,
  });
}

describe('createRumor', () => {
  it('uses the origin confidence from the design table', () => {
    expect(ORIGIN_CONFIDENCE).toEqual({
      observed: RUMOR.observedConfidence,
      inferred: RUMOR.inferredConfidence,
      player: 0.7,
    });
    expect(rumor({ origin: 'observed' }).confidence).toBe(0.9);
    expect(rumor({ origin: 'inferred' }).confidence).toBe(0.7);
    expect(rumor({ origin: 'player' }).confidence).toBe(0.7);
  });

  it('defaults ttl to 3 hops, tracks the source as first believer and keeps refs', () => {
    const r = rumor();
    expect(r.ttl).toBe(3);
    expect(r.path).toEqual([]);
    expect(r.believers).toEqual(['zhoutang']);
    expect(r.refs).toEqual(['e_1_1']);
    expect(r.importance).toBe(RUMOR.seedImportance);
    expect(r.stale).toBe(false);
  });

  it('clamps confidence into the legal band and copies the detail', () => {
    const detail = { number: 1 };
    const r = rumor({ confidence: 5, detail });
    expect(r.confidence).toBe(1);
    detail.number = 99;
    expect(r.detail.number).toBe(1);
    expect(clampConfidence(0)).toBe(0.2);
    expect(rumor({ confidence: 0.1 }).confidence).toBe(0.2);
  });

  it('accepts explicit ttl, importance and believers', () => {
    const r = rumor({ ttl: 5, importance: 8, believers: ['alan', 'laomai'] });
    expect(r.ttl).toBe(5);
    expect(r.importance).toBe(8);
    expect(r.believers).toEqual(['alan', 'laomai']);
  });
});

describe('confidence decay', () => {
  it('multiplies by 0.8 per hop with a floor of 0.2', () => {
    expect(attenuateConfidence(0.9)).toBeCloseTo(0.72, 10);
    expect(attenuateConfidence(0.3)).toBeCloseTo(0.24, 10);
    expect(attenuateConfidence(0.2)).toBe(0.2);
    expect(attenuateConfidence(0.1)).toBe(0.2);
  });

  it('believes the message once confidence clears the threshold', () => {
    expect(BELIEF_THRESHOLD).toBe(0.5);
    expect(receivesBelief(0.5)).toBe(true);
    expect(receivesBelief(0.49)).toBe(false);
  });
});

describe('detail mutation (M13)', () => {
  it('raises a degree word one step along the ladder', () => {
    expect(DEGREE_LADDER[0]).toBe('一点');
    expect(raiseDegree('一点')).toBe('一些');
    expect(raiseDegree('很多')).toBe('全镇都知道');
    expect(raiseDegree('全镇都知道')).toBeNull();
    expect(raiseDegree('没听过')).toBeNull();
  });

  it('raises the degree on hop 3, 6, ...', () => {
    const detail = { number: 3, degree: '一点', time: '昨天' };
    expect(mutateDetail(detail, 0)).toEqual({ number: 3, degree: '一些', time: '昨天' });
    expect(detail.degree).toBe('一点');
  });

  it('drops the number on hop 1 when present', () => {
    expect(mutateDetail({ number: 3, degree: '一点', time: '昨天' }, 1)).toEqual({
      degree: '一点',
      time: '昨天',
    });
  });

  it('drops the time on hop 2 when present', () => {
    expect(mutateDetail({ number: 3, degree: '一点', time: '昨天' }, 2)).toEqual({
      number: 3,
      degree: '一点',
    });
  });

  it('falls back to the next available field when the preferred one is gone', () => {
    expect(mutateDetail({ time: '昨天' }, 0)).toEqual({});
    expect(mutateDetail({ degree: '很多' }, 1)).toEqual({ degree: '全镇都知道' });
    expect(mutateDetail({ degree: '全镇都知道' }, 0)).toEqual({});
    expect(mutateDetail({ degree: '全镇都知道' }, 1)).toEqual({});
    expect(mutateDetail({ number: 1, time: '今天' }, 2)).toEqual({ number: 1 });
    expect(mutateDetail({ number: 1 }, 2)).toEqual({});
    expect(mutateDetail({}, 5)).toEqual({});
  });
});

describe('propagateRumor', () => {
  it('spends one hop, decays confidence, records the path and mutation', () => {
    const first = propagateRumor(rumor(), { from: 'zhoutang', to: 'laomai', day: 2 });
    expect(first).not.toBeNull();
    expect(first?.ttl).toBe(2);
    expect(first?.confidence).toBeCloseTo(0.72, 10);
    expect(first?.path).toEqual([{ from: 'zhoutang', to: 'laomai', day: 2 }]);
    expect(first?.detail).toEqual({ degree: '一点', time: '昨天' });
    expect(first?.believers).toEqual(['zhoutang', 'laomai']);
  });

  it('does not add a listener who does not believe the decayed claim', () => {
    const weak = rumor({ confidence: 0.3 });
    const next = propagateRumor(weak, { from: 'zhoutang', to: 'alan', day: 2 });
    expect(next?.confidence).toBe(0.24);
    expect(next?.believers).toEqual(['zhoutang']);
  });

  it('does not duplicate an existing believer', () => {
    const next = propagateRumor(rumor({ believers: ['zhoutang', 'alan'] }), {
      from: 'zhoutang',
      to: 'alan',
      day: 2,
    });
    expect(next?.believers).toEqual(['zhoutang', 'alan']);
  });

  it('refuses to propagate once ttl is spent', () => {
    expect(propagateRumor(rumor({ ttl: 0 }), { from: 'a', to: 'b', day: 2 })).toBeNull();
  });

  it('bottoms out at the confidence floor', () => {
    const low = rumor({ ttl: 3, confidence: 0.21 });
    const next = propagateRumor(low, { from: 'zhoutang', to: 'alan', day: 2 });
    expect(next?.confidence).toBe(0.2);
  });
});

describe('RumorBook', () => {
  it('adds a rumor once and finds it by id', () => {
    const book = createRumorBook();
    const r = rumor();
    expect(addRumor(book, r)).toBe(r);
    expect(addRumor(book, rumor({ claim: '另一个版本' }))).toBe(r);
    expect(rumorCount(book)).toBe(1);
    expect(findRumor(book, 'r1')).toBe(r);
    expect(findRumor(book, 'r2')).toBeUndefined();
  });

  it('lets each resident spread at most one rumor per day', () => {
    const book = createRumorBook([rumor()]);
    expect(canSpread(book, 'zhoutang', 2)).toBe(true);
    const first = spreadRumor(book, { rumorId: 'r1', from: 'zhoutang', to: 'laomai', day: 2 });
    expect(first?.ttl).toBe(2);
    expect(canSpread(book, 'zhoutang', 2)).toBe(false);
    expect(
      spreadRumor(book, { rumorId: 'r1', from: 'zhoutang', to: 'alan', day: 2 }),
    ).toBeNull();
    expect(findRumor(book, 'r1')?.path).toHaveLength(1);
    expect(canSpread(book, 'zhoutang', 3)).toBe(true);
    expect(
      spreadRumor(book, { rumorId: 'r1', from: 'zhoutang', to: 'alan', day: 3 }),
    ).not.toBeNull();
    expect(findRumor(book, 'r1')?.ttl).toBe(1);
  });

  it('returns null for a missing rumor or a spent one', () => {
    const book = createRumorBook([rumor({ ttl: 0 })]);
    expect(spreadRumor(book, { rumorId: 'nope', from: 'zhoutang', to: 'alan', day: 2 })).toBeNull();
    expect(spreadRumor(book, { rumorId: 'r1', from: 'zhoutang', to: 'alan', day: 2 })).toBeNull();
    expect(book.spreadLog.zhoutang).toBeUndefined();
  });

  it('carries three hops end to end and decays to 0.9 * 0.8^3', () => {
    const book = createRumorBook([rumor()]);
    spreadRumor(book, { rumorId: 'r1', from: 'zhoutang', to: 'laomai', day: 1 });
    spreadRumor(book, { rumorId: 'r1', from: 'laomai', to: 'alan', day: 2 });
    spreadRumor(book, { rumorId: 'r1', from: 'alan', to: 'zhoutang', day: 3 });
    const final = findRumor(book, 'r1');
    expect(final?.ttl).toBe(0);
    expect(final?.confidence).toBeCloseTo(0.9 * 0.8 * 0.8 * 0.8, 10);
    expect(final?.path).toHaveLength(3);
    expect(final?.believers).toEqual(['zhoutang', 'laomai', 'alan']);
  });
});

describe('townlog seeds', () => {
  it('requires ttl 0, at least 2 believers and importance >= 7', () => {
    const spent = rumor({ ttl: 0, believers: ['zhoutang', 'laomai'] });
    expect(SEED_BELIEVERS_MIN).toBe(2);
    expect(canSeed(spent)).toBe(true);
    expect(canSeed({ ...spent, ttl: 1 })).toBe(false);
    expect(canSeed({ ...spent, believers: ['zhoutang'] })).toBe(false);
    expect(canSeed({ ...spent, importance: 6 })).toBe(false);
  });

  it('settles qualifying rumors into seeds and leaves the rest active', () => {
    const book = createRumorBook([
      rumor({ id: 'seed-me', ttl: 0, believers: ['zhoutang', 'laomai'] }),
      rumor({ id: 'still-going', ttl: 2 }),
    ]);
    const added = settleSeeds(book, 5);
    expect(added).toHaveLength(1);
    expect(added[0]).toEqual({
      id: 'seed-me',
      day: 5,
      subject: 'player',
      claim: '昨天出货了 3 个防风草',
      detail: { number: 3, degree: '一点', time: '昨天' },
      confidence: 0.9,
      refs: ['e_1_1'],
    });
    expect(book.seeds).toHaveLength(1);
    expect(book.rumors.map((r) => r.id)).toEqual(['still-going']);
  });

  it('settles nothing when no rumor qualifies', () => {
    const book = createRumorBook([rumor()]);
    expect(settleSeeds(book, 5)).toEqual([]);
    expect(book.rumors).toHaveLength(1);
  });
});

describe('verification (M02)', () => {
  it('promotes confidence to 1.0 and adds 2 hops on success', () => {
    const verified = verifyRumor({ ...rumor({ ttl: 1 }), stale: true });
    expect(verified.confidence).toBe(1);
    expect(verified.ttl).toBe(3);
    expect(verified.stale).toBe(false);
  });

  it('drops confidence by 0.2 and marks the rumor stale on failure', () => {
    const failed = disproveRumor(rumor({ confidence: 0.9 }));
    expect(failed.confidence).toBeCloseTo(0.7, 10);
    expect(failed.stale).toBe(true);
    expect(disproveRumor(rumor({ confidence: 0.1 })).confidence).toBe(0);
  });
});

import { describe, expect, it } from 'vitest';
import {
  EVALUATION_LIMIT,
  VERDICTS,
  computeReputation,
  emptyReputation,
  evaluationLines,
  reputationScore,
  sleepVerdict,
  townEvaluation,
  truthScore,
  verdictFor,
} from '../../src/sim/reputation';
import type { Rumor, WorldEventState } from '../../src/sim/state';

function rumor(overrides: Partial<Rumor> = {}): Rumor {
  return {
    id: 'r1',
    subject: 'player',
    claim: '他把桥卖了',
    detail: {},
    valence: -1,
    confidence: 0.6,
    source: 'alan',
    ttl: 3,
    path: [],
    refs: [],
    ...overrides,
  };
}

function event(overrides: Partial<WorldEventState> = {}): WorldEventState {
  return {
    id: 'e_1_1',
    day: 1,
    season: 0,
    week: 1,
    kind: 'gift_correct',
    actor: 'alan',
    subjects: ['player'],
    text: '农场主送了礼物',
    importance: 6,
    valence: 1,
    witnesses: [],
    taint: false,
    pin: false,
    ...overrides,
  };
}

describe('M12 town reputation', () => {
  it('sums player rumors into a reputation score', () => {
    expect(emptyReputation().verdict).toBe(VERDICTS.neutral);
    expect(reputationScore([])).toBe(0);
    expect(reputationScore([rumor({ confidence: 1 }), rumor({ id: 'r2', confidence: 1 })])).toBe(-1);
    expect(reputationScore([rumor({ subject: 'alan' })])).toBe(0);
    expect(reputationScore([rumor({ valence: 1, confidence: 0.5 })])).toBe(0.25);
  });

  it('compares rumor sum with real behaviour into a gap verdict', () => {
    expect(truthScore([])).toBe(0);
    expect(truthScore([event()])).toBe(1);
    expect(truthScore([event({ subjects: ['alan'], actor: 'alan' })])).toBe(0);
    expect(truthScore([event({ valence: -1 })])).toBe(-1);

    expect(verdictFor(-0.8)).toBe(VERDICTS.beloved);
    expect(verdictFor(-0.3)).toBe(VERDICTS.liked);
    expect(verdictFor(0)).toBe(VERDICTS.neutral);
    expect(verdictFor(0.4)).toBe(VERDICTS.disliked);
    expect(verdictFor(0.9)).toBe(VERDICTS.hated);

    const rep = computeReputation([rumor()], [event()], 4);
    expect(rep.day).toBe(4);
    expect(rep.score).toBeCloseTo(-0.3, 5);
    expect(rep.truth).toBe(1);
    expect(rep.gap).toBeCloseTo(-1, 5);
    expect(rep.verdict).toBe(VERDICTS.beloved);
    expect(sleepVerdict(rep)).toEqual({ verdict: rep.verdict, gap: rep.gap });
  });

  it('lists only the three most popular claims without truth labels', () => {
    expect(EVALUATION_LIMIT).toBe(3);
    expect(evaluationLines([])).toEqual(['镇上还没人议论你']);
    const rumors = [
      rumor({ id: 'a', claim: '甲', confidence: 0.2 }),
      rumor({ id: 'b', claim: '乙', confidence: 0.9 }),
      rumor({ id: 'c', claim: '丙', confidence: 0.5 }),
      rumor({ id: 'd', claim: '丁', confidence: 0.7 }),
      rumor({ id: 'e', subject: 'alan', claim: '戊', confidence: 1 }),
    ];
    const top = townEvaluation(rumors);
    expect(top.map((entry) => entry.claim)).toEqual(['乙', '丁', '丙']);
    expect(evaluationLines(rumors)).toEqual(['「乙」', '「丁」', '「丙」']);
  });
});

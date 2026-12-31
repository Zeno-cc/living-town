import { describe, expect, it } from 'vitest';
import {
  DEFENSE_ACTIONS,
  DEFENSE_LABELS,
  DENY_FACTOR,
  classifyDefenseText,
  defenseChance,
  findDefensibleRumor,
  isBadRumor,
  isDefenseAction,
  resolveDefense,
  rollDefense,
  rumorHeldBy,
} from '../../src/sim/defense';
import { createRumor } from '../../src/sim/rumor';
import type { Rumor } from '../../src/sim/state';

function badRumor(confidence = 0.8, source = 'alan'): Rumor {
  return createRumor({
    id: 'bad_1',
    subject: 'player',
    claim: '农场主偷了大家的地',
    valence: -1,
    origin: 'inferred',
    source,
    confidence,
  });
}

const OTHERS = ['suhe', 'laomai', 'zhoutang'];
const otherName = (id: string) => ({ suhe: '苏禾', laomai: '老麦', zhoutang: '周棠' })[id] ?? id;

function seedFor(rumor: Rumor, npcId: string, action: 'deny' | 'shift_blame', wantSuccess: boolean): number {
  for (let seed = 1; seed < 5000; seed += 1) {
    const roll = rollDefense(seed, 3, rumor.id, npcId, action, rumor.confidence);
    if (roll.success === wantSuccess) return seed;
  }
  throw new Error('no seed');
}

describe('辩解规则', () => {
  it('only treats player-facing bad rumors above 0.5 as defensible', () => {
    expect(isBadRumor(badRumor(0.8))).toBe(true);
    expect(isBadRumor(badRumor(0.5))).toBe(false);
    expect(isBadRumor({ ...badRumor(0.8), subject: 'alan' })).toBe(false);
    expect(isBadRumor({ ...badRumor(0.8), valence: 1 })).toBe(false);
  });

  it('knows which residents hold a rumor', () => {
    const rumor = { ...badRumor(0.8, 'alan'), path: [{ from: 'alan', to: 'suhe', day: 2 }] };
    expect(rumorHeldBy(rumor, 'alan')).toBe(true);
    expect(rumorHeldBy(rumor, 'suhe')).toBe(true);
    expect(rumorHeldBy(rumor, 'laomai')).toBe(false);
    expect(findDefensibleRumor([rumor], 'alan')?.id).toBe('bad_1');
    expect(findDefensibleRumor([rumor], 'laomai')).toBeUndefined();
  });

  it('computes deterministic success chances', () => {
    expect(defenseChance('deny', 0.8)).toBeCloseTo(1 - 0.8 * DENY_FACTOR, 5);
    expect(defenseChance('admit', 0.8)).toBe(1);
    expect(defenseChance('silence', 0.8)).toBe(1);
    expect(defenseChance('shift_blame', 0.8)).toBeCloseTo(0.6, 5);
    const a = rollDefense(7, 3, 'bad_1', 'alan', 'deny', 0.8);
    const b = rollDefense(7, 3, 'bad_1', 'alan', 'deny', 0.8);
    expect(a).toEqual(b);
    expect(isDefenseAction('deny')).toBe(true);
    expect(isDefenseAction('nope')).toBe(false);
    expect(DEFENSE_ACTIONS).toHaveLength(4);
    expect(DEFENSE_LABELS.shift_blame).toBe('推给别人');
  });

  it('resolves deny success into confidence 0 and an observed denial', () => {
    const rumor = badRumor(0.8);
    const seed = seedFor(rumor, 'alan', 'deny', true);
    const result = resolveDefense({
      seed,
      day: 3,
      npcId: 'alan',
      action: 'deny',
      rumor,
      otherNpcIds: OTHERS,
      otherNpcName: otherName,
    });
    expect(result.success).toBe(true);
    expect(result.confidence).toBe(0);
    expect(result.heartsDelta).toBe(0);
    expect(result.newRumor?.claim).toBe('他否认了');
    expect(result.newRumor?.origin).toBe('observed');
  });

  it('resolves deny failure with a heart penalty', () => {
    const rumor = badRumor(0.8);
    const seed = seedFor(rumor, 'alan', 'deny', false);
    const result = resolveDefense({
      seed,
      day: 3,
      npcId: 'alan',
      action: 'deny',
      rumor,
      otherNpcIds: OTHERS,
      otherNpcName: otherName,
    });
    expect(result.success).toBe(false);
    expect(result.confidence).toBe(0.8);
    expect(result.heartsDelta).toBe(-1);
    expect(result.newRumor).toBeNull();
  });

  it('turns admit into a fact with +1 heart', () => {
    const rumor = badRumor(0.8);
    const result = resolveDefense({
      seed: 1,
      day: 3,
      npcId: 'alan',
      action: 'admit',
      rumor,
      otherNpcIds: OTHERS,
      otherNpcName: otherName,
    });
    expect(result.fact).toBe(true);
    expect(result.confidence).toBe(1);
    expect(result.heartsDelta).toBe(1);
    expect(result.success).toBe(true);
  });

  it('shifts blame onto another resident on success and penalizes failure', () => {
    const rumor = badRumor(0.8);
    const ok = resolveDefense({
      seed: seedFor(rumor, 'alan', 'shift_blame', true),
      day: 3,
      npcId: 'alan',
      action: 'shift_blame',
      rumor,
      otherNpcIds: OTHERS,
      otherNpcName: otherName,
    });
    expect(ok.success).toBe(true);
    expect(ok.newRumor?.subject).not.toBe('alan');
    expect(ok.newRumor?.subject).not.toBe('player');
    expect(ok.newRumor?.claim).toContain('干的');
    expect(ok.confidence).toBeLessThan(rumor.confidence);

    const fail = resolveDefense({
      seed: seedFor(rumor, 'alan', 'shift_blame', false),
      day: 3,
      npcId: 'alan',
      action: 'shift_blame',
      rumor,
      otherNpcIds: OTHERS,
      otherNpcName: otherName,
    });
    expect(fail.success).toBe(false);
    expect(fail.heartsDelta).toBe(-1);
    expect(fail.newRumor).toBeNull();
  });

  it('shifts blame without a new rumor when nobody else exists', () => {
    const rumor = badRumor(0.8);
    const result = resolveDefense({
      seed: seedFor(rumor, 'alan', 'shift_blame', true),
      day: 3,
      npcId: 'alan',
      action: 'shift_blame',
      rumor,
      otherNpcIds: ['alan'],
      otherNpcName: otherName,
    });
    expect(result.newRumor).toBeNull();
  });

  it('reduces confidence slightly on silence', () => {
    const rumor = badRumor(0.8);
    const result = resolveDefense({
      seed: 1,
      day: 3,
      npcId: 'alan',
      action: 'silence',
      rumor,
      otherNpcIds: OTHERS,
      otherNpcName: otherName,
    });
    expect(result.confidence).toBeLessThan(0.8);
    expect(result.success).toBe(true);
    expect(result.newRumor).toBeNull();
  });

  it('classifies fallback defense text into the four enums', () => {
    expect(classifyDefenseText('')).toBe('silence');
    expect(classifyDefenseText('我不想说')).toBe('silence');
    expect(classifyDefenseText('是我做的')).toBe('admit');
    expect(classifyDefenseText('都是他干的')).toBe('shift_blame');
    expect(classifyDefenseText('不是我')).toBe('deny');
  });
});

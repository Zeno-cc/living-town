import { describe, expect, it } from 'vitest';
import { createNewSave } from '../../src/sim/save';
import {
  FEAST_SEATS,
  VIGIL_PICK,
  VIGIL_WORDS,
  answerVigil,
  checkFeast,
  chronicleAnchor,
  chronicleFor,
  feastPlan,
  lanternAttempts,
  pressLantern,
  solveFeast,
  startLantern,
  vigilEntries,
  type FeastGuest,
} from '../../src/sim/rituals';
import type { Rumor } from '../../src/sim/state';

const GUESTS: FeastGuest[] = Array.from({ length: 12 }, (_, i) => ({
  id: `n${i}`,
  dislikes: [i % 2 === 0 ? 'parsnip' : 'potato'],
}));

function rumor(overrides: Partial<Rumor> = {}): Rumor {
  return {
    id: 'r1',
    subject: 'n0',
    claim: 'n0 和 n1 吵过架',
    detail: {},
    valence: -1,
    confidence: 0.8,
    source: 'observed',
    ttl: 3,
    path: [{ from: 'n1', to: 'n0', day: 1 }],
    refs: [],
    ...overrides,
  };
}

describe('summer lantern', () => {
  it('gives more attempts at higher hearts', () => {
    expect(lanternAttempts(0)).toBe(2);
    expect(lanternAttempts(4)).toBe(3);
    expect(lanternAttempts(8)).toBe(4);
  });

  it('accepts the right sequence in order', () => {
    const session = startLantern('alan', [0, 2, 5], 4);
    expect(session.notes).toEqual([0, 2, 5]);
    expect(pressLantern(session, 0)).toBe('ok');
    expect(pressLantern(session, 2)).toBe('ok');
    expect(pressLantern(session, 5)).toBe('done');
    expect(session.success).toBe(true);
    expect(pressLantern(session, 5)).toBe('done');
  });

  it('resets the input on a wrong note and fails when attempts run out', () => {
    const session = startLantern('alan', [0, 2, 5], 0);
    expect(pressLantern(session, 0)).toBe('ok');
    expect(pressLantern(session, 5)).toBe('wrong');
    expect(session.input).toEqual([]);
    expect(pressLantern(session, 9)).toBe('failed');
    expect(session.success).toBe(false);
    expect(pressLantern(session, 0)).toBe('failed');
  });
});

describe('autumn feast', () => {
  it('builds a plan of 12 dishes and constraints from rumors', () => {
    const plan = feastPlan(42, 63, GUESTS, [rumor()]);
    expect(plan.dishes).toHaveLength(FEAST_SEATS);
    expect(plan.constraints).toHaveLength(12);
    expect(plan.notAdjacent).toEqual([['n0', 'n1']]);
    const neutral = feastPlan(42, 63, GUESTS, [rumor({ valence: 1 })]);
    expect(neutral.notAdjacent).toEqual([]);
    const player = feastPlan(42, 63, GUESTS, [rumor({ subject: 'player' })]);
    expect(player.notAdjacent).toEqual([]);
    const selfLoop = feastPlan(42, 63, GUESTS, [rumor({ path: [] })]);
    expect(selfLoop.notAdjacent).toEqual([]);
    const stranger = feastPlan(42, 63, GUESTS, [rumor({ subject: 'ghost' })]);
    expect(stranger.notAdjacent).toEqual([]);
  });

  it('marks missing, duplicate, out-of-range and taboo seats as cold', () => {
    const plan = feastPlan(42, 63, GUESTS, []);
    const empty = checkFeast(plan, {});
    expect(empty.ok).toBe(false);
    expect(empty.cold).toHaveLength(12);
    const seating: Record<string, number> = {};
    plan.constraints.forEach((c, index) => {
      seating[c.npcId] = index;
    });
    for (const c of plan.constraints) {
      if (plan.dishes[seating[c.npcId]] === c.forbiddenDish) seating[c.npcId] = 11 - seating[c.npcId];
    }
    const dup = { ...seating, n0: 99 };
    expect(checkFeast(plan, dup).ok).toBe(false);
    const bad = checkFeast(plan, { ...seating, n0: seating.n1 });
    expect(bad.ok).toBe(false);
  });

  it('detects neighbours who should not sit together', () => {
    const plan = feastPlan(42, 63, GUESTS, [rumor()]);
    const seating = solveFeast(plan);
    expect(checkFeast(plan, seating).ok).toBe(true);
    const flat = plan.constraints.map((c) => c.npcId);
    const interrupted: Record<string, number> = {};
    flat.forEach((id, i) => {
      interrupted[id] = i;
    });
    const result = checkFeast({ ...plan, notAdjacent: [['n0', 'n1']] }, { ...interrupted, n0: 0, n1: 1 });
    expect(result.ok).toBe(false);
    expect(result.reasons.join(' ')).toContain('排在了一起');
    const wrap = checkFeast({ ...plan, notAdjacent: [['n0', 'n1']] }, { ...interrupted, n0: 0, n1: 11 });
    expect(wrap.ok).toBe(false);
  });

  it('solves an unsolvable plan with an empty seating', () => {
    const plan = {
      dishes: [],
      constraints: [{ npcId: 'a', forbiddenDish: undefined }],
      notAdjacent: [],
    };
    expect(solveFeast(plan as never)).toEqual({});
  });
});

describe('winter vigil', () => {
  it('builds a chronicle per resident from hearts and rumors', () => {
    const state = createNewSave(42, 91);
    state.day = 91;
    state.npcs.alan = { id: 'alan', x: 0, y: 0, facing: 'down', hearts: 8 };
    state.npcs.suhe = { id: 'suhe', x: 0, y: 0, facing: 'down', hearts: 3 };
    state.rumors = [rumor({ id: 'r9', subject: 'player', claim: '他卖了桥', confidence: 0.9 }), rumor({ id: 'r8', subject: 'alan', claim: '低可信', confidence: 0.3 })];
    const alan = chronicleFor(state, 'alan');
    expect(alan.anchor).toBe(chronicleAnchor(42, 'alan', 91));
    expect(alan.text).toContain('朋友');
    expect(alan.refs).toEqual(['r9']);
    const suhe = chronicleFor(state, 'suhe');
    expect(suhe.text).toContain('认得');
    const xiaoman = chronicleFor(state, 'xiaoman');
    expect(xiaoman.text).toContain('新人');
    expect(vigilEntries(state, ['alan', 'suhe'])).toHaveLength(2);
  });

  it('accepts exactly three distinct words from the word list', () => {
    const state = createNewSave(42, 91);
    expect(answerVigil(state, ['记得']).ok).toBe(false);
    expect(answerVigil(state, ['记得', '记得', '谢谢']).ok).toBe(false);
    expect(answerVigil(state, ['记得', '谢谢', '瞎词']).ok).toBe(false);
    const ok = answerVigil(state, [VIGIL_WORDS[0], VIGIL_WORDS[1], VIGIL_WORDS[2]]);
    expect(ok.ok).toBe(true);
    expect(ok.matched).toHaveLength(VIGIL_PICK);
    expect(state.flags['vigil:words']).toBe(VIGIL_PICK);
  });
});

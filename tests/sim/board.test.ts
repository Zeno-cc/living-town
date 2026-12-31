import { describe, expect, it } from 'vitest';
import {
  BOARD_UNLOCK_DAY,
  VERIFY_RANGE,
  askQuestion,
  boardQuestionLabel,
  boardRows,
  boardUnlocked,
  canDeliver,
  cardStatusLabel,
  cardVersion,
  cardsConflict,
  createBoard,
  deliverCard,
  detailPhrase,
  failVerify,
  findCard,
  linkCards,
  pinCard,
  rumorSentence,
  syncBoard,
  verifyCard,
  withinVerifyRange,
} from '../../src/sim/board';
import type { Rumor } from '../../src/sim/state';

function rumor(overrides: Partial<Rumor> = {}): Rumor {
  return {
    id: 'r1',
    subject: 'alan',
    claim: 'alan 把桥卖了',
    detail: { number: 3, degree: '不少', time: '昨天' },
    valence: -1,
    confidence: 0.7,
    source: 'suhe',
    ttl: 3,
    path: [],
    refs: ['e_1_1'],
    ...overrides,
  };
}

describe('M02 testimony board cards', () => {
  it('unlocks on day 3 and describes details as a phrase', () => {
    expect(BOARD_UNLOCK_DAY).toBe(3);
    expect(boardUnlocked(2)).toBe(false);
    expect(boardUnlocked(3)).toBe(true);
    expect(detailPhrase({})).toBe('');
    expect(detailPhrase({ number: 3 })).toBe('（3 次）');
    expect(detailPhrase({ degree: '不少', time: '昨天' })).toBe('（昨天，不少）');
    expect(rumorSentence('桥卖了', { number: 2 })).toBe('桥卖了（2 次）');
  });

  it('adds a card per rumor and records mutated versions as they arrive', () => {
    const board = createBoard();
    const first = syncBoard(board, [rumor()]);
    expect(first).toEqual({ added: 1, changed: 0 });
    expect(board.cards).toHaveLength(1);
    const card = board.cards[0];
    expect(card.versions).toEqual(['alan 把桥卖了（昨天，3 次，不少）']);
    expect(card.pinnedTo).toBeNull();
    expect(card.status).toBe('open');
    expect(cardVersion(card)).toBe(card.versions[0]);

    const second = syncBoard(board, [rumor({ detail: { degree: '很多', time: '昨天' } })]);
    expect(second).toEqual({ added: 0, changed: 1 });
    expect(board.cards[0].versions).toHaveLength(2);
    expect(board.cards[0].versions[1]).toContain('很多');

    const third = syncBoard(board, [rumor({ detail: { degree: '很多', time: '昨天' } })]);
    expect(third.changed).toBe(0);
  });

  it('pins cards and links conflicting claims into a question', () => {
    const board = createBoard();
    syncBoard(board, [
      rumor({ id: 'r1', claim: 'alan 把桥卖了', valence: -1 }),
      rumor({ id: 'r2', claim: 'alan 亲手修了桥', valence: 1, detail: {} }),
      rumor({ id: 'r3', subject: 'suhe', claim: 'suhe 走了', detail: {} }),
      rumor({ id: 'r4', claim: 'alan 把桥卖了', valence: -1, detail: {} }),
    ]);
    expect(pinCard(board, 'c_r1', 'alan')?.pinnedTo).toBe('alan');
    expect(pinCard(board, 'nope', 'alan')).toBeNull();
    expect(cardsConflict(board.cards[0], board.cards[0])).toBe(false);
    expect(cardsConflict(board.cards[0], board.cards[2])).toBe(false);
    expect(cardsConflict(board.cards[0], board.cards[3])).toBe(false);
    expect(cardsConflict(board.cards[0], board.cards[1])).toBe(true);

    const question = linkCards(board, 'c_r1', 'c_r2');
    expect(question?.subject).toBe('alan');
    expect(board.cards[0].links).toEqual(['c_r2']);
    expect(board.cards[1].links).toEqual(['c_r1']);
    expect(linkCards(board, 'c_r1', 'c_r2')).toBe(question);
    expect(linkCards(board, 'c_r1', 'c_r3')).toBeNull();
    expect(linkCards(board, 'c_r1', 'missing')).toBeNull();
    expect(boardQuestionLabel(question!)).toContain('？');
    expect(askQuestion(board, question!.id)?.asked).toBe(true);
    expect(askQuestion(board, 'nope')).toBeNull();
    expect(boardQuestionLabel(question!)).toContain('已问');
  });

  it('verifies inside the schedule node range and closes to facts', () => {
    expect(VERIFY_RANGE).toBe(8);
    const node = { x: 10, y: 10, from: 600, to: 720 };
    expect(withinVerifyRange(node, { x: 18, y: 10 }, 600)).toBe(true);
    expect(withinVerifyRange(node, { x: 19, y: 10 }, 600)).toBe(false);
    expect(withinVerifyRange(node, { x: 10, y: 10 }, 599)).toBe(false);
    expect(withinVerifyRange(node, { x: 10, y: 10 }, 721)).toBe(false);

    const board = createBoard();
    syncBoard(board, [rumor()]);
    expect(verifyCard(board, 'missing', 5)).toEqual({ ok: false, status: 'missing', card: null });
    const outcome = verifyCard(board, 'c_r1', 5);
    expect(outcome.ok).toBe(true);
    expect(outcome.card?.confidence).toBe(1);
    expect(outcome.card?.ttl).toBe(5);
    expect(outcome.card?.status).toBe('verified');
    expect(outcome.card?.verifiedDay).toBe(5);
    expect(verifyCard(board, 'c_r1', 6).status).toBe('verified');

    expect(canDeliver(outcome.card!)).toBe(false);
    pinCard(board, 'c_r1', 'alan');
    expect(canDeliver(board.cards[0])).toBe(true);
    expect(cardStatusLabel(board.cards[0])).toBe('已验证');
    expect(deliverCard(board, 'c_r1')?.delivered).toBe(true);
    expect(deliverCard(board, 'c_r1')).toBeNull();
    expect(cardStatusLabel(board.cards[0])).toBe('已交付');
  });

  it('marks a failed verification as stale and drops confidence', () => {
    const board = createBoard();
    syncBoard(board, [rumor()]);
    const result = failVerify(board, 'c_r1');
    expect(result.ok).toBe(false);
    expect(board.cards[0].confidence).toBeCloseTo(0.5, 5);
    expect(board.cards[0].status).toBe('stale');
    expect(cardStatusLabel(board.cards[0])).toBe('存疑');
    expect(failVerify(board, 'missing').status).toBe('missing');
    expect(findCard(board, 'c_r1')).toBe(board.cards[0]);
    expect(boardRows(board)[0].label).toContain('未钉');
  });
});

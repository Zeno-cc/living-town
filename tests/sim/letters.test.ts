import { describe, expect, it } from 'vitest';
import { createNewSave } from '../../src/sim/save';
import {
  LETTER_COUNT,
  LETTER_OPEN_CONFIDENCE,
  createLetterBook,
  dayOfSeason,
  deliverLetter,
  ensureLetterBook,
  findLetter,
  isLetterDay,
  letterRumorClaim,
  lettersForSeason,
  openLetter,
  pendingLetters,
  settleLetterInferences,
} from '../../src/sim/letters';

const IDS = ['alan', 'suhe', 'zhoutang', 'laomai', 'achao', 'linyan'];

describe('M05 misdelivered letters', () => {
  it('posts three fixed letters on day 5 of every season', () => {
    expect(dayOfSeason(1)).toBe(1);
    expect(dayOfSeason(33)).toBe(5);
    expect(isLetterDay(5)).toBe(true);
    expect(isLetterDay(33)).toBe(true);
    expect(isLetterDay(4)).toBe(false);
    expect(LETTER_OPEN_CONFIDENCE).toBe(0.7);

    const first = lettersForSeason(42, 0, IDS);
    const again = lettersForSeason(42, 0, IDS);
    expect(first).toEqual(again);
    expect(first).toHaveLength(LETTER_COUNT);
    for (const letter of first) {
      expect(letter.from).not.toBe(letter.to);
      expect(letter.state).toBe('pending');
      expect(letter.secret.length).toBeGreaterThan(0);
    }
    expect(lettersForSeason(42, 1, IDS)[0].id).not.toBe(first[0].id);
  });

  it('only fills the book on day 5 and keeps it fixed within the season', () => {
    const state = createNewSave(42, 0);
    state.day = 4;
    expect(ensureLetterBook(state, IDS).letters).toHaveLength(0);
    state.day = 5;
    const book = ensureLetterBook(state, IDS);
    expect(book.letters).toHaveLength(3);
    state.day = 6;
    const same = ensureLetterBook(state, IDS);
    expect(same).toBe(state.letters);
    expect(same.letters).toHaveLength(3);
    expect(pendingLetters(book)).toHaveLength(3);
  });

  it('delivers or opens a pending letter exactly once', () => {
    const book = createLetterBook(0, 5);
    book.letters = lettersForSeason(7, 0, IDS);
    const id = book.letters[0].id;
    expect(deliverLetter(book, 'missing')).toBeNull();
    expect(openLetter(book, id, 5)?.state).toBe('opened');
    expect(openLetter(book, id, 5)).toBeNull();
    expect(deliverLetter(book, id)).toBeNull();
    const second = book.letters[1].id;
    expect(deliverLetter(book, second)?.state).toBe('delivered');
    expect(pendingLetters(book)).toHaveLength(1);
    expect(findLetter(book, second)?.id).toBe(second);
    expect(letterRumorClaim(book.letters[0], '阿岚')).toContain('阿岚');
  });

  it('lets the receiver infer an opened letter within three days', () => {
    const book = createLetterBook(0, 5);
    book.letters = lettersForSeason(7, 0, IDS);
    const letter = book.letters[0];
    letter.state = 'opened';
    letter.openedDay = 5;

    const state = createNewSave(7, 0);
    state.day = 5;
    state.letters = book;
    expect(settleLetterInferences(state, 5)).toEqual([]);
    expect(settleLetterInferences(state, 9)).toEqual([]);

    let hitSeed = -1;
    for (let seed = 0; seed < 200; seed += 1) {
      state.seed = seed;
      const probe = { ...letter, inferred: false };
      state.letters.letters[0] = probe;
      const hits = settleLetterInferences(state, 6);
      if (hits.length > 0) {
        hitSeed = seed;
        break;
      }
    }
    expect(hitSeed).toBeGreaterThanOrEqual(0);
    expect(state.letters.letters[0].inferred).toBe(true);
    expect(settleLetterInferences(state, 6)).toEqual([]);
  });
});

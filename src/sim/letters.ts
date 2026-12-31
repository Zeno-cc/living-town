// M05 错投的信（设计文档 §4.1 M05、§5.4）：
// 每季第 5 天，邮差阿迅把 3 封信放错门牌。送到：+1 心、+1 pinned fact、听到收信人一句台词；
// 拆开：看到一句真实信息，生成 confidence 0.7 的流言（source: player），
// 3 天内收信人 30% 概率推断，好感 −3。内容模板化，同档固定。

import { seasonOfDay } from './constants';
import { createRng, deriveSeed } from './rng';
import type { GameState, LetterBook, LetterItem } from './state';

export const LETTER_DAY_OF_SEASON = 5;
export const LETTER_COUNT = 3;
export const LETTER_OPEN_CONFIDENCE = 0.7;
export const LETTER_INFER_DAYS = 3;
export const LETTER_INFER_CHANCE = 0.3;
export const LETTER_DELIVER_HEARTS = 1;
export const LETTER_INFER_HEART_PENALTY = 3;

export const LETTER_SECRETS = [
  '我一直没告诉任何人，镇东头那间空铺子其实是我盘下来的',
  '去年那场雨里，丢的那袋种子是我拿走的',
  '我给镇长写过一封没寄出去的信，信里说我不想干了',
  '我搬来春分镇之前，欠着外面的人一笔钱',
  '每个月的十五，我都会去河边等一个不会来的人',
  '我把祖屋的钥匙交给了别人保管，没跟家里人说',
  '我偷偷在学画画，家里人都不知道',
  '那年集市上最贵的那盆花，是我半夜换掉的',
] as const;

export const LETTER_RECEIVER_LINES = [
  '谢谢。你别告诉别人我收过。',
  '这封信我等了很久。就当我没收到过。',
  '放在抽屉里吧，别让人看见。',
] as const;

export function dayOfSeason(day: number): number {
  return ((day - 1) % 28) + 1;
}

export function isLetterDay(day: number): boolean {
  return dayOfSeason(day) === LETTER_DAY_OF_SEASON;
}

export function createLetterBook(season = 0, day = 0): LetterBook {
  return { season, day, letters: [] };
}

/** 同种子同季节生成固定的 3 封信（寄信人 / 收信人 / 没说出口的事）。 */
export function lettersForSeason(seed: number, season: number, npcIds: readonly string[]): LetterItem[] {
  const rng = createRng(deriveSeed(seed, `letters:${season}`), 'letters');
  const secrets = rng.shuffle(LETTER_SECRETS);
  const out: LetterItem[] = [];
  for (let i = 0; i < LETTER_COUNT; i += 1) {
    const from = npcIds[rng.int(0, npcIds.length - 1)] ?? npcIds[0] ?? 'alan';
    let to = npcIds[rng.int(0, npcIds.length - 1)] ?? npcIds[0] ?? 'alan';
    if (to === from) to = npcIds[(npcIds.indexOf(from) + 1) % npcIds.length] ?? from;
    out.push({
      id: `letter_${season}_${i}`,
      from,
      to,
      secret: secrets[i % secrets.length],
      state: 'pending',
    });
  }
  return out;
}

/** 每季第 5 天发信；同季只发一次，内容固定。 */
export function ensureLetterBook(state: GameState, npcIds: readonly string[]): LetterBook {
  const season = seasonOfDay(state.day);
  if (state.letters.season === season && state.letters.letters.length > 0) {
    return state.letters;
  }
  if (!isLetterDay(state.day)) return state.letters;
  state.letters = {
    season,
    day: state.day,
    letters: lettersForSeason(state.seed, season, npcIds),
  };
  return state.letters;
}

export function pendingLetters(book: LetterBook): LetterItem[] {
  return book.letters.filter((letter) => letter.state === 'pending');
}

export function findLetter(book: LetterBook, id: string): LetterItem | undefined {
  return book.letters.find((letter) => letter.id === id);
}

export function deliverLetter(book: LetterBook, id: string): LetterItem | null {
  const letter = findLetter(book, id);
  if (!letter || letter.state !== 'pending') return null;
  letter.state = 'delivered';
  return letter;
}

export function openLetter(book: LetterBook, id: string, day: number): LetterItem | null {
  const letter = findLetter(book, id);
  if (!letter || letter.state !== 'pending') return null;
  letter.state = 'opened';
  letter.openedDay = day;
  return letter;
}

/** 拆开后的流言输入：confidence 0.7，source 是 player。 */
export function letterRumorClaim(letter: LetterItem, fromName: string): string {
  return `${fromName}说：${letter.secret}`;
}

/** 3 天内收信人 30% 概率推断出信被拆过（按种子与日期确定）。 */
export function letterInferred(seed: number, letter: LetterItem, day: number): boolean {
  if (letter.state !== 'opened' || letter.inferred) return false;
  if (letter.openedDay === undefined) return false;
  if (day <= letter.openedDay || day > letter.openedDay + LETTER_INFER_DAYS) return false;
  const rng = createRng(deriveSeed(seed, `letter_infer:${letter.id}:${day}`), 'letter_infer');
  return rng.chance(LETTER_INFER_CHANCE);
}

/** 日切结算：检查已拆开的信，命中推断就把 good 关系扣掉并标记。 */
export function settleLetterInferences(
  state: GameState,
  day: number,
): LetterItem[] {
  const hits: LetterItem[] = [];
  for (const letter of state.letters.letters) {
    if (!letterInferred(state.seed, letter, day)) continue;
    letter.inferred = true;
    hits.push(letter);
  }
  return hits;
}

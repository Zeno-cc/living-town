// M08 四季仪式（设计文档 §4 M08、§5.3、§5.6）：
// 夏至河灯（三音动机接续）、秋分丰收宴（按流言配席）、冬至守夜（chronicle 与 3 词回应）。

import { CROP_IDS } from './constants';
import { createRng, deriveSeed } from './rng';
import type { ChronicleEntry } from './npc';
import type { GameState, Rumor } from './state';

export type RitualId = 'summer_lantern' | 'autumn_feast' | 'winter_vigil';

export const RITUAL_DAY_OF_SEASON = 7;

export const RITUAL_NAMES: Record<string, string> = {
  spring_market: '春分集市',
  summer_lantern: '夏至河灯',
  autumn_feast: '秋分丰收宴',
  winter_vigil: '冬至守夜',
};

// ── 夏至河灯：听三音动机按序接续 ──────────────────────────

export interface LanternSession {
  npcId: string;
  notes: number[];
  input: number[];
  attempts: number;
  done: boolean;
  success: boolean;
}

export function lanternAttempts(hearts: number): number {
  if (hearts >= 8) return 4;
  if (hearts >= 4) return 3;
  return 2;
}

export function startLantern(
  npcId: string,
  motif: readonly number[],
  hearts: number,
): LanternSession {
  return {
    npcId,
    notes: motif.slice(0, 3),
    input: [],
    attempts: lanternAttempts(hearts),
    done: false,
    success: false,
  };
}

export type LanternPress = 'ok' | 'wrong' | 'done' | 'failed';

export function pressLantern(session: LanternSession, semitone: number): LanternPress {
  if (session.done) return session.success ? 'done' : 'failed';
  const expected = session.notes[session.input.length];
  if (semitone === expected) {
    session.input.push(semitone);
    if (session.input.length >= session.notes.length) {
      session.done = true;
      session.success = true;
      return 'done';
    }
    return 'ok';
  }
  session.attempts -= 1;
  session.input = [];
  if (session.attempts <= 0) {
    session.done = true;
    session.success = false;
    return 'failed';
  }
  return 'wrong';
}

// ── 秋分丰收宴：按当季流言给 12 人配席 ────────────────────

export interface FeastGuest {
  id: string;
  dislikes: readonly string[];
}

export interface FeastConstraint {
  npcId: string;
  forbiddenDish: string;
}

export interface FeastPlan {
  dishes: string[];
  constraints: FeastConstraint[];
  notAdjacent: [string, string][];
}

export const FEAST_SEATS = 12;

export function feastPlan(
  seed: number,
  day: number,
  guests: readonly FeastGuest[],
  rumors: readonly Rumor[],
): FeastPlan {
  const rng = createRng(deriveSeed(seed, `feast:${day}`), 'feast');
  const pool = rng.shuffle(CROP_IDS);
  const dishes: string[] = [];
  for (let i = 0; i < FEAST_SEATS; i += 1) dishes.push(pool[i % pool.length]);
  const constraints: FeastConstraint[] = guests.slice(0, FEAST_SEATS).map((guest, index) => ({
    npcId: guest.id,
    forbiddenDish: guest.dislikes[0] ?? dishes[index % dishes.length],
  }));
  const notAdjacent: [string, string][] = [];
  for (const rumor of rumors) {
    if (rumor.valence !== -1) continue;
    if (rumor.subject === 'player') continue;
    if (rumor.path.length === 0) continue;
    const other = rumor.path[rumor.path.length - 1].from;
    if (other === rumor.subject) continue;
    if (!guests.some((g) => g.id === rumor.subject) || !guests.some((g) => g.id === other)) continue;
    notAdjacent.push([rumor.subject, other]);
  }
  return { dishes, constraints, notAdjacent };
}

export interface FeastCheck {
  ok: boolean;
  cold: string[];
  reasons: string[];
}

export function checkFeast(plan: FeastPlan, seating: Record<string, number>): FeastCheck {
  const cold: string[] = [];
  const reasons: string[] = [];
  const seated = new Set<number>();
  for (const guest of plan.constraints) {
    const seat = seating[guest.npcId];
    if (seat === undefined) {
      cold.push(guest.npcId);
      reasons.push(`${guest.npcId} 没有座位`);
      continue;
    }
    if (seat < 0 || seat >= FEAST_SEATS || seated.has(seat)) {
      cold.push(guest.npcId);
      reasons.push(`${guest.npcId} 的座位重复或越界`);
      continue;
    }
    seated.add(seat);
    if (plan.dishes[seat] === guest.forbiddenDish) {
      cold.push(guest.npcId);
      reasons.push(`${guest.npcId} 忌口 ${guest.forbiddenDish}`);
    }
  }
  for (const [a, b] of plan.notAdjacent) {
    const sa = seating[a];
    const sb = seating[b];
    if (sa === undefined || sb === undefined) continue;
    const diff = Math.abs(sa - sb);
    if (diff === 1 || diff === FEAST_SEATS - 1) {
      if (!cold.includes(a)) cold.push(a);
      if (!cold.includes(b)) cold.push(b);
      reasons.push(`${a} 和 ${b} 被排在了一起`);
    }
  }
  return { ok: cold.length === 0, cold, reasons };
}

/** 确定性求解一份能解锁对话的座位表；无解时返回空表。 */
export function solveFeast(plan: FeastPlan): Record<string, number> {
  const ids = plan.constraints.map((c) => c.npcId);
  const forbidden = new Map(plan.constraints.map((c) => [c.npcId, c.forbiddenDish]));
  const seating: Record<string, number> = {};
  const used = new Set<number>();
  const conflict = (npcId: string, seat: number): boolean => {
    if (used.has(seat)) return true;
    if (plan.dishes[seat] === forbidden.get(npcId)) return true;
    for (const [a, b] of plan.notAdjacent) {
      const partner = a === npcId ? b : b === npcId ? a : null;
      if (partner === null) continue;
      const ps = seating[partner];
      if (ps === undefined) continue;
      const diff = Math.abs(seat - ps);
      if (diff === 1 || diff === FEAST_SEATS - 1) return true;
    }
    return false;
  };
  const place = (index: number): boolean => {
    if (index >= ids.length) return true;
    const npcId = ids[index];
    for (let seat = 0; seat < FEAST_SEATS; seat += 1) {
      if (conflict(npcId, seat)) continue;
      seating[npcId] = seat;
      used.add(seat);
      if (place(index + 1)) return true;
      delete seating[npcId];
      used.delete(seat);
    }
    return false;
  };
  return place(0) ? seating : {};
}

// ── 冬至守夜：每人念 chronicle，玩家选 3 词回应 ─────────────

export const VIGIL_WORDS = [
  '记得',
  '谢谢',
  '对不起',
  '还在',
  '明年',
  '再见',
  '留下来',
  '别走',
] as const;

export const VIGIL_PICK = 3;

const ANCHORS = [
  '第一次赶集',
  '河灯那晚',
  '那场雨',
  '丰收宴的座位',
  '冬天第一场霜',
  '那封错投的信',
  '酒馆靠窗那桌',
  '广场上的灯',
];

export function chronicleAnchor(seed: number, npcId: string, day: number): string {
  const rng = createRng(deriveSeed(seed, `chronicle:${npcId}:${day}`), 'chronicle');
  return rng.pick(ANCHORS);
}

export interface VigilEntry {
  npcId: string;
  entry: ChronicleEntry;
}

/** 为每位居民压一条 chronicle：钉选事件 + 高置信流言 + 锚点。 */
export function chronicleFor(state: GameState, npcId: string): ChronicleEntry {
  const npc = state.npcs[npcId];
  const anchor = chronicleAnchor(state.seed, npcId, state.day);
  const rumor = state.rumors
    .filter((r) => r.subject === npcId || r.subject === 'player')
    .sort((a, b) => b.confidence - a.confidence)[0];
  const hearts = npc?.hearts ?? 0;
  const relation = hearts >= 6 ? '把一个农场主当了朋友' : hearts >= 2 ? '认得那个农场主' : '还记得镇上来的新人';
  const refs: string[] = rumor ? [rumor.id] : [];
  const tail = rumor ? `，也听说了「${rumor.claim}」` : '';
  return {
    day: state.day,
    anchor,
    text: `${anchor}那天，${npcId}${relation}${tail}。`,
    refs,
  };
}

export function vigilEntries(state: GameState, ids: readonly string[]): VigilEntry[] {
  return ids.map((npcId) => ({ npcId, entry: chronicleFor(state, npcId) }));
}

export interface VigilOutcome {
  ok: boolean;
  words: string[];
  matched: string[];
  message: string;
}

/** 玩家选 3 个词回应全体 chronicle。词必须在词表里且互不重复。 */
export function answerVigil(state: GameState, words: readonly string[]): VigilOutcome {
  if (words.length !== VIGIL_PICK) {
    return { ok: false, words: [], matched: [], message: `要选正好 ${VIGIL_PICK} 个词` };
  }
  if (new Set(words).size !== VIGIL_PICK) {
    return { ok: false, words: [], matched: [], message: '三个词不能重复' };
  }
  const matched = words.filter((w) => (VIGIL_WORDS as readonly string[]).includes(w));
  if (matched.length !== VIGIL_PICK) {
    return { ok: false, words: [], matched: [], message: '有词不在词表里' };
  }
  state.flags['vigil:words'] = VIGIL_PICK;
  state.flags[`vigil:day:${state.day}`] = 1;
  return {
    ok: true,
    words: words.slice(),
    matched,
    message: `你把「${words.join('」「')}」说给了全镇听。`,
  };
}

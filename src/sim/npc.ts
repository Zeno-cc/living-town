// NPC 好感、记忆槽位、关系网与待提事件（设计文档 §7.2、§7.3、§7.6、§7.7）。
// 全部纯函数，不读时间、不用 Math.random。

import { GIFT, MAX_HEART, seasonOfDay, weekOfDay } from './constants';
import type { EventKind, Season } from './state';

export type { EventKind };

export const IMPORTANCE: Record<EventKind, number> = {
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
};

export interface WorldEvent {
  id: string;
  day: number;
  season: Season;
  week: number;
  kind: EventKind;
  actor: string;
  subjects: string[];
  text: string;
  importance: number;
  valence: -1 | 0 | 1;
  witnesses: string[];
  taint: boolean;
  pin: boolean;
}

export interface EventInput {
  seq: number;
  day: number;
  kind: EventKind;
  actor: string;
  subjects: string[];
  text: string;
  valence?: -1 | 0 | 1;
  witnesses?: string[];
  taint?: boolean;
  importance?: number;
  pin?: boolean;
}

export interface ImportanceOptions {
  forNpc?: boolean;
}

export function importanceOf(kind: EventKind, options: ImportanceOptions = {}): number {
  const base = IMPORTANCE[kind];
  if (kind === 'quest_done' && options.forNpc) return base + 3;
  return base;
}

export function makeEvent(input: EventInput): WorldEvent {
  const importance = input.importance ?? importanceOf(input.kind);
  return {
    id: `e_${input.day}_${input.seq}`,
    day: input.day,
    season: seasonOfDay(input.day),
    week: weekOfDay(input.day),
    kind: input.kind,
    actor: input.actor,
    subjects: input.subjects.slice(),
    text: input.text,
    importance,
    valence: input.valence ?? 0,
    witnesses: input.witnesses ? input.witnesses.slice() : [],
    taint: input.taint ?? false,
    pin: input.pin ?? false,
  };
}

export const DECAY_PER_DAY = 0.85;

export const MEMORY_CAPACITY = {
  episodic: 16,
  pinned: 6,
  reflections: 8,
  chronicle: 4,
} as const;

export const PINNED_IMPORTANCE = 8;

export interface Reflection {
  day: number;
  text: string;
  importance: number;
}

export interface ChronicleEntry {
  day: number;
  anchor: string;
  text: string;
  refs: string[];
}

export interface MemoryBank {
  episodic: WorldEvent[];
  pinned: WorldEvent[];
  reflections: Reflection[];
  chronicle: ChronicleEntry[];
  pendingMention: string[];
  /** 压编年史时的可回溯事件流水（cap 48）。 */
  eventLog: WorldEvent[];
}

export const EVENT_LOG_CAPACITY = 48;

export function createMemoryBank(): MemoryBank {
  return {
    episodic: [],
    pinned: [],
    reflections: [],
    chronicle: [],
    pendingMention: [],
    eventLog: [],
  };
}

function recordEventLog(bank: MemoryBank, event: WorldEvent): void {
  if (bank.eventLog.some((entry) => entry.id === event.id)) return;
  bank.eventLog.push(event);
  while (bank.eventLog.length > EVENT_LOG_CAPACITY) {
    let lowest = 0;
    for (let i = 1; i < bank.eventLog.length; i += 1) {
      if (bank.eventLog[i].importance < bank.eventLog[lowest].importance) lowest = i;
    }
    bank.eventLog.splice(lowest, 1);
  }
}

export function decayedWeight(event: WorldEvent, day: number): number {
  const age = Math.max(0, day - event.day);
  return event.importance * Math.pow(DECAY_PER_DAY, age);
}

function lowestWeightIndex(events: readonly WorldEvent[], day: number): number {
  let target = 0;
  let lowest = decayedWeight(events[0], day);
  for (let i = 1; i < events.length; i += 1) {
    const weight = decayedWeight(events[i], day);
    if (weight < lowest) {
      lowest = weight;
      target = i;
    }
  }
  return target;
}

function lowestImportanceIndex(reflections: readonly Reflection[]): number {
  let target = 0;
  for (let i = 1; i < reflections.length; i += 1) {
    if (reflections[i].importance < reflections[target].importance) target = i;
  }
  return target;
}

export interface RememberOptions {
  ownerId?: string;
  day?: number;
  mention?: boolean;
}

function shouldPin(event: WorldEvent, options: RememberOptions): boolean {
  if (event.importance < PINNED_IMPORTANCE) return false;
  if (event.pin) return true;
  const owner = options.ownerId;
  if (event.subjects.includes('player')) return true;
  if (owner !== undefined && (event.subjects.includes(owner) || event.witnesses[0] === owner)) {
    return true;
  }
  return false;
}

export function rememberEvent(
  bank: MemoryBank,
  event: WorldEvent,
  options: RememberOptions = {},
): 'pinned' | 'episodic' {
  const day = options.day ?? event.day;
  recordEventLog(bank, event);
  if (shouldPin(event, options)) {
    if (bank.pinned.length >= MEMORY_CAPACITY.pinned) {
      let lowestIndex = 0;
      for (let i = 1; i < bank.pinned.length; i += 1) {
        if (bank.pinned[i].importance < bank.pinned[lowestIndex].importance) lowestIndex = i;
      }
      if (bank.pinned[lowestIndex].importance < event.importance) {
        bank.pinned.splice(lowestIndex, 1);
        bank.pinned.push(event);
      }
    } else {
      bank.pinned.push(event);
    }
    if (options.mention) queueMention(bank, event.id);
    return 'pinned';
  }

  bank.episodic.push(event);
  while (bank.episodic.length > MEMORY_CAPACITY.episodic) {
    bank.episodic.splice(lowestWeightIndex(bank.episodic, day), 1);
  }
  if (options.mention) queueMention(bank, event.id);
  return 'episodic';
}

export function queueMention(bank: MemoryBank, eventId: string): void {
  if (!bank.pendingMention.includes(eventId)) bank.pendingMention.push(eventId);
}

export function peekMention(bank: MemoryBank): string | undefined {
  return bank.pendingMention[0];
}

export function consumeMention(bank: MemoryBank): string | undefined {
  return bank.pendingMention.shift();
}

function findMentionedEvent(bank: MemoryBank, id: string): WorldEvent | undefined {
  return (
    bank.pinned.find((event) => event.id === id) ??
    bank.episodic.find((event) => event.id === id) ??
    bank.eventLog.find((event) => event.id === id)
  );
}

/** pendingMention 里第一条非编年史事件（居民自发事件 / 玩家话语等）。 */
export function pendingEventMention(bank: MemoryBank): WorldEvent | undefined {
  for (const id of bank.pendingMention) {
    if (id.startsWith('chronicle:')) continue;
    const event = findMentionedEvent(bank, id);
    if (event) return event;
  }
  return undefined;
}

/** 首次对话提起该事件：出队并返回。 */
export function consumeEventMention(bank: MemoryBank): WorldEvent | undefined {
  const event = pendingEventMention(bank);
  if (!event) return undefined;
  const index = bank.pendingMention.indexOf(event.id);
  if (index !== -1) bank.pendingMention.splice(index, 1);
  return event;
}

export function eventMentionLine(event: WorldEvent): string {
  return `「${event.text}，你也听说了吧？」`;
}

export function addReflection(bank: MemoryBank, reflection: Reflection): void {
  bank.reflections.push(reflection);
  while (bank.reflections.length > MEMORY_CAPACITY.reflections) {
    bank.reflections.splice(lowestImportanceIndex(bank.reflections), 1);
  }
}

export function addChronicle(bank: MemoryBank, entry: ChronicleEntry): void {
  bank.chronicle.push(entry);
  while (bank.chronicle.length > MEMORY_CAPACITY.chronicle) {
    bank.chronicle.shift();
  }
}

export interface RetrieveOptions {
  day: number;
  minutes: number;
  tags?: string[];
  limit?: number;
}

export interface RetrievedEvent {
  event: WorldEvent;
  score: number;
}

export function tagOverlap(event: WorldEvent, tags: readonly string[]): number {
  if (tags.length === 0) return 0;
  let hits = 0;
  for (const tag of tags) {
    if (tag === event.kind || event.subjects.includes(tag)) hits += 1;
  }
  return hits / tags.length;
}

export function scoreEvent(event: WorldEvent, options: RetrieveOptions): number {
  const elapsedHours = Math.max(
    0,
    (options.day - event.day) * 18 + (options.minutes - 360) / 60,
  );
  const recency = Math.pow(0.995, elapsedHours);
  const importance = event.importance / 10;
  const overlap = tagOverlap(event, options.tags ?? []);
  return 0.35 * recency + 0.45 * importance + 0.2 * overlap;
}

export function retrieveEvents(
  bank: MemoryBank,
  options: RetrieveOptions,
): RetrievedEvent[] {
  const scored = bank.episodic.map((event) => ({
    event,
    score: scoreEvent(event, options),
  }));
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, options.limit ?? 3);
}

export function shouldReflect(events: readonly WorldEvent[], day: number): boolean {
  const added = events.filter((event) => event.day === day);
  const sum = added.reduce((total, event) => total + event.importance, 0);
  return sum >= 12;
}

export type RelationTag = 'friend' | 'neutral' | 'rival';

export interface Relation {
  affinity: number;
  trust: number;
  tag: RelationTag;
}

export type Relations = Record<string, Relation>;

export const AFFINITY_MIN = -10;
export const AFFINITY_MAX = 10;
export const FRIEND_THRESHOLD = 4;
export const RIVAL_THRESHOLD = -4;

export function clampAffinity(value: number): number {
  return Math.min(AFFINITY_MAX, Math.max(AFFINITY_MIN, value));
}

export function clampTrust(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function tagFor(affinity: number): RelationTag {
  if (affinity >= FRIEND_THRESHOLD) return 'friend';
  if (affinity <= RIVAL_THRESHOLD) return 'rival';
  return 'neutral';
}

export function createRelations(ids: readonly string[]): Relations {
  const relations: Relations = {};
  for (const id of ids) {
    relations[id] = { affinity: 0, trust: 0.5, tag: 'neutral' };
  }
  return relations;
}

export function adjustRelation(
  relations: Relations,
  npcId: string,
  deltaAffinity: number,
  deltaTrust = 0,
): Relation {
  const current = relations[npcId] ?? { affinity: 0, trust: 0.5, tag: 'neutral' };
  const next: Relation = {
    affinity: clampAffinity(current.affinity + deltaAffinity),
    trust: clampTrust(current.trust + deltaTrust),
    tag: 'neutral',
  };
  next.tag = tagFor(next.affinity);
  relations[npcId] = next;
  return next;
}

export interface Tastes {
  loves: readonly string[];
  likes: readonly string[];
  dislikes: readonly string[];
}

export interface SocialState {
  hearts: number;
  lastGiftDay?: number;
  giftCounts: Record<string, number>;
}

export interface GiftResult {
  ok: boolean;
  correct: boolean;
  delta: number;
  hearts: number;
  repeatCount: number;
}

export function createSocialState(hearts = 0): SocialState {
  return { hearts: clampHearts(hearts), giftCounts: {} };
}

export function clampHearts(hearts: number): number {
  return Math.min(MAX_HEART, Math.max(0, hearts));
}

export function addHearts(hearts: number, delta: number): number {
  return clampHearts(hearts + delta);
}

export function giftDelta(correct: boolean, repeatCount: number): number {
  if (!correct) return GIFT.wrongDelta;
  if (repeatCount >= GIFT.repeatFrom) return GIFT.repeatDelta;
  return GIFT.correctDelta;
}

export function giveGift(
  social: SocialState,
  item: string,
  day: number,
  tastes: Tastes,
): GiftResult {
  if (social.lastGiftDay === day) {
    return {
      ok: false,
      correct: false,
      delta: 0,
      hearts: social.hearts,
      repeatCount: social.giftCounts[item] ?? 0,
    };
  }
  const correct = tastes.loves.includes(item) || tastes.likes.includes(item);
  const repeatCount = (social.giftCounts[item] ?? 0) + 1;
  const before = social.hearts;
  const next = clampHearts(before + giftDelta(correct, repeatCount));
  social.hearts = next;
  social.lastGiftDay = day;
  social.giftCounts[item] = repeatCount;
  return {
    ok: true,
    correct,
    delta: next - before,
    hearts: next,
    repeatCount,
  };
}

export const HEART_THRESHOLDS = [2, 4, 6, 8] as const;

export function crossedHeartThresholds(before: number, after: number): number[] {
  const crossed: number[] = [];
  for (const threshold of HEART_THRESHOLDS) {
    if (before < threshold && after >= threshold) crossed.push(threshold);
  }
  return crossed;
}

// 流言系统（设计文档 §7.5、§6.4、M02、M13）。
// 每条流言有跳数 ttl、置信度衰减、detail 变异、信使名单与沉淀条件。

import { RUMOR } from './constants';
import type { Rumor, RumorDetail, RumorHop, RumorOrigin } from './state';

export const ORIGIN_CONFIDENCE: Record<RumorOrigin, number> = {
  observed: RUMOR.observedConfidence,
  inferred: RUMOR.inferredConfidence,
  player: RUMOR.inferredConfidence,
};

export const BELIEF_THRESHOLD = 0.5;
export const SEED_BELIEVERS_MIN = 2;

export const DEGREE_LADDER = ['一点', '一些', '不少', '很多', '全镇都知道'] as const;

export interface RumorRecord extends Rumor {
  origin: RumorOrigin;
  believers: string[];
  importance: number;
  stale: boolean;
}

export interface CreateRumorInput {
  id: string;
  subject: string;
  claim: string;
  detail?: RumorDetail;
  valence?: -1 | 0 | 1;
  origin: RumorOrigin;
  source: string;
  refs?: string[];
  ttl?: number;
  confidence?: number;
  importance?: number;
  believers?: string[];
}

export interface RumorSeed {
  id: string;
  day: number;
  subject: string;
  claim: string;
  detail: RumorDetail;
  confidence: number;
  refs: string[];
}

export interface RumorBook {
  rumors: RumorRecord[];
  seeds: RumorSeed[];
  spreadLog: Record<string, number>;
}

export function clampConfidence(value: number): number {
  return Math.min(1, Math.max(RUMOR.confidenceFloor, value));
}

export function attenuateConfidence(confidence: number): number {
  return clampConfidence(confidence * RUMOR.confidenceDecay);
}

export function createRumor(input: CreateRumorInput): RumorRecord {
  const confidence = input.confidence ?? ORIGIN_CONFIDENCE[input.origin];
  return {
    id: input.id,
    subject: input.subject,
    claim: input.claim,
    detail: { ...(input.detail ?? {}) },
    valence: input.valence ?? 0,
    confidence: clampConfidence(confidence),
    source: input.source,
    ttl: input.ttl ?? RUMOR.defaultTtl,
    path: [],
    refs: input.refs ? input.refs.slice() : [],
    origin: input.origin,
    believers: input.believers ? input.believers.slice() : [input.source],
    importance: input.importance ?? RUMOR.seedImportance,
    stale: false,
  };
}

export function raiseDegree(degree: string): string | null {
  const index = DEGREE_LADDER.indexOf(degree as (typeof DEGREE_LADDER)[number]);
  if (index === -1 || index === DEGREE_LADDER.length - 1) return null;
  return DEGREE_LADDER[index + 1];
}

function deleteKey(detail: RumorDetail, key: keyof RumorDetail): boolean {
  if (detail[key] === undefined) return false;
  delete detail[key];
  return true;
}

export function mutateDetail(detail: RumorDetail, hop: number): RumorDetail {
  const next: RumorDetail = { ...detail };
  const op = hop % 3;
  if (op === 0) {
    if (next.degree !== undefined) {
      const raised = raiseDegree(next.degree);
      if (raised !== null) {
        next.degree = raised;
        return next;
      }
    }
    if (deleteKey(next, 'number')) return next;
    if (deleteKey(next, 'time')) return next;
    deleteKey(next, 'degree');
    return next;
  }
  if (op === 1) {
    if (deleteKey(next, 'number')) return next;
    if (next.degree !== undefined) {
      const raised = raiseDegree(next.degree);
      if (raised !== null) {
        next.degree = raised;
        return next;
      }
    }
    if (deleteKey(next, 'time')) return next;
    deleteKey(next, 'degree');
    return next;
  }
  if (deleteKey(next, 'time')) return next;
  if (deleteKey(next, 'number')) return next;
  deleteKey(next, 'degree');
  return next;
}

export interface PropagateInput {
  from: string;
  to: string;
  day: number;
}

export function receivesBelief(confidence: number): boolean {
  return confidence >= BELIEF_THRESHOLD;
}

export function propagateRumor(
  rumor: RumorRecord,
  input: PropagateInput,
): RumorRecord | null {
  if (rumor.ttl <= 0) return null;
  const hop = rumor.path.length + 1;
  const confidence = attenuateConfidence(rumor.confidence);
  const believers = rumor.believers.includes(input.to)
    ? rumor.believers.slice()
    : receivesBelief(confidence)
      ? [...rumor.believers, input.to]
      : rumor.believers.slice();
  const path: RumorHop[] = [...rumor.path, { from: input.from, to: input.to, day: input.day }];
  return {
    ...rumor,
    detail: mutateDetail(rumor.detail, hop),
    confidence,
    ttl: rumor.ttl - 1,
    path,
    believers,
  };
}

export function createRumorBook(rumors: RumorRecord[] = []): RumorBook {
  return { rumors: rumors.slice(), seeds: [], spreadLog: {} };
}

export function findRumor(book: RumorBook, id: string): RumorRecord | undefined {
  return book.rumors.find((rumor) => rumor.id === id);
}

export function addRumor(book: RumorBook, rumor: RumorRecord): RumorRecord {
  const existing = findRumor(book, rumor.id);
  if (existing) return existing;
  book.rumors.push(rumor);
  return rumor;
}

export function canSpread(book: RumorBook, npcId: string, day: number): boolean {
  return book.spreadLog[npcId] !== day;
}

export interface SpreadInput extends PropagateInput {
  rumorId: string;
}

export function spreadRumor(book: RumorBook, input: SpreadInput): RumorRecord | null {
  if (!canSpread(book, input.from, input.day)) return null;
  const rumor = findRumor(book, input.rumorId);
  if (!rumor) return null;
  const next = propagateRumor(rumor, input);
  if (!next) return null;
  const index = book.rumors.findIndex((entry) => entry.id === rumor.id);
  book.rumors[index] = next;
  book.spreadLog[input.from] = input.day;
  return next;
}

export function canSeed(rumor: RumorRecord): boolean {
  return (
    rumor.ttl <= 0 &&
    rumor.believers.length >= SEED_BELIEVERS_MIN &&
    rumor.importance >= RUMOR.seedImportance
  );
}

export function settleSeeds(book: RumorBook, day: number): RumorSeed[] {
  const added: RumorSeed[] = [];
  const remaining: RumorRecord[] = [];
  for (const rumor of book.rumors) {
    // 3 跳必死：ttl 归零就出队；够格的沉淀进 townlog.seeds，不够格的直接消失。
    if (rumor.ttl <= 0) {
      if (!canSeed(rumor)) continue;
      const seed: RumorSeed = {
        id: rumor.id,
        day,
        subject: rumor.subject,
        claim: rumor.claim,
        detail: { ...rumor.detail },
        confidence: rumor.confidence,
        refs: rumor.refs.slice(),
      };
      added.push(seed);
      book.seeds.push(seed);
      continue;
    }
    remaining.push(rumor);
  }
  book.rumors = remaining;
  return added;
}

export function verifyRumor(rumor: RumorRecord): RumorRecord {
  return {
    ...rumor,
    confidence: 1,
    ttl: rumor.ttl + 2,
    stale: false,
  };
}

export function disproveRumor(rumor: RumorRecord): RumorRecord {
  return {
    ...rumor,
    confidence: Math.max(0, rumor.confidence - 0.2),
    stale: true,
  };
}

export function rumorCount(book: RumorBook): number {
  return book.rumors.length;
}

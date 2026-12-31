// M10 承诺系统（设计文档 §4.1 M10）：LLM 只解析 promise{target_day,item,to_npc}，
// 写进 sim 的 commitments 表；到期日 NPC 追讨；履行 +2 心 + pinned，不履行 −1 心 + inferred 流言。
// 无 LLM 时降级为 3 个模板按钮。

import type { Commitment, RumorOrigin } from './state';

export const COMMITMENT_LIMIT = 8;
export const COMMITMENT_MAX_DAYS = 14;
export const COMMITMENT_FULFILL_HEARTS = 2;
export const COMMITMENT_BREAK_HEARTS = 1;
export const COMMITMENT_BREAK_CLAIM = '他说话不算数';
export const COMMITMENT_BREAK_CONFIDENCE = 0.7;
export const MAX_COMMITMENT_ITEM_LEN = 40;

export interface CommitmentTemplate {
  item: string;
  days: number;
  label: string;
}

/** 无 LLM 时的 3 个模板按钮（设计文档 §4.1 M10）。 */
export const COMMITMENT_TEMPLATES: readonly CommitmentTemplate[] = [
  { item: 'potato', days: 1, label: '明天给你一个土豆' },
  { item: 'parsnip', days: 2, label: '后天给你一根防风草' },
  { item: 'wild_mint', days: 1, label: '明天给你一株野薄荷' },
];

export interface PromiseInput {
  targetDay: number;
  item: string;
  toNpc: string;
}

export interface CreateCommitmentInput {
  id?: string;
  npcId: string;
  item: string;
  targetDay: number;
  createdDay: number;
}

export function createCommitment(input: CreateCommitmentInput): Commitment {
  return {
    id: input.id ?? `cm_${input.createdDay}_${input.npcId}_${input.targetDay}_${input.item}`,
    npcId: input.npcId,
    item: input.item.slice(0, MAX_COMMITMENT_ITEM_LEN),
    targetDay: input.targetDay,
    createdDay: input.createdDay,
    state: 'pending',
  };
}

/** 校验 LLM 解析出的 promise：目标日必须在当前之后且不超过 14 天，目标 NPC 必须是当事人。 */
export function validPromise(
  promise: PromiseInput,
  currentDay: number,
  npcId: string,
): boolean {
  if (typeof promise.item !== 'string' || promise.item.trim().length === 0) return false;
  if (promise.item.length > MAX_COMMITMENT_ITEM_LEN) return false;
  if (!Number.isInteger(promise.targetDay)) return false;
  if (promise.targetDay <= currentDay || promise.targetDay > currentDay + COMMITMENT_MAX_DAYS) return false;
  return promise.toNpc === npcId;
}

export function addCommitment(list: Commitment[], commitment: Commitment): Commitment | null {
  if (list.length >= COMMITMENT_LIMIT) return null;
  if (list.some((entry) => entry.id === commitment.id)) return null;
  list.push(commitment);
  return commitment;
}

export function pendingCommitments(list: readonly Commitment[]): Commitment[] {
  return list.filter((entry) => entry.state === 'pending');
}

/** 到期日（含逾期）追讨用：挑最早到期的那条。 */
export function commitmentForNpc(list: readonly Commitment[], npcId: string): Commitment | undefined {
  return pendingCommitments(list)
    .filter((entry) => entry.npcId === npcId)
    .sort((a, b) => a.targetDay - b.targetDay || (a.id < b.id ? -1 : 1))[0];
}

export function dueCommitmentLine(
  commitment: Commitment,
  day: number,
  itemName: (item: string) => string,
): string {
  const item = itemName(commitment.item);
  return day > commitment.targetDay
    ? `你说过要给我的${item}，还没给呢。`
    : `你说过今天给我一个${item}。`;
}

/** 日切：逾期未履行的承诺标成 broken，返回本次违约列表。 */
export function settleOverdueCommitments(list: Commitment[], day: number): Commitment[] {
  const broken: Commitment[] = [];
  for (const entry of list) {
    if (entry.state !== 'pending') continue;
    if (entry.targetDay >= day) continue;
    entry.state = 'broken';
    entry.settledDay = day;
    broken.push(entry);
  }
  return broken;
}

export function fulfillCommitment(list: Commitment[], id: string, day: number): Commitment | null {
  const entry = list.find((item) => item.id === id);
  if (!entry || entry.state !== 'pending') return null;
  entry.state = 'fulfilled';
  entry.settledDay = day;
  return entry;
}

export function templateCommitments(day: number): { template: CommitmentTemplate; targetDay: number }[] {
  return COMMITMENT_TEMPLATES.map((template) => ({
    template,
    targetDay: day + template.days,
  }));
}

export function commitmentBreakRumor(day: number, npcId: string): {
  id: string;
  subject: string;
  claim: string;
  valence: -1 | 0 | 1;
  origin: RumorOrigin;
  source: string;
  confidence: number;
  refs: string[];
} {
  return {
    id: `commit_break_${day}_${npcId}`,
    subject: 'player',
    claim: COMMITMENT_BREAK_CLAIM,
    valence: -1,
    origin: 'inferred',
    source: npcId,
    confidence: COMMITMENT_BREAK_CONFIDENCE,
    refs: [`commit_${day}_${npcId}`],
  };
}

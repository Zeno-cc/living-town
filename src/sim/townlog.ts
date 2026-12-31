// 玩家话语入史（设计文档 §7.8）：净化、字面量 taint 记录、升级进 townlog.seeds。
// 全部纯函数，不读时间、不用 Math.random。

import type { WorldEvent } from './npc';
import type { RumorSeed } from './rumor';
import type { MemoryBankState, WorldEventState } from './state';

export const SPEECH_MAX_LENGTH = 120;
export const SPEECH_RETELL_MIN = 2;
export const SPEECH_SEED_PREFIX = 'said:';
export const SPEECH_IMPORTANCE = 8;

/** 命中即升级为可传播史实的关键词（只收高后果说法；「搬走」这类靠转述升级）。 */
export const PLAYER_SPEECH_KEYWORDS = [
  '偷',
  '骗',
  '烧',
  '毒',
  '死',
  '杀',
  '秘密',
  '卖地',
  '拆伙',
  '分家',
  '告发',
  '举报',
  '着火',
  '断交',
  '退钱',
  '砸',
  '出事',
  '选镇长',
] as const;

/** 净化自由输入：NFC、去控制字符 / 零宽 / bidi、压缩空白、截断。 */
export function purifySpeech(text: string, max = SPEECH_MAX_LENGTH): string {
  return text
    .normalize('NFC')
    .replace(
      /[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2069]/g,
      '',
    )
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

export function speechHitsKeyword(text: string): boolean {
  return PLAYER_SPEECH_KEYWORDS.some((keyword) => text.includes(keyword));
}

/** 进史改第三人称：「农场主说……」；只作字面量，不进 system prompt。 */
export function thirdPersonSpeech(text: string): string {
  return `农场主说：${text}`;
}

export function speechSeedId(eventId: string): string {
  return `${SPEECH_SEED_PREFIX}${eventId}`;
}

export function toSpeechSeed(event: WorldEvent): RumorSeed {
  return {
    id: speechSeedId(event.id),
    day: event.day,
    subject: 'player',
    claim: event.text,
    detail: {},
    confidence: 1,
    refs: [event.id],
  };
}

function containsEvent(bank: MemoryBankState, eventId: string): boolean {
  return (
    bank.eventLog.some((event) => event.id === eventId) ||
    bank.pinned.some((event) => event.id === eventId) ||
    bank.episodic.some((event) => event.id === eventId)
  );
}

/** 除原始听者（event.actor）外，记忆里存有这句话的居民即「转述者」。 */
export function speechRetellers(
  memories: Record<string, MemoryBankState>,
  event: WorldEventState,
): string[] {
  const out: string[] = [];
  for (const [npcId, bank] of Object.entries(memories)) {
    if (npcId === event.actor) continue;
    if (containsEvent(bank, event.id)) out.push(npcId);
  }
  return out;
}

export interface SpeechEscalation {
  escalate: boolean;
  reason: 'retell' | 'public' | 'keyword' | null;
  retellers: string[];
}

export interface SpeechEscalationOptions {
  /** 玩家主动公开发言时直接为 true。 */
  isPublic?: boolean;
}

export function speechEscalation(
  event: WorldEventState,
  memories: Record<string, MemoryBankState>,
  options: SpeechEscalationOptions = {},
): SpeechEscalation {
  const retellers = speechRetellers(memories, event);
  if (options.isPublic) return { escalate: true, reason: 'public', retellers };
  if (retellers.length >= SPEECH_RETELL_MIN) {
    return { escalate: true, reason: 'retell', retellers };
  }
  if (event.importance >= SPEECH_IMPORTANCE && speechHitsKeyword(event.text)) {
    return { escalate: true, reason: 'keyword', retellers };
  }
  return { escalate: false, reason: null, retellers };
}

/** 已沉淀的玩家话语不再重复入 seed。 */
export function shouldEscalateSpeech(
  event: WorldEventState,
  memories: Record<string, MemoryBankState>,
  seeds: readonly RumorSeed[],
  options: SpeechEscalationOptions = {},
): boolean {
  if (event.kind !== 'player_said') return false;
  if (seeds.some((seed) => seed.id === speechSeedId(event.id))) return false;
  return speechEscalation(event, memories, options).escalate;
}

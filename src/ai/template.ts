// 模板对话（设计文档 §7.10）：覆盖 greet|inform|ask|refuse|invite|farewell|shop|quest|idle，
// 零网络，输出与 LLM 同一份 schema，解析失败时回退到这里。

import { strings as defaultStrings } from '../data';
import type { Affect, DialogIntent, StringTable } from '../data';
import { fnv1a32 } from '../sim/rng';

export type { Affect, DialogIntent };

export const MAX_SAY_LENGTH = 160;
export const MAX_REMEMBER_ITEMS = 2;
export const MAX_REMEMBER_LENGTH = 40;
export const MAX_CLAIM_LENGTH = 60;
export const MIN_RUMOR_CONFIDENCE = 0.2;
export const MAX_RUMOR_CONFIDENCE = 0.9;

export interface TemplateNpc {
  id: string;
  name: string;
  role?: string;
}

export interface TemplateRumor {
  subject: string;
  claim: string;
  confidence: number;
}

export interface TemplateContext {
  day?: number;
  place?: string;
  item?: string;
  count?: number;
  gold?: number;
  price?: number;
  memoryLine?: string;
  rumor?: TemplateRumor;
}

export interface TemplateInput {
  npc: TemplateNpc;
  intent: DialogIntent;
  affect?: Affect;
  hearts?: number;
  playerName?: string;
  context?: TemplateContext;
}

export interface TemplateReply {
  say: string;
  intent: DialogIntent;
  affect: Affect;
  remember: string[];
  rumor: TemplateRumor | null;
}

export function clip(text: string, max: number): string {
  return text.length > max ? text.slice(0, max) : text;
}

export function affectFromHearts(hearts: number): Affect {
  if (hearts >= 6) return 'warm';
  if (hearts >= 3) return 'neutral';
  return 'cold';
}

function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const value = values[key];
    return value === undefined ? match : String(value);
  });
}

function pickVariant(
  table: StringTable,
  intent: DialogIntent,
  affect: Affect,
  seed: string,
): string {
  const intentTable = table.dialog[intent];
  const variants = intentTable?.[affect] ?? intentTable?.neutral;
  if (!variants || variants.length === 0) return '……';
  return variants[fnv1a32(seed) % variants.length];
}

export function templateReply(
  input: TemplateInput,
  table: StringTable = defaultStrings,
): TemplateReply {
  const affect = input.affect ?? affectFromHearts(input.hearts ?? 0);
  const context = input.context ?? {};
  const day = context.day ?? 1;
  const seed = `${input.npc.id}|${day}|${input.intent}|${affect}`;
  const line = pickVariant(table, input.intent, affect, seed);
  const say = fill(line, {
    npc: input.npc.name,
    player: input.playerName ?? '农场主',
    place: context.place ?? '镇上',
    item: context.item ?? '这个',
    count: context.count ?? 0,
    gold: context.gold ?? 0,
    price: context.price ?? 0,
    rumor: context.rumor?.claim ?? '镇上有点动静',
  });
  const remember: string[] = [];
  if (context.memoryLine) remember.push(clip(context.memoryLine, MAX_REMEMBER_LENGTH));
  const rumor: TemplateRumor | null =
    input.intent === 'inform' && context.rumor
      ? {
          subject: context.rumor.subject,
          claim: clip(context.rumor.claim, MAX_CLAIM_LENGTH),
          confidence: Math.min(
            MAX_RUMOR_CONFIDENCE,
            Math.max(MIN_RUMOR_CONFIDENCE, context.rumor.confidence),
          ),
        }
      : null;
  return {
    say: clip(say, MAX_SAY_LENGTH),
    intent: input.intent,
    affect,
    remember: remember.slice(0, MAX_REMEMBER_ITEMS),
    rumor,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const INTENT_SET: readonly string[] = [
  'greet',
  'inform',
  'ask',
  'refuse',
  'invite',
  'farewell',
  'shop',
  'quest',
  'idle',
];

const AFFECT_SET: readonly string[] = ['warm', 'neutral', 'cold', 'angry', 'sad'];

function parseRumorField(value: unknown): TemplateRumor | null {
  if (!isRecord(value)) return null;
  if (typeof value.subject !== 'string' || typeof value.claim !== 'string') return null;
  if (typeof value.confidence !== 'number' || !Number.isFinite(value.confidence)) return null;
  return {
    subject: value.subject,
    claim: clip(value.claim, MAX_CLAIM_LENGTH),
    confidence: Math.min(
      MAX_RUMOR_CONFIDENCE,
      Math.max(MIN_RUMOR_CONFIDENCE, value.confidence),
    ),
  };
}

export function parseDialogueJson(raw: string): TemplateReply | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  if (typeof parsed.say !== 'string') return null;
  if (typeof parsed.intent !== 'string' || !INTENT_SET.includes(parsed.intent)) return null;
  if (typeof parsed.affect !== 'string' || !AFFECT_SET.includes(parsed.affect)) return null;
  if (parsed.remember !== undefined && !Array.isArray(parsed.remember)) return null;
  const rememberRaw = Array.isArray(parsed.remember) ? parsed.remember : [];
  const remember = rememberRaw
    .filter((line): line is string => typeof line === 'string')
    .slice(0, MAX_REMEMBER_ITEMS)
    .map((line) => clip(line, MAX_REMEMBER_LENGTH));
  const rumor = parsed.rumor === undefined || parsed.rumor === null
    ? null
    : parseRumorField(parsed.rumor);
  return {
    say: clip(parsed.say, MAX_SAY_LENGTH),
    intent: parsed.intent as DialogIntent,
    affect: parsed.affect as Affect,
    remember,
    rumor,
  };
}

export function fallbackReply(
  input: TemplateInput,
  table: StringTable = defaultStrings,
): TemplateReply {
  return templateReply(input, table);
}

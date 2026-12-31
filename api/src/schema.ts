import { sanitizeInput, sanitizeText } from './sanitize';

export const INTENTS = [
  'greet',
  'inform',
  'ask',
  'refuse',
  'invite',
  'farewell',
  'shop',
  'quest',
  'idle',
] as const;
export type Intent = (typeof INTENTS)[number];

export const AFFECTS = ['warm', 'neutral', 'cold', 'angry', 'sad'] as const;
export type Affect = (typeof AFFECTS)[number];

export const DEFENSES = ['deny', 'admit', 'shift_blame', 'silence'] as const;
export type Defense = (typeof DEFENSES)[number];

export const KINDS = ['chat', 'defense'] as const;
export type ChatKind = (typeof KINDS)[number];

export const MAX_SAY = 160;
export const MAX_REMEMBER = 2;
export const MAX_REMEMBER_LEN = 40;
export const MAX_CLAIM_LEN = 60;
export const MAX_SUBJECT_LEN = 40;
export const MIN_CONFIDENCE = 0.2;
export const MAX_CONFIDENCE = 0.9;

export interface Rumor {
  subject: string;
  claim: string;
  confidence: number;
}

export interface PromiseObj {
  target_day: number;
  item: string;
  to_npc: string;
}

export interface ChatOutput {
  say: string;
  intent: Intent;
  affect: Affect;
  remember: string[];
  rumor: Rumor | null;
  promise?: PromiseObj | null;
  defense?: Defense | null;
}

export interface CompactState {
  world?: string;
  persona?: string;
  memory?: string;
  relations?: string;
  rumor?: string;
}

export interface ChatRequest {
  npcId: string;
  saveId: string;
  day: number;
  promptVersion: string;
  memoryVersion: string;
  input: string;
  compactState: CompactState;
  kind?: ChatKind;
}

export type Validation<T> = { ok: true; value: T } | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isString(value: unknown, min: number, max: number): value is string {
  return typeof value === 'string' && value.length >= min && value.length <= max;
}

const STATE_LIMITS: Record<keyof CompactState, number> = {
  world: 600,
  persona: 1200,
  memory: 1600,
  relations: 400,
  rumor: 400,
};

export function validateChatRequest(body: unknown): Validation<ChatRequest> {
  if (!isRecord(body)) return { ok: false, error: 'body' };
  const { npcId, saveId, day, promptVersion, memoryVersion, input, compactState, kind } = body;
  if (!isString(npcId, 1, 40) || !/^[a-zA-Z0-9_-]+$/.test(npcId)) return { ok: false, error: 'npcId' };
  if (!isString(saveId, 1, 64) || !/^[a-zA-Z0-9_-]+$/.test(saveId)) return { ok: false, error: 'saveId' };
  if (typeof day !== 'number' || !Number.isInteger(day) || day < 1 || day > 100000) {
    return { ok: false, error: 'day' };
  }
  if (promptVersion !== undefined && !isString(promptVersion, 1, 32)) {
    return { ok: false, error: 'promptVersion' };
  }
  if (memoryVersion !== undefined && !(typeof memoryVersion === 'string' && memoryVersion.length <= 64) && !(typeof memoryVersion === 'number' && Number.isFinite(memoryVersion))) {
    return { ok: false, error: 'memoryVersion' };
  }
  if (kind !== undefined && (typeof kind !== 'string' || !(KINDS as readonly string[]).includes(kind))) {
    return { ok: false, error: 'kind' };
  }
  if (!isString(input, 1, 400)) return { ok: false, error: 'input' };
  const cleanInput = sanitizeInput(input);
  if (cleanInput.length === 0) return { ok: false, error: 'input' };

  const state: CompactState = {};
  if (compactState !== undefined) {
    if (!isRecord(compactState)) return { ok: false, error: 'compactState' };
    for (const key of Object.keys(compactState)) {
      if (!(key in STATE_LIMITS)) return { ok: false, error: `compactState.${key}` };
    }
    for (const key of Object.keys(STATE_LIMITS) as (keyof CompactState)[]) {
      const raw = compactState[key];
      if (raw === undefined || raw === null) continue;
      if (typeof raw !== 'string') return { ok: false, error: `compactState.${key}` };
      if (raw.length > STATE_LIMITS[key]) return { ok: false, error: `compactState.${key}` };
      const clean = sanitizeText(raw, STATE_LIMITS[key]);
      if (clean.length > 0) state[key] = clean;
    }
  }

  return {
    ok: true,
    value: {
      npcId,
      saveId,
      day,
      promptVersion: promptVersion === undefined ? 'v1' : String(promptVersion),
      memoryVersion: memoryVersion === undefined ? '0' : String(memoryVersion),
      input: cleanInput,
      compactState: state,
      ...(kind === undefined ? {} : { kind: kind as ChatKind }),
    },
  };
}

export function validateChatOutput(raw: unknown): Validation<ChatOutput> {
  if (!isRecord(raw)) return { ok: false, error: 'output' };
  const { say, intent, affect, remember, rumor } = raw;
  if (!isString(say, 1, MAX_SAY)) return { ok: false, error: 'say' };
  if (typeof intent !== 'string' || !(INTENTS as readonly string[]).includes(intent)) {
    return { ok: false, error: 'intent' };
  }
  if (typeof affect !== 'string' || !(AFFECTS as readonly string[]).includes(affect)) {
    return { ok: false, error: 'affect' };
  }
  const cleanRemember: string[] = [];
  if (remember !== undefined && remember !== null) {
    if (!Array.isArray(remember) || remember.length > MAX_REMEMBER) {
      return { ok: false, error: 'remember' };
    }
    for (const item of remember) {
      if (!isString(item, 0, MAX_REMEMBER_LEN)) return { ok: false, error: 'remember' };
      const clean = sanitizeText(item, MAX_REMEMBER_LEN);
      if (clean.length > 0) cleanRemember.push(clean);
    }
  }
  let cleanRumor: Rumor | null = null;
  if (rumor !== undefined && rumor !== null) {
    if (!isRecord(rumor)) return { ok: false, error: 'rumor' };
    const { subject, claim, confidence } = rumor;
    if (!isString(subject, 1, MAX_SUBJECT_LEN)) return { ok: false, error: 'rumor.subject' };
    if (!isString(claim, 1, MAX_CLAIM_LEN)) return { ok: false, error: 'rumor.claim' };
    if (
      typeof confidence !== 'number' ||
      !Number.isFinite(confidence) ||
      confidence < MIN_CONFIDENCE ||
      confidence > MAX_CONFIDENCE
    ) {
      return { ok: false, error: 'rumor.confidence' };
    }
    cleanRumor = {
      subject: sanitizeText(subject, MAX_SUBJECT_LEN),
      claim: sanitizeText(claim, MAX_CLAIM_LEN),
      confidence: Math.round(confidence * 100) / 100,
    };
  }
  let cleanPromise: PromiseObj | null | undefined;
  if (raw.promise !== undefined) {
    if (raw.promise === null) {
      cleanPromise = null;
    } else {
      if (!isRecord(raw.promise)) return { ok: false, error: 'promise' };
      const { target_day: targetDay, item, to_npc: toNpc } = raw.promise;
      if (
        typeof targetDay !== 'number' ||
        !Number.isInteger(targetDay) ||
        targetDay < 1 ||
        targetDay > 100000
      ) {
        return { ok: false, error: 'promise.target_day' };
      }
      if (!isString(item, 1, MAX_REMEMBER_LEN)) return { ok: false, error: 'promise.item' };
      if (!isString(toNpc, 1, 40) || !/^[a-zA-Z0-9_-]+$/.test(toNpc)) {
        return { ok: false, error: 'promise.to_npc' };
      }
      cleanPromise = {
        target_day: targetDay,
        item: sanitizeText(item, MAX_REMEMBER_LEN),
        to_npc: toNpc,
      };
    }
  }
  let cleanDefense: Defense | null | undefined;
  if (raw.defense !== undefined) {
    if (raw.defense === null) {
      cleanDefense = null;
    } else if (
      typeof raw.defense === 'string' &&
      (DEFENSES as readonly string[]).includes(raw.defense)
    ) {
      cleanDefense = raw.defense as Defense;
    } else {
      return { ok: false, error: 'defense' };
    }
  }
  return {
    ok: true,
    value: {
      say: sanitizeText(say, MAX_SAY),
      intent: intent as Intent,
      affect: affect as Affect,
      remember: cleanRemember,
      rumor: cleanRumor,
      ...(cleanPromise === undefined ? {} : { promise: cleanPromise }),
      ...(cleanDefense === undefined ? {} : { defense: cleanDefense }),
    },
  };
}

export function parseModelOutput(content: string): ChatOutput | null {
  const cleaned = content.replace(/```(?:json)?/g, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
  const result = validateChatOutput(parsed);
  return result.ok ? result.value : null;
}

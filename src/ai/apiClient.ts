// LLM 客户端（设计文档 §7.9–§7.13）：先 POST /session 拿短期令牌，再 POST /chat。
// 3 秒超时；任何失败、超限或解析失败都回退模板，不弹错。
// 没有配置 VITE_API_URL 时默认走模板，零网络调用。

import type { DefenseAction } from '../sim/state';

export const DEFAULT_TIMEOUT_MS = 3000;
export const CLIENT_MAX_SAY = 160;
export const CLIENT_MAX_REMEMBER = 2;
export const CLIENT_MAX_REMEMBER_LEN = 40;
export const CLIENT_MAX_CLAIM = 60;
export const CLIENT_FAIL_LIMIT = 2;
export const CLIENT_COOLDOWN_MS = 10 * 60 * 1000;
export const CLIENT_TOKEN_SKEW_MS = 30 * 1000;

export const CLIENT_INTENTS = [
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
export const CLIENT_AFFECTS = ['warm', 'neutral', 'cold', 'angry', 'sad'] as const;
export const CLIENT_DEFENSES: readonly DefenseAction[] = ['deny', 'admit', 'shift_blame', 'silence'];

export interface ClientCompactState {
  world: string;
  persona: string;
  memory: string;
  relations: string;
  rumor: string;
}

export interface ClientChatRequest {
  npcId: string;
  saveId: string;
  day: number;
  promptVersion: string;
  memoryVersion: string;
  input: string;
  compactState: ClientCompactState;
  kind?: 'chat' | 'defense';
}

export interface ClientPromise {
  target_day: number;
  item: string;
  to_npc: string;
}

export interface ClientRumor {
  subject: string;
  claim: string;
  confidence: number;
}

export interface ClientReply {
  say: string;
  intent: (typeof CLIENT_INTENTS)[number];
  affect: (typeof CLIENT_AFFECTS)[number];
  remember: string[];
  rumor: ClientRumor | null;
  promise: ClientPromise | null;
  defense: DefenseAction | null;
}

export type ChatCallResult =
  | { ok: true; reply: ClientReply; cacheHit: boolean }
  | { ok: false; reason: string };

export interface LlmClientLike {
  readonly configured: boolean;
  chat(request: ClientChatRequest): Promise<ChatCallResult>;
}

export interface LlmClientOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  now?: () => number;
}

function trimBase(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '');
}

/** 浏览器构建时从 VITE_API_URL 读；vitest / 无 env 时为空，走模板。 */
export function envApiBase(): string {
  const meta = import.meta as unknown as { env?: Record<string, string | undefined> };
  return trimBase(meta.env?.VITE_API_URL ?? '');
}

/** 净化自由输入：NFC、去控制字符 / 零宽 / bidi、压缩空白、截断。 */
export function sanitizeInput(text: string, max = 120): string {
  return text
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2064]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isString(value: unknown, min: number, max: number): value is string {
  return typeof value === 'string' && value.length >= min && value.length <= max;
}

export interface ClientValidateResult {
  ok: boolean;
  reply?: ClientReply;
}

export function validateClientReply(raw: unknown): ClientValidateResult {
  if (!isRecord(raw)) return { ok: false };
  if (!isString(raw.say, 1, CLIENT_MAX_SAY)) return { ok: false };
  if (typeof raw.intent !== 'string' || !(CLIENT_INTENTS as readonly string[]).includes(raw.intent)) {
    return { ok: false };
  }
  if (typeof raw.affect !== 'string' || !(CLIENT_AFFECTS as readonly string[]).includes(raw.affect)) {
    return { ok: false };
  }
  let remember: string[] = [];
  if (raw.remember !== undefined) {
    if (
      !Array.isArray(raw.remember) ||
      raw.remember.length > CLIENT_MAX_REMEMBER ||
      !raw.remember.every((item) => isString(item, 1, CLIENT_MAX_REMEMBER_LEN))
    ) {
      return { ok: false };
    }
    remember = raw.remember.slice();
  }
  let rumor: ClientRumor | null = null;
  if (raw.rumor !== undefined && raw.rumor !== null) {
    if (!isRecord(raw.rumor)) return { ok: false };
    const { subject, claim, confidence } = raw.rumor;
    if (!isString(subject, 1, 40) || !isString(claim, 1, CLIENT_MAX_CLAIM)) return { ok: false };
    if (typeof confidence !== 'number' || !Number.isFinite(confidence)) return { ok: false };
    if (confidence < 0.2 || confidence > 0.9) return { ok: false };
    rumor = { subject, claim, confidence };
  }
  let promise: ClientPromise | null = null;
  if (raw.promise !== undefined && raw.promise !== null) {
    if (!isRecord(raw.promise)) return { ok: false };
    const { target_day: targetDay, item, to_npc: toNpc } = raw.promise;
    if (typeof targetDay !== 'number' || !Number.isInteger(targetDay) || targetDay < 1) {
      return { ok: false };
    }
    if (!isString(item, 1, CLIENT_MAX_REMEMBER_LEN)) return { ok: false };
    if (!isString(toNpc, 1, 40)) return { ok: false };
    promise = { target_day: targetDay, item, to_npc: toNpc };
  }
  let defense: DefenseAction | null = null;
  if (raw.defense !== undefined && raw.defense !== null) {
    if (
      typeof raw.defense !== 'string' ||
      !(CLIENT_DEFENSES as readonly string[]).includes(raw.defense)
    ) {
      return { ok: false };
    }
    defense = raw.defense as DefenseAction;
  }
  return {
    ok: true,
    reply: {
      say: raw.say,
      intent: raw.intent as ClientReply['intent'],
      affect: raw.affect as ClientReply['affect'],
      remember,
      rumor,
      promise,
      defense,
    },
  };
}

export function parseFallback(raw: unknown): { fallback: true; reason: string } | null {
  if (!isRecord(raw)) return null;
  if (raw.fallback !== true) return null;
  return { fallback: true, reason: typeof raw.reason === 'string' ? raw.reason : 'llm' };
}

interface SessionCache {
  token: string;
  exp: number;
}

export class LlmClient implements LlmClientLike {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly now: () => number;
  private session: SessionCache | null = null;
  private failStreak = 0;
  private cooldownUntil = 0;

  constructor(options: LlmClientOptions = {}) {
    this.baseUrl = trimBase(options.baseUrl ?? '');
    this.fetchImpl = options.fetchImpl ?? ((...args) => fetch(...args));
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.now = options.now ?? (() => Date.now());
  }

  get configured(): boolean {
    return this.baseUrl.length > 0;
  }

  /** 连续 2 次解析失败后 10 分钟内只走模板（§7.11）。 */
  inCooldown(): boolean {
    return this.now() < this.cooldownUntil;
  }

  private noteParseFailure(): void {
    this.failStreak += 1;
    if (this.failStreak >= CLIENT_FAIL_LIMIT) {
      this.cooldownUntil = this.now() + CLIENT_COOLDOWN_MS;
      this.failStreak = 0;
    }
  }

  private noteSuccess(): void {
    this.failStreak = 0;
  }

  private async requestJson(url: string, init: RequestInit): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchImpl(url, { ...init, signal: controller.signal });
      if (!response.ok) {
        throw new Error(`http ${response.status}`);
      }
      return (await response.json()) as unknown;
    } finally {
      clearTimeout(timer);
    }
  }

  private async ensureToken(): Promise<string> {
    const nowMs = this.now();
    if (this.session && this.session.exp * 1000 - CLIENT_TOKEN_SKEW_MS > nowMs) {
      return this.session.token;
    }
    const body = (await this.requestJson(`${this.baseUrl}/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    })) as { token?: unknown; exp?: unknown };
    if (typeof body.token !== 'string' || typeof body.exp !== 'number') {
      throw new Error('bad session');
    }
    this.session = { token: body.token, exp: body.exp };
    return body.token;
  }

  async chat(request: ClientChatRequest): Promise<ChatCallResult> {
    if (!this.configured) return { ok: false, reason: 'unconfigured' };
    if (this.inCooldown()) return { ok: false, reason: 'cooldown' };
    try {
      const token = await this.ensureToken();
      const raw = await this.requestJson(`${this.baseUrl}/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(request),
      });
      const fallback = parseFallback(raw);
      if (fallback) return { ok: false, reason: fallback.reason };
      const validated = validateClientReply(raw);
      if (!validated.ok || !validated.reply) {
        this.noteParseFailure();
        return { ok: false, reason: 'schema' };
      }
      this.noteSuccess();
      return {
        ok: true,
        reply: validated.reply,
        cacheHit: isRecord(raw) && raw.cacheHit === true,
      };
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        return { ok: false, reason: 'timeout' };
      }
      return { ok: false, reason: 'llm' };
    }
  }
}

export function createLlmClient(options: LlmClientOptions = {}): LlmClient {
  return new LlmClient({ ...options, baseUrl: options.baseUrl ?? envApiBase() });
}

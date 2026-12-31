// 埋点（设计文档 §11.1）：事件清单固定，默认只写本地 localStorage 环形缓冲并可导出；
// 配置 endpoint 后同时 POST /api/event。事件形如 {name, saveId, day, ts, payload?}，
// saveId 是本机随机 ID，不含账号或自由文本。

export const TELEMETRY_NAMES = [
  'session_start',
  'session_end',
  'tutorial_step',
  'first_plant',
  'first_harvest',
  'day_end',
  'npc_talk',
  'gift_sent',
  'rumor_received',
  'quest_accept',
  'quest_done',
  'festival_start',
  'festival_end',
  'llm_request',
  'save_failed',
  'perf_sample',
  'quit',
] as const;

export type TelemetryName = (typeof TELEMETRY_NAMES)[number];

export interface TelemetryEvent {
  name: TelemetryName;
  saveId: string;
  day: number;
  ts: number;
  payload?: Record<string, unknown>;
}

export const TELEMETRY_KEY = 'living-town:telemetry';
export const TELEMETRY_ID_KEY = 'living-town:telemetry:id';
export const TELEMETRY_ENDPOINT_KEY = 'living-town:telemetry:endpoint';
export const TELEMETRY_RING_SIZE = 500;

export interface TelemetryStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export type TelemetryFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; keepalive: boolean },
) => Promise<unknown> | void;

export interface TelemetryOptions {
  storage?: TelemetryStorage | null;
  now?: () => number;
  endpoint?: string | null;
  ringSize?: number;
  fetch?: TelemetryFetch | null;
}

interface SaveIdRecord {
  key: string;
  id: string;
}

function isEvent(value: unknown): value is TelemetryEvent {
  if (!value || typeof value !== 'object') return false;
  const event = value as Record<string, unknown>;
  return (
    typeof event.name === 'string' &&
    (TELEMETRY_NAMES as readonly string[]).includes(event.name) &&
    typeof event.saveId === 'string' &&
    typeof event.day === 'number' &&
    typeof event.ts === 'number'
  );
}

function randomId(random: () => number, now: () => number): string {
  const a = Math.floor(random() * 0xffffffff).toString(36);
  const b = Math.floor(random() * 0xffffffff).toString(36);
  return `t_${now().toString(36)}_${a}${b}`;
}

export class Telemetry {
  private storage: TelemetryStorage | null;
  private now: () => number;
  private ringSize: number;
  private fetchImpl: TelemetryFetch | null;
  private random: () => number;
  private buffer: TelemetryEvent[] = [];
  private endpointValue: string | null = null;
  private saveIdValue = '';
  private dayValue = 1;

  constructor(options: TelemetryOptions = {}) {
    this.storage = options.storage ?? null;
    this.now = options.now ?? (() => Date.now());
    this.ringSize = Math.max(1, options.ringSize ?? TELEMETRY_RING_SIZE);
    this.fetchImpl = options.fetch !== undefined ? options.fetch : defaultFetch();
    this.random = Math.random;
    this.endpointValue =
      options.endpoint !== undefined
        ? options.endpoint
        : this.read(TELEMETRY_ENDPOINT_KEY) || null;
    this.loadBuffer();
  }

  private read(key: string): string {
    if (!this.storage) return '';
    try {
      return this.storage.getItem(key) ?? '';
    } catch {
      return '';
    }
  }

  private write(key: string, value: string): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(key, value);
    } catch {
      // 存储配额或隐私模式：埋点丢失不影响游戏。
    }
  }

  private loadBuffer(): void {
    const raw = this.read(TELEMETRY_KEY);
    if (!raw) return;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      this.buffer = parsed.filter(isEvent).slice(-this.ringSize);
    } catch {
      this.buffer = [];
    }
  }

  private persist(): void {
    this.write(TELEMETRY_KEY, JSON.stringify(this.buffer));
  }

  get endpoint(): string | null {
    return this.endpointValue;
  }

  setEndpoint(endpoint: string | null): void {
    this.endpointValue = endpoint === null || endpoint === '' ? null : endpoint;
    if (this.storage) {
      try {
        if (this.endpointValue === null) this.storage.removeItem?.(TELEMETRY_ENDPOINT_KEY);
        else this.storage.setItem(TELEMETRY_ENDPOINT_KEY, this.endpointValue);
      } catch {
        // 同上：配置写失败不影响游戏。
      }
    }
  }

  /** 每个存档一个本地随机 ID；同 slot + seed 重进复用，换档换种子重新生成。 */
  bindSave(slot: number, seed: number): string {
    const key = `${slot}:${seed}`;
    const raw = this.read(TELEMETRY_ID_KEY);
    if (raw) {
      try {
        const record = JSON.parse(raw) as SaveIdRecord;
        if (record.key === key && typeof record.id === 'string' && record.id.length > 0) {
          this.saveIdValue = record.id;
          return record.id;
        }
      } catch {
        // 损坏的 ID 记录直接重建。
      }
    }
    const id = randomId(this.random, this.now);
    this.saveIdValue = id;
    this.write(TELEMETRY_ID_KEY, JSON.stringify({ key, id }));
    return id;
  }

  get saveId(): string {
    return this.saveIdValue;
  }

  get day(): number {
    return this.dayValue;
  }

  setDay(day: number): void {
    if (Number.isFinite(day)) this.dayValue = day;
  }

  count(): number {
    return this.buffer.length;
  }

  events(): TelemetryEvent[] {
    return this.buffer.map((event) => ({ ...event }));
  }

  exportJson(): string {
    return JSON.stringify(this.buffer);
  }

  clear(): void {
    this.buffer = [];
    this.persist();
  }

  track(name: TelemetryName, payload?: Record<string, unknown>): TelemetryEvent {
    const event: TelemetryEvent = {
      name,
      saveId: this.saveIdValue,
      day: this.dayValue,
      ts: this.now(),
      ...(payload ? { payload } : {}),
    };
    this.buffer.push(event);
    if (this.buffer.length > this.ringSize) {
      this.buffer.splice(0, this.buffer.length - this.ringSize);
    }
    this.persist();
    this.post(event);
    return event;
  }

  /** 同一存档只记一次的事件；已记录则返回 null。 */
  once(name: TelemetryName, payload?: Record<string, unknown>): TelemetryEvent | null {
    if (this.buffer.some((event) => event.name === name && event.saveId === this.saveIdValue)) {
      return null;
    }
    return this.track(name, payload);
  }

  private post(event: TelemetryEvent): void {
    if (!this.endpointValue || !this.fetchImpl) return;
    try {
      const pending = this.fetchImpl(this.endpointValue, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(event),
        keepalive: true,
      });
      if (pending && typeof (pending as Promise<unknown>).catch === 'function') {
        (pending as Promise<unknown>).catch(() => undefined);
      }
    } catch {
      // 上报失败静默丢弃，本地缓冲仍在。
    }
  }
}

function defaultFetch(): TelemetryFetch | null {
  if (typeof fetch !== 'function') return null;
  return (url, init) => fetch(url, init);
}

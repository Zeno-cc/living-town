export interface LogFields {
  level: 'info' | 'warn' | 'error';
  event: string;
  reqId?: string;
  npcId?: string;
  ms?: number;
  fallback?: boolean;
  reason?: string;
  status?: number;
}

const SECRET_KEY_RE = /(api[_-]?key|secret|token|password|authorization|session_secret)/i;

export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
      out[key] = SECRET_KEY_RE.test(key) ? '[redacted]' : redact(inner);
    }
    return out;
  }
  return value;
}

export interface Logger {
  write(fields: LogFields): void;
}

export function createLogger(sink: (line: string) => void = (line) => process.stdout.write(`${line}\n`)): Logger {
  return {
    write(fields: LogFields): void {
      const entry = redact({ ...fields, ts: new Date().toISOString() });
      sink(JSON.stringify(entry));
    },
  };
}

export const silentLogger: Logger = { write(): void {} };

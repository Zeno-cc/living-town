import { createHmac, createHash, timingSafeEqual } from 'node:crypto';

export interface TokenPayload {
  sub: string;
  exp: number;
}

export interface AuthResult {
  ok: boolean;
  payload?: TokenPayload;
  reason?: 'missing' | 'malformed' | 'signature' | 'expired';
}

export function ipHash(ip: string, salt: string): string {
  return createHash('sha256').update(`${salt}:${ip}`).digest('hex');
}

function b64url(buf: Buffer | string): string {
  return Buffer.from(buf).toString('base64url');
}

function sign(body: string, secret: string): Buffer {
  return createHmac('sha256', secret).update(body).digest();
}

export interface SignOptions {
  secret: string;
  ip: string;
  nowSeconds: number;
  ttlSeconds: number;
  salt?: string;
}

export function signToken(opts: SignOptions): { token: string; exp: number; sub: string } {
  const sub = ipHash(opts.ip, opts.salt ?? opts.secret);
  const exp = opts.nowSeconds + opts.ttlSeconds;
  const body = b64url(JSON.stringify({ sub, exp }));
  const sig = b64url(sign(body, opts.secret));
  return { token: `${body}.${sig}`, exp, sub };
}

export interface VerifyOptions {
  secret: string;
  nowSeconds: number;
}

export function verifyToken(token: string | undefined, opts: VerifyOptions): AuthResult {
  if (!token) return { ok: false, reason: 'missing' };
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, reason: 'malformed' };
  const [body, sig] = parts as [string, string];
  let provided: Buffer;
  try {
    provided = Buffer.from(sig, 'base64url');
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  const expected = sign(body, opts.secret);
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    return { ok: false, reason: 'signature' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    typeof (parsed as TokenPayload).sub !== 'string' ||
    typeof (parsed as TokenPayload).exp !== 'number' ||
    !Number.isFinite((parsed as TokenPayload).exp)
  ) {
    return { ok: false, reason: 'malformed' };
  }
  const payload = parsed as TokenPayload;
  if (payload.exp <= opts.nowSeconds) return { ok: false, reason: 'expired', payload };
  return { ok: true, payload };
}

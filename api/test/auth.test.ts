import { describe, expect, it } from 'vitest';
import { ipHash, signToken, verifyToken } from '../src/auth';

const secret = 'test-secret-with-enough-length';
const opts = { secret, nowSeconds: 1_700_000_000, ttlSeconds: 900 };

describe('token signing', () => {
  it('issues a token bound to the IP hash with a 15 minute expiry', () => {
    const issued = signToken({ ...opts, ip: '203.0.113.9' });
    expect(issued.exp).toBe(1_700_000_900);
    expect(issued.sub).toBe(ipHash('203.0.113.9', secret));

    const verified = verifyToken(issued.token, { secret, nowSeconds: 1_700_000_100 });
    expect(verified.ok).toBe(true);
    expect(verified.payload?.sub).toBe(issued.sub);
  });

  it('rejects a token whose signature is altered by one character', () => {
    const issued = signToken({ ...opts, ip: '203.0.113.9' });
    const [body, sig] = issued.token.split('.') as [string, string];
    const flipped = sig[0] === 'A' ? `B${sig.slice(1)}` : `A${sig.slice(1)}`;
    const verified = verifyToken(`${body}.${flipped}`, { secret, nowSeconds: 1_700_000_100 });
    expect(verified.ok).toBe(false);
    expect(verified.reason).toBe('signature');
  });

  it('rejects a token signed with another secret', () => {
    const issued = signToken({ ...opts, ip: '203.0.113.9' });
    const verified = verifyToken(issued.token, { secret: 'other-secret-0123456789', nowSeconds: 1_700_000_100 });
    expect(verified.ok).toBe(false);
  });

  it('rejects an expired token', () => {
    const issued = signToken({ ...opts, ip: '203.0.113.9' });
    const verified = verifyToken(issued.token, { secret, nowSeconds: 1_700_000_900 });
    expect(verified.ok).toBe(false);
    expect(verified.reason).toBe('expired');
  });

  it('rejects a missing or malformed token', () => {
    expect(verifyToken(undefined, { secret, nowSeconds: 1 }).reason).toBe('missing');
    expect(verifyToken('not-a-token', { secret, nowSeconds: 1 }).reason).toBe('malformed');
    expect(verifyToken('abc.def.ghi', { secret, nowSeconds: 1 }).reason).toBe('malformed');
  });

  it('binds the subject to the IP', () => {
    expect(ipHash('1.1.1.1', secret)).not.toBe(ipHash('1.1.1.2', secret));
  });
});

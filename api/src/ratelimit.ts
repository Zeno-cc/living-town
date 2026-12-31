export interface RateLimiter {
  hit(key: string): boolean;
  reset(): void;
}

export function createRateLimiter(windowMs: number, max: number, now: () => number = Date.now): RateLimiter {
  const buckets = new Map<string, { start: number; count: number }>();

  return {
    hit(key: string): boolean {
      const t = now();
      const bucket = buckets.get(key);
      if (!bucket || t - bucket.start >= windowMs) {
        buckets.set(key, { start: t, count: 1 });
        return true;
      }
      if (bucket.count >= max) return false;
      bucket.count += 1;
      return true;
    },
    reset(): void {
      buckets.clear();
    },
  };
}

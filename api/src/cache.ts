export interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export interface LruCache<T> {
  get(key: string): T | undefined;
  set(key: string, value: T): void;
  size(): number;
  stats(): { hits: number; misses: number };
}

export function createLruCache<T>(maxEntries: number, ttlMs: number, now: () => number = Date.now): LruCache<T> {
  const map = new Map<string, CacheEntry<T>>();
  let hits = 0;
  let misses = 0;

  return {
    get(key: string): T | undefined {
      const entry = map.get(key);
      if (!entry) {
        misses += 1;
        return undefined;
      }
      if (entry.expiresAt <= now()) {
        map.delete(key);
        misses += 1;
        return undefined;
      }
      map.delete(key);
      map.set(key, entry);
      hits += 1;
      return entry.value;
    },
    set(key: string, value: T): void {
      if (maxEntries <= 0) return;
      if (map.has(key)) map.delete(key);
      map.set(key, { value, expiresAt: now() + ttlMs });
      while (map.size > maxEntries) {
        const oldest = map.keys().next();
        if (oldest.done) break;
        map.delete(oldest.value);
      }
    },
    size(): number {
      return map.size;
    },
    stats() {
      return { hits, misses };
    },
  };
}

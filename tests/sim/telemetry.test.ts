import { describe, expect, it } from 'vitest';
import {
  TELEMETRY_ENDPOINT_KEY,
  TELEMETRY_ID_KEY,
  TELEMETRY_KEY,
  TELEMETRY_NAMES,
  TELEMETRY_RING_SIZE,
  Telemetry,
  type TelemetryFetch,
} from '../../src/sim/telemetry';

function memoryStorage(): {
  data: Map<string, string>;
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
} {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

const NOW = () => 1_700_000_000_000;

describe('Telemetry 事件与环形缓冲', () => {
  it('事件清单包含设计文档 §11.1 的 17 个事件', () => {
    expect(TELEMETRY_NAMES).toEqual([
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
    ]);
  });

  it('事件带 name / saveId / day / ts / payload', () => {
    const t = new Telemetry({ storage: memoryStorage(), now: NOW, fetch: null });
    t.bindSave(0, 42);
    t.setDay(3);
    const event = t.track('day_end', { gold: 120 });
    expect(event.name).toBe('day_end');
    expect(event.saveId).toBe(t.saveId);
    expect(event.day).toBe(3);
    expect(event.ts).toBe(NOW());
    expect(event.payload).toEqual({ gold: 120 });
    expect(t.track('quit').payload).toBeUndefined();
  });

  it('环形缓冲超过上限时丢弃最旧的事件', () => {
    const storage = memoryStorage();
    const t = new Telemetry({ storage, now: NOW, fetch: null, ringSize: 3 });
    t.bindSave(0, 1);
    for (let i = 0; i < 5; i += 1) t.track('npc_talk', { i });
    expect(t.count()).toBe(3);
    expect(t.events().map((e) => e.payload?.i)).toEqual([2, 3, 4]);
    expect(JSON.parse(storage.getItem(TELEMETRY_KEY) ?? '[]').length).toBe(3);
  });

  it('默认上限 500 条', () => {
    const t = new Telemetry({ now: NOW, fetch: null });
    t.bindSave(0, 1);
    for (let i = 0; i < 510; i += 1) t.track('npc_talk', { i });
    expect(t.count()).toBe(TELEMETRY_RING_SIZE);
    expect(t.events()[0]?.payload?.i).toBe(10);
  });

  it('重新构造时从 localStorage 恢复，坏数据忽略', () => {
    const storage = memoryStorage();
    const first = new Telemetry({ storage, now: NOW, fetch: null });
    first.bindSave(0, 1);
    first.track('session_start');
    const second = new Telemetry({ storage, now: NOW, fetch: null });
    expect(second.count()).toBe(1);
    expect(second.events()[0]?.name).toBe('session_start');

    storage.setItem(TELEMETRY_KEY, 'not json');
    expect(new Telemetry({ storage, now: NOW, fetch: null }).count()).toBe(0);
    storage.setItem(TELEMETRY_KEY, JSON.stringify([{ name: 'bogus' }, { name: 'quit', saveId: 'a', day: 1, ts: 2 }]));
    expect(new Telemetry({ storage, now: NOW, fetch: null }).events().length).toBe(1);
    storage.setItem(TELEMETRY_KEY, '{"a":1}');
    expect(new Telemetry({ storage, now: NOW, fetch: null }).count()).toBe(0);
  });

  it('once 同一存档只记一次，换存档后可再记', () => {
    const t = new Telemetry({ storage: memoryStorage(), now: NOW, fetch: null });
    t.bindSave(0, 42);
    expect(t.once('first_plant', { crop: 'parsnip' })).not.toBeNull();
    expect(t.once('first_plant', { crop: 'parsnip' })).toBeNull();
    expect(t.count()).toBe(1);
    t.bindSave(1, 42);
    expect(t.once('first_plant')).not.toBeNull();
    expect(t.count()).toBe(2);
  });

  it('exportJson 与 clear', () => {
    const t = new Telemetry({ storage: memoryStorage(), now: NOW, fetch: null });
    t.bindSave(0, 7);
    t.track('session_start');
    expect(JSON.parse(t.exportJson())).toHaveLength(1);
    t.clear();
    expect(t.count()).toBe(0);
    expect(t.exportJson()).toBe('[]');
  });
});

describe('Telemetry saveId 与存储', () => {
  it('saveId 为本地随机 ID，同 slot+seed 重进复用，换种子或换槽重新生成', () => {
    const storage = memoryStorage();
    const a = new Telemetry({ storage, now: NOW, fetch: null });
    const id = a.bindSave(0, 42);
    expect(id).toMatch(/^t_/);
    expect(JSON.parse(storage.getItem(TELEMETRY_ID_KEY) ?? '{}').key).toBe('0:42');

    const b = new Telemetry({ storage, now: NOW, fetch: null });
    expect(b.bindSave(0, 42)).toBe(id);
    expect(b.bindSave(0, 43)).not.toBe(id);
    expect(b.bindSave(2, 43)).not.toBe(id);
  });

  it('ID 记录损坏时重建', () => {
    const storage = memoryStorage();
    storage.setItem(TELEMETRY_ID_KEY, 'broken');
    const t = new Telemetry({ storage, now: NOW, fetch: null });
    expect(t.bindSave(0, 1)).toMatch(/^t_/);
  });

  it('无 storage 与存储抛错都不影响事件收集', () => {
    const bare = new Telemetry({ now: NOW, fetch: null });
    bare.bindSave(0, 1);
    bare.setEndpoint('/api/event');
    expect(bare.endpoint).toBe('/api/event');
    bare.track('session_start');
    expect(bare.count()).toBe(1);

    const hostile = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    const t = new Telemetry({ storage: hostile, now: NOW, fetch: null });
    t.bindSave(0, 1);
    t.setEndpoint('/api/event');
    t.setEndpoint(null);
    t.track('quit');
    expect(t.count()).toBe(1);
  });
});

describe('Telemetry POST /api/event', () => {
  it('配置 endpoint 后逐条 POST，options 可覆盖并写回 storage', () => {
    const storage = memoryStorage();
    const calls: { url: string; body: string }[] = [];
    const fetchImpl: TelemetryFetch = (url, init) => {
      calls.push({ url, body: init.body });
      return Promise.resolve({});
    };
    const t = new Telemetry({ storage, now: NOW, endpoint: '/api/event', fetch: fetchImpl });
    t.bindSave(0, 9);
    t.track('first_plant', { crop: 'parsnip' });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('/api/event');
    expect(JSON.parse(calls[0]?.body ?? '{}').name).toBe('first_plant');

    t.setEndpoint(null);
    expect(storage.getItem(TELEMETRY_ENDPOINT_KEY)).toBeNull();
    t.track('quit');
    expect(calls).toHaveLength(1);

    t.setEndpoint('/api/event');
    expect(storage.getItem(TELEMETRY_ENDPOINT_KEY)).toBe('/api/event');
    const restored = new Telemetry({ storage, now: NOW, fetch: fetchImpl });
    expect(restored.endpoint).toBe('/api/event');
  });

  it('上报失败静默丢弃，本地缓冲仍在', () => {
    const rejecting: TelemetryFetch = () => Promise.reject(new Error('offline'));
    const t = new Telemetry({ endpoint: '/api/event', fetch: rejecting, now: NOW });
    t.bindSave(0, 1);
    expect(t.track('llm_request', { kind: 'chat', ok: false }).name).toBe('llm_request');
    expect(t.count()).toBe(1);

    const throwing: TelemetryFetch = () => {
      throw new Error('sync');
    };
    const u = new Telemetry({ endpoint: '/api/event', fetch: throwing, now: NOW });
    u.bindSave(0, 1);
    expect(u.track('quit').name).toBe('quit');
    expect(u.count()).toBe(1);
  });
});

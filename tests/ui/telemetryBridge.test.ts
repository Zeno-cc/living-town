import { describe, expect, it } from 'vitest';
import type { ChatCallResult, ClientReply, LlmClientLike } from '../../src/ai/apiClient';
import { SimBridge, type StorageLike } from '../../src/ui/simBridge';
import type { TelemetryEvent } from '../../src/sim/telemetry';

function memoryStorage(): StorageLike & { data: Map<string, string> } {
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

function names(events: TelemetryEvent[]): string[] {
  return events.map((event) => event.name);
}

function makeBridge(seed = 42, storage: StorageLike | null = memoryStorage()): SimBridge {
  return SimBridge.createNew(() => 1_700_000_000_000, {
    seed,
    start: { x: 8, y: 52 },
    storage,
  });
}

describe('SimBridge 埋点接入', () => {
  it('session_start / session_end / quit 走同一 saveId', () => {
    const bridge = makeBridge();
    bridge.beginSession({ slot: 0 });
    bridge.endSession('pagehide');
    bridge.track('quit');
    const events = bridge.telemetryEvents();
    expect(names(events)).toEqual(['session_start', 'session_end', 'quit']);
    expect(new Set(events.map((e) => e.saveId)).size).toBe(1);
  });

  it('引导推进逐级记 tutorial_step，完成后记 done', () => {
    const bridge = makeBridge();
    bridge.markMoved();
    bridge.till(14, 47, 'soil');
    bridge.selectSeedSlot(0);
    bridge.plant(14, 47);
    bridge.waterIfPossible(14, 47);
    const steps = bridge
      .telemetryEvents()
      .filter((e) => e.name === 'tutorial_step')
      .map((e) => e.payload?.step);
    expect(steps).toEqual([1, 2, 3, 4, 'done']);
  });

  it('first_plant / first_harvest 每个存档只记一次', () => {
    const bridge = makeBridge();
    expect(bridge.till(14, 47, 'soil').ok).toBe(true);
    expect(bridge.plant(14, 47).ok).toBe(true);
    expect(bridge.plant(15, 47).ok).toBe(false);
    const tile = bridge.state.tiles[47 * 64 + 14];
    if (tile?.crop) {
      tile.crop.stage = 4;
      tile.crop.daysGrown = 3;
    }
    expect(bridge.harvest(14, 47).ok).toBe(true);
    bridge.addItem('parsnip', 1);
    expect(bridge.harvest(14, 47).ok).toBe(false);
    const events = bridge.telemetryEvents();
    expect(names(events).filter((n) => n === 'first_plant')).toHaveLength(1);
    expect(names(events).filter((n) => n === 'first_harvest')).toHaveLength(1);
  });

  it('空格路径播种记 first_plant，不误记 first_harvest', () => {
    const bridge = makeBridge();
    expect(bridge.spaceAction(14, 47, 'soil').ok).toBe(true);
    expect(bridge.selectSeedSlot(0).ok).toBe(true);
    expect(bridge.spaceAction(14, 47, undefined).ok).toBe(true);
    expect(names(bridge.telemetryEvents())).toContain('first_plant');
    expect(names(bridge.telemetryEvents())).not.toContain('first_harvest');

    const tile = bridge.state.tiles[47 * 64 + 14];
    if (tile?.crop) {
      tile.crop.stage = 4;
      tile.crop.daysGrown = 3;
    }
    expect(bridge.spaceAction(14, 47, undefined).ok).toBe(true);
    expect(names(bridge.telemetryEvents()).filter((n) => n === 'first_harvest')).toHaveLength(1);
  });

  it('day_end 在 sleep 与强制昏倒时都记录', () => {
    const bridge = makeBridge();
    bridge.sleep();
    bridge.state.minutes = 23 * 60 + 59;
    bridge.tick(10_000);
    const days = bridge
      .telemetryEvents()
      .filter((e) => e.name === 'day_end')
      .map((e) => e.payload?.day);
    expect(days).toEqual([2, 3]);
  });

  it('gift_sent / quest_accept / quest_done / rumor_received', () => {
    const bridge = makeBridge();
    bridge.addItem('parsnip', 3);
    expect(bridge.giveGift('alan', 'parsnip').ok).toBe(true);
    expect(bridge.acceptBoardQuest('board_1').ok).toBe(true);
    expect(bridge.turnInBoardQuest('board_1').ok).toBe(true);
    bridge.seedRumor({
      id: 'r_telemetry',
      subject: 'player',
      claim: '新来的农场主今天在柳岸出货',
      origin: 'observed',
      source: 'zhoutang',
      confidence: 0.9,
    });
    const events = bridge.telemetryEvents();
    expect(names(events)).toContain('gift_sent');
    expect(names(events)).toContain('quest_accept');
    expect(names(events)).toContain('quest_done');
    const rumor = events.find((e) => e.name === 'rumor_received');
    expect(rumor?.payload?.subject).toBe('player');
    expect(rumor?.payload?.source).toBe('zhoutang');
  });

  it('llm_request 记录调用与结果；未配置 LLM 时不记', async () => {
    const reply: ClientReply = {
      say: '你好。',
      intent: 'greet',
      affect: 'warm',
      remember: [],
      rumor: null,
      promise: null,
      defense: null,
    };
    const client: LlmClientLike = {
      configured: true,
      async chat(): Promise<ChatCallResult> {
        return { ok: true, reply };
      },
    };
    const withLlm = SimBridge.createNew(() => 1_700_000_000_000, {
      seed: 42,
      storage: memoryStorage(),
      llm: client,
    });
    await withLlm.freeTalk('alan', '你好');
    const llmEvent = withLlm.telemetryEvents().find((e) => e.name === 'llm_request');
    expect(llmEvent?.payload).toEqual({ kind: 'chat', ok: true });

    const plain = makeBridge();
    await plain.freeTalk('alan', '你好');
    expect(names(plain.telemetryEvents())).not.toContain('llm_request');
  });

  it('save_failed 在存储写入失败时记录', () => {
    const storage = memoryStorage();
    const bridge = makeBridge(42, storage);
    storage.setItem = () => {
      throw new Error('quota exceeded');
    };
    bridge.save();
    const failed = bridge.telemetryEvents().find((e) => e.name === 'save_failed');
    expect(failed?.payload?.message).toContain('quota');
  });

  it('埋点不写入存档字段，确定性哈希不受影响', () => {
    const a = makeBridge(77);
    const b = makeBridge(77);
    a.beginSession();
    a.track('npc_talk', { npcId: 'alan' });
    b.beginSession();
    b.track('npc_talk', { npcId: 'alan' });
    expect(JSON.stringify(a.state)).toBe(JSON.stringify(b.state));
  });

  it('换存档槽后 saveId 重新生成', () => {
    const bridge = makeBridge();
    const first = bridge.telemetry.saveId;
    const switched = bridge.switchSlot(1);
    expect(switched.ok).toBe(true);
    expect(bridge.telemetry.saveId).not.toBe(first);
  });
});

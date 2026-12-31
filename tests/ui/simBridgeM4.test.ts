import { describe, expect, it } from 'vitest';
import type { ChatCallResult, ClientChatRequest, ClientReply, LlmClientLike } from '../../src/ai/apiClient';
import { npcs } from '../../src/data';
import { SimBridge } from '../../src/ui/simBridge';

function makeBridge(seed = 42, llm?: LlmClientLike): SimBridge {
  return SimBridge.createNew(() => 1_700_000_000_000, {
    seed,
    start: { x: 8, y: 52 },
    ...(llm ? { llm } : {}),
  });
}

const NO_LLM: LlmClientLike = {
  configured: false,
  chat: async () => ({ ok: false, reason: 'unconfigured' }),
};

function reply(overrides: Partial<ClientReply> = {}): ClientReply {
  return {
    say: '嗯。',
    intent: 'greet',
    affect: 'neutral',
    remember: [],
    rumor: null,
    promise: null,
    defense: null,
    ...overrides,
  };
}

function fakeLlm(
  handler: (request: ClientChatRequest) => ChatCallResult,
): { client: LlmClientLike; requests: ClientChatRequest[] } {
  const requests: ClientChatRequest[] = [];
  return {
    requests,
    client: {
      configured: true,
      async chat(request: ClientChatRequest) {
        requests.push(request);
        return handler(request);
      },
    },
  };
}

function lastSaid(bridge: SimBridge, npcId: string) {
  const bank = bridge.memory()[npcId];
  return [...(bank?.eventLog ?? [])].reverse().find((event) => event.kind === 'player_said');
}

describe('玩家话语入史（#27）', () => {
  it('records purified free input as tainted player_said even without an LLM', async () => {
    const bridge = makeBridge(42, NO_LLM);
    await bridge.freeTalk('alan', '  我要\u200b搬走了  ');
    const said = lastSaid(bridge, 'alan');
    expect(said?.taint).toBe(true);
    expect(said?.importance).toBe(8);
    expect(said?.text).toBe('农场主说：我要搬走了');
    expect(bridge.townlogSeeds()).toHaveLength(0);
  });

  it('escalates into townlog.seeds in third person after two residents retell it', async () => {
    const bridge = makeBridge(42, NO_LLM);
    await bridge.freeTalk('alan', '我要搬走了');
    const said = lastSaid(bridge, 'alan')!;
    expect(said.text).toBe('农场主说：我要搬走了');

    expect(bridge.retellPlayerSpeech(said.id, 'suhe').ok).toBe(true);
    expect(bridge.townlogSeeds()).toHaveLength(0);
    expect(bridge.retellPlayerSpeech(said.id, 'zhoutang').ok).toBe(true);

    const seeds = bridge.townlogSeeds();
    expect(seeds).toHaveLength(1);
    expect(seeds[0]).toEqual({
      id: `said:${said.id}`,
      day: 1,
      subject: 'player',
      claim: '农场主说：我要搬走了',
      detail: {},
      confidence: 1,
      refs: [said.id],
    });
    expect(bridge.retellPlayerSpeech(said.id, 'laomai').ok).toBe(true);
    expect(bridge.townlogSeeds()).toHaveLength(1);
    expect(bridge.retellPlayerSpeech('nope', 'laomai').ok).toBe(false);
  });

  it('escalates on keyword hit at importance 8 and on public speech', async () => {
    const bridge = makeBridge(42, NO_LLM);
    await bridge.freeTalk('alan', '我把镇上的钱偷走了');
    const said = lastSaid(bridge, 'alan')!;
    expect(said.importance).toBe(8);
    expect(bridge.townlogSeeds().map((seed) => seed.id)).toContain(`said:${said.id}`);

    const open = makeBridge(43, NO_LLM);
    expect(open.publicSpeech('  我要搬走了 ').ok).toBe(true);
    expect(open.publicSpeech('   ').ok).toBe(false);
    expect(open.townlogSeeds()).toHaveLength(1);
    expect(open.townlogSeeds()[0].claim).toBe('农场主说：我要搬走了');
    for (const npc of npcs) {
      expect(open.memory()[npc.id]?.eventLog.some((event) => event.taint)).toBe(true);
    }
  });

  it('keeps tainted speech out of the system prompt and taints promises and defenses', async () => {
    const fake = fakeLlm(() => ({ ok: true, cacheHit: false, reply: reply() }));
    const bridge = makeBridge(44, fake.client);
    await bridge.freeTalk('alan', '我要搬走了');
    await bridge.freeTalk('alan', '我要搬走了，真的');

    expect(fake.requests).toHaveLength(2);
    expect(fake.requests[1].input).toBe('我要搬走了，真的');
    expect(fake.requests[1].compactState.persona).not.toContain('搬走');
    expect(fake.requests[1].compactState.memory).not.toContain('搬走');

    bridge.recordPromise('alan', { target_day: 2, item: 'potato', to_npc: 'alan' });
    const promise = lastSaid(bridge, 'alan')!;
    expect(promise.taint).toBe(true);
    expect(promise.text).toContain('答应');

    bridge.seedRumor({
      id: 'bad_player',
      subject: 'player',
      claim: '农场主偷了大家的地',
      valence: -1,
      origin: 'inferred',
      source: 'alan',
    });
    await bridge.defendWithText('alan', '我\u200b没偷');
    const defense = lastSaid(bridge, 'alan')!;
    expect(defense.taint).toBe(true);
    expect(defense.text).toBe('农场主说：我没偷');
  });
});

describe('居民自发事件（#28）', () => {
  function allNpcEventIds(bridge: SimBridge): string[] {
    const ids = new Set<string>();
    for (const bank of Object.values(bridge.memory())) {
      for (const event of bank.eventLog) {
        if (event.kind === 'npc_event') ids.add(event.id);
      }
    }
    return [...ids];
  }

  it('rolls seeded npc_event by day 40, pins it, queues a mention and shows it in dialogue', () => {
    const bridge = makeBridge(42);
    let found: { eventId: string; npcId: string; text: string } | null = null;
    for (let day = 2; day <= 40 && !found; day += 1) {
      const before = new Set(allNpcEventIds(bridge));
      bridge.sleep();
      for (const [npcId, bank] of Object.entries(bridge.memory())) {
        const fresh = bank.eventLog.find(
          (event) => event.kind === 'npc_event' && !before.has(event.id),
        );
        if (!fresh) continue;
        found = { eventId: fresh.id, npcId, text: fresh.text };
        expect(fresh.importance).toBe(9);
        expect(bank.pinned.some((event) => event.id === fresh.id)).toBe(true);
        expect(bank.pendingMention).toContain(fresh.id);
        break;
      }
    }
    expect(found).not.toBeNull();
    expect(bridge.state.day).toBeLessThanOrEqual(40);

    let line = '';
    for (let attempt = 0; attempt < 3; attempt += 1) {
      line = bridge.npcLine(found!.npcId, 'greet');
      if (line.includes(found!.text)) break;
    }
    expect(line).toContain(found!.text);
    expect(bridge.memory()[found!.npcId]?.pendingMention).not.toContain(found!.eventId);
    expect(bridge.npcLine(found!.npcId, 'greet')).not.toContain(found!.text);
  });

  it('writes dedupe flags for wedded pairs and never repeats a wedding', () => {
    const bridge = makeBridge(42);
    for (let i = 0; i < 110; i += 1) bridge.sleep();
    expect(bridge.state.day).toBe(111);
    const weddingFlags = Object.keys(bridge.state.flags).filter((key) =>
      key.startsWith('spontaneous:married:'),
    );
    const weddingEvents = new Set(
      Object.values(bridge.memory())
        .flatMap((bank) => bank.eventLog)
        .filter((event) => event.kind === 'npc_event' && event.text.includes('成亲'))
        .map((event) => event.text),
    );
    expect(weddingFlags.length).toBeGreaterThan(0);
    expect(weddingEvents.size).toBe(weddingFlags.length);
  });
});

import { describe, expect, it } from 'vitest';
import type { ChatCallResult, ClientChatRequest, ClientReply, LlmClientLike } from '../../src/ai/apiClient';
import { SimBridge } from '../../src/ui/simBridge';

function makeBridge(seed = 42, llm?: LlmClientLike): SimBridge {
  return SimBridge.createNew(() => 1_700_000_000_000, {
    seed,
    start: { x: 8, y: 52 },
    ...(llm ? { llm } : {}),
  });
}

function reply(overrides: Partial<ClientReply> = {}): ClientReply {
  return {
    say: '你好，农场主。',
    intent: 'greet',
    affect: 'warm',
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

const NO_LLM: LlmClientLike = { configured: false, chat: async () => ({ ok: false, reason: 'unconfigured' }) };

describe('M10 承诺接入', () => {
  it('records a template commitment and fulfills it for +2 hearts and a pinned memory', () => {
    const bridge = makeBridge();
    const result = bridge.makeTemplateCommitment('alan', 0);
    expect(result.ok).toBe(true);
    expect(bridge.pendingCommitments()).toHaveLength(1);
    const commitment = bridge.pendingCommitments()[0];
    expect(commitment.item).toBe('potato');
    expect(commitment.targetDay).toBe(2);
    expect(bridge.commitmentDueLine('alan')).toBeNull();
    bridge.state.day = 2;
    expect(bridge.commitmentDueLine('alan')).toBe('你说过今天给我一个土豆。');
    expect(bridge.fulfillCommitmentFor('alan').ok).toBe(false);
    bridge.addItem('potato', 1);
    const hearts = bridge.state.npcs.alan?.hearts ?? 0;
    const fulfilled = bridge.fulfillCommitmentFor('alan');
    expect(fulfilled.ok).toBe(true);
    expect(bridge.countItem('potato')).toBe(0);
    expect(bridge.state.npcs.alan.hearts).toBe(hearts + 2);
    expect(bridge.state.commitments[0].state).toBe('fulfilled');
    expect(bridge.memory().alan?.pinned.some((event) => event.text.includes('履行了承诺'))).toBe(true);
    expect(bridge.fulfillCommitmentFor('alan').ok).toBe(false);
  });

  it('breaks an overdue commitment on the next day roll with a heart penalty and an inferred rumor', () => {
    const bridge = makeBridge();
    bridge.makeTemplateCommitment('alan', 0);
    const hearts = bridge.state.npcs.alan?.hearts ?? 0;
    bridge.sleep();
    expect(bridge.state.day).toBe(2);
    expect(bridge.state.commitments[0].state).toBe('pending');
    bridge.sleep();
    expect(bridge.state.day).toBe(3);
    expect(bridge.state.commitments[0].state).toBe('broken');
    expect(bridge.state.npcs.alan.hearts).toBe(Math.max(0, hearts - 1));
    const rumor = bridge.rumors().find((entry) => entry.claim === '他说话不算数');
    expect(rumor?.subject).toBe('player');
    expect(rumor?.origin).toBe('inferred');
    expect(rumor?.source).toBe('alan');
  });

  it('rejects invalid promises and respects the promise cap', () => {
    const bridge = makeBridge();
    expect(bridge.recordPromise('alan', { target_day: 1, item: 'potato', to_npc: 'alan' }).ok).toBe(false);
    expect(bridge.recordPromise('alan', { target_day: 2, item: 'potato', to_npc: 'suhe' }).ok).toBe(false);
    expect(bridge.recordPromise('alan', { target_day: 2, item: 'potato', to_npc: 'alan' }).ok).toBe(true);
    expect(bridge.recordPromise('alan', { target_day: 3, item: 'potato', to_npc: 'alan' }).ok).toBe(true);
    expect(bridge.makeTemplateCommitment('alan', 9).ok).toBe(false);
    expect(bridge.templateCommitmentOptions()).toHaveLength(3);
    for (let i = 0; i < 6; i += 1) bridge.recordPromise('alan', { target_day: 4 + i, item: 'potato', to_npc: 'alan' });
    expect(bridge.commitments()).toHaveLength(8);
    expect(bridge.recordPromise('alan', { target_day: 20, item: 'potato', to_npc: 'alan' }).ok).toBe(false);
  });
});

describe('M11 辩解接入', () => {
  function seedBadRumor(bridge: SimBridge, confidence = 0.8, source = 'alan') {
    bridge.seedRumor({
      id: 'bad_player',
      subject: 'player',
      claim: '农场主偷了大家的地',
      valence: -1,
      origin: 'inferred',
      source,
      confidence,
    });
  }

  it('exposes defensible rumors and applies admit as a fact with +1 heart', async () => {
    const fake = fakeLlm(() => ({ ok: true, reply: reply({ defense: 'admit' }), cacheHit: false }));
    const bridge = makeBridge(42, fake.client);
    seedBadRumor(bridge);
    expect(bridge.canDefend('alan')).toBe(true);
    expect(bridge.defensibleRumor('alan')?.id).toBe('bad_player');
    const result = await bridge.defendWithText('alan', '是我做的');
    expect(result.ok).toBe(true);
    const record = bridge.state.rumors.find((entry) => entry.id === 'bad_player');
    expect(record?.confidence).toBe(1);
    expect(bridge.state.npcs.alan.hearts).toBe(1);
    expect(bridge.state.defense.log).toHaveLength(1);
    expect(bridge.state.defense.log[0].action).toBe('admit');
    expect(bridge.memory().alan?.pinned.some((event) => event.text.includes('承认了'))).toBe(true);
    expect(bridge.canDefend('alan')).toBe(false);
    expect(bridge.defend('alan', 'deny').ok).toBe(false);
    expect(fake.requests[0].kind).toBe('defense');
  });

  it('falls back to keyword classification without an LLM', async () => {
    const bridge = makeBridge(42, NO_LLM);
    seedBadRumor(bridge, 0.8, 'alan');
    await bridge.defendWithText('alan', '我没有，这不是我');
    expect(bridge.state.defense.log[0].action).toBe('deny');
    expect(bridge.llmUsed()).toBe(0);
  });

  it('shifts blame onto another resident and rejects an unknown npc', () => {
    const bridge = makeBridge(42);
    seedBadRumor(bridge, 0.8, 'alan');
    expect(bridge.canDefend('suhe')).toBe(false);
    expect(bridge.defend('suhe', 'deny').ok).toBe(false);
    bridge.defend('alan', 'shift_blame');
    expect(bridge.state.defense.log).toHaveLength(1);
    expect(bridge.state.defense.log[0].action).toBe('shift_blame');
    expect(bridge.rumors().some((entry) => entry.subject !== 'player' && entry.subject !== 'alan')).toBe(
      bridge.state.defense.log[0].success,
    );
  });

  it('ignores mild or non-player rumors', () => {
    const bridge = makeBridge(42);
    seedBadRumor(bridge, 0.4);
    expect(bridge.canDefend('alan')).toBe(false);
    bridge.seedRumor({
      id: 'good_player',
      subject: 'player',
      claim: '农场主送了花',
      valence: 1,
      origin: 'observed',
      source: 'alan',
      confidence: 0.9,
    });
    expect(bridge.defensibleRumor('alan')).toBeUndefined();
  });
});

describe('LLM 自由输入与配额', () => {
  it('uses templates by default without consuming quota', async () => {
    const bridge = makeBridge(42, NO_LLM);
    expect(bridge.llmConfigured()).toBe(false);
    expect(bridge.llmRemaining()).toBe(8);
    const result = await bridge.freeTalk('alan', '你好');
    expect(result.say.length).toBeGreaterThan(0);
    expect(bridge.llmUsed()).toBe(0);
    expect(bridge.llmRemaining()).toBe(8);
  });

  it('writes a promised commitment, rumor and memory back into the sim', async () => {
    const fake = fakeLlm(() => ({
      ok: true,
      cacheHit: false,
      reply: reply({
        say: '好，明天给我一个土豆。',
        remember: ['农场主答应送我土豆'],
        rumor: { subject: 'shisan', claim: '石三反对修桥', confidence: 0.6 },
        promise: { target_day: 2, item: 'potato', to_npc: 'alan' },
      }),
    }));
    const bridge = makeBridge(42, fake.client);
    const result = await bridge.freeTalk('alan', '明天给你一个土豆');
    expect(result.say).toContain('土豆');
    expect(bridge.commitments()).toHaveLength(1);
    expect(bridge.commitments()[0].item).toBe('potato');
    expect(bridge.rumors().some((entry) => entry.claim === '石三反对修桥')).toBe(true);
    expect(bridge.state.story.main.A.beats).toBe(1);
    expect(bridge.memory().alan?.eventLog.some((event) => event.text.includes('明天给你一个土豆'))).toBe(true);
    expect(bridge.llmUsed()).toBe(1);
    const sent = fake.requests[0];
    expect(sent.npcId).toBe('alan');
    expect(sent.input).toBe('明天给你一个土豆');
    expect(sent.compactState.world).toContain('春分镇');
    expect(sent.kind).toBeUndefined();
  });

  it('ignores an invalid promise and falls back on failure without throwing', async () => {
    const fake = fakeLlm(() => ({
      ok: true,
      cacheHit: false,
      reply: reply({ promise: { target_day: 1, item: 'potato', to_npc: 'alan' } }),
    }));
    const bridge = makeBridge(42, fake.client);
    await bridge.freeTalk('alan', '随便');
    expect(bridge.commitments()).toHaveLength(0);
    expect(bridge.llmUsed()).toBe(1);

    const failing: LlmClientLike = { configured: true, chat: async () => ({ ok: false, reason: 'timeout' }) };
    const fallbackBridge = makeBridge(42, failing);
    const result = await fallbackBridge.freeTalk('alan', '你好');
    expect(result.say.length).toBeGreaterThan(0);
    expect(fallbackBridge.llmUsed()).toBe(1);
  });

  it('caps free input at 8 calls per save per day and resets on the next day', async () => {
    const fake = fakeLlm(() => ({ ok: true, cacheHit: false, reply: reply() }));
    const bridge = makeBridge(43, fake.client);
    for (let i = 0; i < 8; i += 1) {
      await bridge.freeTalk('alan', `第${i}句`);
      expect(bridge.llmRemaining()).toBe(7 - i);
    }
    await bridge.freeTalk('alan', '第九句');
    expect(fake.requests).toHaveLength(8);
    expect(bridge.llmUsed()).toBe(8);
    expect(bridge.llmRemaining()).toBe(0);
    bridge.state.day = 2;
    expect(bridge.llmRemaining()).toBe(8);
  });

  it('sanitizes input before sending', async () => {
    const fake = fakeLlm(() => ({ ok: true, cacheHit: false, reply: reply() }));
    const bridge = makeBridge(44, fake.client);
    await bridge.freeTalk('alan', '  你\u200b好\u0000  啊  ');
    expect(fake.requests[0].input).toBe('你好 啊');
  });
});

describe('主线与短链接入 SimBridge', () => {
  it('walks main story A from askTown to resolution', () => {
    const bridge = makeBridge();
    const ask = bridge.askTown('alan');
    expect(ask.message).toContain('石三反对修桥');
    expect(bridge.state.story.main.A.beats).toBe(1);
    bridge.advanceStoryEvent({ type: 'night_secret', npcId: 'baizhi', day: 2 });
    bridge.advanceStoryEvent({ type: 'talk', npcId: 'shisan', day: 3 });
    expect(bridge.state.story.main.A.beats).toBe(3);
    expect(bridge.storyOffer('shisan')?.title).toContain('A 桥');
    const result = bridge.resolveStory('shisan', 0);
    expect(result.ok).toBe(true);
    expect(bridge.state.story.main.A.done).toBe(true);
    expect(bridge.storyRows().find((row) => row.id === 'A')?.done).toBe(true);
    expect(bridge.storySummary()).toContain('A:3/3✓');
    expect(bridge.pollStoryNote()).toContain('A 桥');
    expect(bridge.pollStoryNote()).toBeNull();
    expect(bridge.resolveStory('shisan', 0).ok).toBe(false);
  });

  it('walks main story D via two talks and the sell-land rumor', () => {
    const bridge = makeBridge();
    bridge.meetNpc('zhoutang');
    bridge.meetNpc('zhoutang');
    expect(bridge.state.story.main.D.beats).toBe(2);
    bridge.askTown('alan');
    expect(bridge.state.story.main.D.beats).toBe(3);
    expect(bridge.state.rumors.some((rumor) => rumor.claim.includes('卖地'))).toBe(true);
    expect(bridge.storyOffer('zhoutang')?.choices).toHaveLength(2);
    expect(bridge.resolveStory('zhoutang', 1).message).toContain('集市');
    expect(bridge.state.story.main.D.choice).toBe('当众谈个价钱');
  });

  it('completes a short chain through talk and gift, and shows a hint when idle', () => {
    const bridge = makeBridge();
    expect(bridge.askTown('alan').message.length).toBeGreaterThan(0);
    bridge.state.day = 4;
    bridge.meetNpc('suhe');
    expect(bridge.state.story.short.suhe.beats).toBe(1);
    bridge.addItem('parsnip', 1);
    bridge.giveGift('suhe', 'parsnip');
    expect(bridge.state.story.short.suhe.done).toBe(true);
    expect(bridge.storyRows().some((row) => row.id === 'suhe' && row.done)).toBe(true);
  });

  it('advances story via seeded rumors and board links', () => {
    const bridge = makeBridge();
    bridge.state.day = 3;
    bridge.seedRumor({
      id: 'r_bridge',
      subject: 'shisan',
      claim: '石三反对修桥',
      valence: -1,
      origin: 'observed',
      source: 'alan',
    });
    expect(bridge.state.story.main.A.beats).toBe(1);
    bridge.seedRumor({
      id: 'r_bridge2',
      subject: 'player',
      claim: '农场主要卖地',
      valence: -1,
      origin: 'inferred',
      source: 'alan',
    });
    expect(bridge.state.story.main.D.beats).toBe(0);
  });
});

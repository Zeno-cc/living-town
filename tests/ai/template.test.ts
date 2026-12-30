import { describe, expect, it } from 'vitest';
import { DIALOG_INTENTS, AFFECTS, strings } from '../../src/data';
import {
  MAX_CLAIM_LENGTH,
  MAX_REMEMBER_LENGTH,
  MAX_SAY_LENGTH,
  affectFromHearts,
  clip,
  fallbackReply,
  parseDialogueJson,
  templateReply,
} from '../../src/ai/template';
import type { TemplateInput } from '../../src/ai/template';

const npc = { id: 'zhoutang', name: '周棠', role: '杂货店老板' };

function input(overrides: Partial<TemplateInput> = {}): TemplateInput {
  return {
    npc,
    intent: 'greet',
    hearts: 5,
    playerName: '小满',
    context: { day: 3, place: '杂货店', item: '防风草', count: 2, gold: 80, price: 18 },
    ...overrides,
  };
}

describe('templateReply', () => {
  it('covers every intent in the design enum with a legal reply', () => {
    expect(DIALOG_INTENTS).toEqual([
      'greet',
      'inform',
      'ask',
      'refuse',
      'invite',
      'farewell',
      'shop',
      'quest',
      'idle',
    ]);
    for (const intent of DIALOG_INTENTS) {
      const reply = templateReply(input({ intent }));
      expect(reply.intent).toBe(intent);
      expect(reply.say.length).toBeGreaterThan(0);
      expect(reply.say.length).toBeLessThanOrEqual(MAX_SAY_LENGTH);
      expect(reply.say).not.toMatch(/\{\w+\}/);
      expect(reply.remember.length).toBeLessThanOrEqual(2);
      expect(reply.rumor).toBeNull();
    }
  });

  it('covers every affect for every intent', () => {
    for (const intent of DIALOG_INTENTS) {
      for (const affect of AFFECTS) {
        const reply = templateReply(input({ intent, affect }));
        expect(reply.affect).toBe(affect);
        expect(reply.say).not.toMatch(/\{\w+\}/);
      }
    }
  });

  it('derives affect from hearts when none is given', () => {
    expect(affectFromHearts(6)).toBe('warm');
    expect(affectFromHearts(3)).toBe('neutral');
    expect(affectFromHearts(2.9)).toBe('cold');
    expect(templateReply(input({ hearts: 8, intent: 'greet' })).affect).toBe('warm');
    expect(templateReply(input({ hearts: 0, intent: 'greet' })).affect).toBe('cold');
    expect(templateReply({ npc, intent: 'greet' }).affect).toBe('cold');
  });

  it('honours an explicit affect over hearts', () => {
    expect(templateReply(input({ affect: 'angry', hearts: 9 })).affect).toBe('angry');
  });

  it('is deterministic for the same npc, day, intent and affect', () => {
    const a = templateReply(input({ intent: 'shop' }));
    const b = templateReply(input({ intent: 'shop' }));
    expect(a).toEqual(b);
    const otherDay = templateReply(input({ intent: 'shop', context: { day: 4 } }));
    expect(otherDay.say).not.toBe(a.say);
  });

  it('fills placeholders with context and safe defaults', () => {
    const filled = templateReply(input({ intent: 'quest' }));
    expect(filled.say).toMatch(/防风草/);
    expect(filled.say).toMatch(/80|2/);
    const bare = templateReply({ npc, intent: 'shop', affect: 'neutral', context: { day: 1 } });
    expect(bare.say).not.toMatch(/\{\w+\}/);
    expect(templateReply({ npc, intent: 'invite', affect: 'warm' }).say).not.toMatch(/\{\w+\}/);
    const noPlayer = templateReply({ npc, intent: 'greet', affect: 'warm' });
    expect(noPlayer.say.length).toBeGreaterThan(0);
  });

  it('passes a rumor only on inform and clamps it to the schema limits', () => {
    const rumor = { subject: 'player', claim: 'x'.repeat(200), confidence: 5 };
    const inform = templateReply(input({ intent: 'inform', context: { rumor } }));
    expect(inform.rumor).toEqual({
      subject: 'player',
      claim: 'x'.repeat(MAX_CLAIM_LENGTH),
      confidence: 0.9,
    });
    const low = templateReply(
      input({ intent: 'inform', context: { rumor: { ...rumor, confidence: 0.01 } } }),
    );
    expect(low.rumor?.confidence).toBe(0.2);
    expect(templateReply(input({ intent: 'greet', context: { rumor } })).rumor).toBeNull();
  });

  it('carries at most one clipped memory line into remember', () => {
    const long = '记'.repeat(80);
    const reply = templateReply(input({ context: { memoryLine: long } }));
    expect(reply.remember).toHaveLength(1);
    expect(reply.remember[0]).toHaveLength(MAX_REMEMBER_LENGTH);
    expect(templateReply(input()).remember).toEqual([]);
  });

  it('clips an overlong line and falls back when a table has no variants', () => {
    expect(clip('abcdef', 3)).toBe('abc');
    expect(clip('abc', 3)).toBe('abc');
    const empty = { language: 'zh-CN', ui: {}, dialog: {} };
    const reply = templateReply(input({ intent: 'greet' }), empty);
    expect(reply.say).toBe('……');
    const partial = {
      language: 'zh-CN',
      ui: {},
      dialog: { greet: { neutral: ['你好，{player}'] } },
    };
    expect(templateReply(input({ intent: 'greet', affect: 'warm' }), partial).say).toBe(
      '你好，小满',
    );
  });

  it('matches the shipped strings table', () => {
    expect(strings.dialog.greet.neutral.length).toBeGreaterThan(0);
    expect(fallbackReply(input({ intent: 'farewell' }))).toEqual(
      templateReply(input({ intent: 'farewell' })),
    );
  });
});

describe('parseDialogueJson', () => {
  it('accepts a well formed reply and normalises it', () => {
    const raw = JSON.stringify({
      say: 'x'.repeat(200),
      intent: 'inform',
      affect: 'warm',
      remember: ['一', '二', '三'],
      rumor: { subject: 'player', claim: 'y'.repeat(80), confidence: 0.72 },
    });
    const parsed = parseDialogueJson(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.say).toHaveLength(MAX_SAY_LENGTH);
    expect(parsed?.remember).toEqual(['一', '二']);
    expect(parsed?.rumor).toEqual({
      subject: 'player',
      claim: 'y'.repeat(MAX_CLAIM_LENGTH),
      confidence: 0.72,
    });
  });

  it('accepts a null rumor and drops non-string remember entries', () => {
    const parsed = parseDialogueJson(
      JSON.stringify({ say: '好', intent: 'greet', affect: 'cold', remember: [1, '留着'], rumor: null }),
    );
    expect(parsed?.rumor).toBeNull();
    expect(parsed?.remember).toEqual(['留着']);
    const noRemember = parseDialogueJson(
      JSON.stringify({ say: '好', intent: 'idle', affect: 'neutral' }),
    );
    expect(noRemember?.remember).toEqual([]);
    expect(noRemember?.rumor).toBeNull();
  });

  it('returns null on every schema violation', () => {
    expect(parseDialogueJson('not json')).toBeNull();
    expect(parseDialogueJson('[]')).toBeNull();
    expect(parseDialogueJson(JSON.stringify({ intent: 'greet', affect: 'warm' }))).toBeNull();
    expect(
      parseDialogueJson(JSON.stringify({ say: 'x', intent: 'unknown', affect: 'warm' })),
    ).toBeNull();
    expect(
      parseDialogueJson(JSON.stringify({ say: 'x', intent: 'greet', affect: 'happy' })),
    ).toBeNull();
    expect(
      parseDialogueJson(JSON.stringify({ say: 'x', intent: 'greet', affect: 'warm', remember: 'x' })),
    ).toBeNull();
  });

  it('keeps a malformed rumor field null instead of failing the reply', () => {
    const bad = parseDialogueJson(
      JSON.stringify({ say: '好', intent: 'inform', affect: 'neutral', rumor: { subject: 1 } }),
    );
    expect(bad?.rumor).toBeNull();
    const badConfidence = parseDialogueJson(
      JSON.stringify({
        say: '好',
        intent: 'inform',
        affect: 'neutral',
        rumor: { subject: 'player', claim: 'c', confidence: 'high' },
      }),
    );
    expect(badConfidence?.rumor).toBeNull();
  });
});

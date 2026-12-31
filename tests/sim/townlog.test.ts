import { describe, expect, it } from 'vitest';
import {
  PLAYER_SPEECH_KEYWORDS,
  SPEECH_IMPORTANCE,
  SPEECH_MAX_LENGTH,
  SPEECH_RETELL_MIN,
  purifySpeech,
  shouldEscalateSpeech,
  speechEscalation,
  speechHitsKeyword,
  speechRetellers,
  speechSeedId,
  thirdPersonSpeech,
  toSpeechSeed,
} from '../../src/sim/townlog';
import { makeEvent, type WorldEvent } from '../../src/sim/npc';
import type { MemoryBankState, WorldEventState } from '../../src/sim/state';
import type { RumorSeed } from '../../src/sim/rumor';

function speechEvent(overrides: Partial<WorldEventState> = {}): WorldEventState {
  const event = makeEvent({
    seq: 1,
    day: 3,
    kind: 'player_said',
    actor: 'alan',
    subjects: ['player'],
    text: '农场主说：我要搬走了',
    taint: true,
  });
  return { ...event, ...overrides };
}

function bank(events: WorldEventState[]): MemoryBankState {
  return {
    episodic: events.slice(),
    pinned: [],
    reflections: [],
    chronicle: [],
    pendingMention: [],
    eventLog: events.slice(),
  };
}

describe('purifySpeech', () => {
  it('normalizes NFC, strips control, zero-width and bidi characters, collapses spaces', () => {
    expect(purifySpeech('  你\u200b好\u0000  啊  ')).toBe('你好 啊');
    expect(purifySpeech('a\u202eb\u2066c')).toBe('abc');
    expect(purifySpeech('e\u0301')).toBe('é');
  });

  it('truncates to 120 characters by default', () => {
    expect(SPEECH_MAX_LENGTH).toBe(120);
    expect(purifySpeech('字'.repeat(200))).toHaveLength(120);
    expect(purifySpeech('字'.repeat(200), 10)).toHaveLength(10);
    expect(purifySpeech('   ')).toBe('');
  });
});

describe('keywords and third person', () => {
  it('leaves ordinary speech alone and catches high-stakes keywords', () => {
    expect(speechHitsKeyword('我要搬走了')).toBe(false);
    expect(speechHitsKeyword('我把镇上的钱偷走了')).toBe(true);
    expect(PLAYER_SPEECH_KEYWORDS.length).toBeGreaterThan(0);
  });

  it('rewrites into third person and builds a seed with a stable id', () => {
    const event = speechEvent();
    expect(thirdPersonSpeech('我要搬走了')).toBe('农场主说：我要搬走了');
    expect(speechSeedId(event.id)).toBe(`said:${event.id}`);
    expect(toSpeechSeed(event)).toEqual({
      id: `said:${event.id}`,
      day: 3,
      subject: 'player',
      claim: '农场主说：我要搬走了',
      detail: {},
      confidence: 1,
      refs: [event.id],
    });
  });
});

describe('speech escalation', () => {
  it('escalates after two residents retell it', () => {
    const event = speechEvent();
    expect(SPEECH_RETELL_MIN).toBe(2);
    expect(speechRetellers({ alan: bank([event]) }, event)).toEqual([]);
    const one = { alan: bank([event]), suhe: bank([event]) };
    expect(speechRetellers(one, event)).toEqual(['suhe']);
    expect(speechEscalation(event, one).escalate).toBe(false);
    const two = { alan: bank([event]), suhe: bank([event]), zhoutang: bank([event]) };
    expect(speechRetellers(two, event)).toEqual(['suhe', 'zhoutang']);
    expect(speechEscalation(event, two)).toEqual({
      escalate: true,
      reason: 'retell',
      retellers: ['suhe', 'zhoutang'],
    });
  });

  it('escalates on public speech or a keyword at importance 8', () => {
    const plain = speechEvent();
    expect(speechEscalation(plain, {}, { isPublic: true }).reason).toBe('public');
    expect(speechEscalation(plain, {}).reason).toBeNull();
    const risky = speechEvent({ text: '农场主说：我偷了镇上的钱' });
    expect(SPEECH_IMPORTANCE).toBe(8);
    expect(speechEscalation(risky, {}).reason).toBe('keyword');
    expect(speechEscalation({ ...risky, importance: 7 }, {}).reason).toBeNull();
  });

  it('does not escalate a non-player_said event or an already seeded one', () => {
    const event: WorldEvent = { ...speechEvent(), kind: 'greet' };
    expect(shouldEscalateSpeech(event, {}, [], { isPublic: true })).toBe(false);
    const said = speechEvent();
    const seeds: RumorSeed[] = [toSpeechSeed(said as WorldEvent)];
    expect(shouldEscalateSpeech(said, {}, seeds, { isPublic: true })).toBe(false);
    expect(shouldEscalateSpeech(said, {}, [], { isPublic: true })).toBe(true);
  });
});

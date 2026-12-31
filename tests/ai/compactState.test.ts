import { describe, expect, it } from 'vitest';
import {
  COMPACT_BUDGET,
  buildCompactState,
  clipToTokens,
  estimateTokens,
  fitCompactState,
  totalTokens,
  type CompactStateInput,
} from '../../src/ai/compactState';

function input(overrides: Partial<CompactStateInput> = {}): CompactStateInput {
  return {
    day: 3,
    seasonName: '春',
    weatherName: '晴',
    npcName: '阿岚',
    npcRole: '邻居',
    traits: ['话少'],
    pinned: ['农场主种了防风草'],
    episodic: ['和农场主打过招呼'],
    reflections: [],
    chronicle: [],
    hearts: 4,
    trust: 0.4,
    relationTag: 'neutral',
    rumor: { claim: '桥要修了', confidence: 0.6, ttl: 2 },
    ...overrides,
  };
}

describe('compactState 组装', () => {
  it('estimates tokens conservatively for CJK and ASCII', () => {
    expect(estimateTokens('')).toBe(0);
    expect(estimateTokens('春分镇')).toBe(3);
    expect(estimateTokens('abcd')).toBe(1);
    expect(estimateTokens('ab')).toBe(1);
  });

  it('clips text to a token budget', () => {
    expect(clipToTokens('春分镇', 2)).toBe('春分');
    expect(clipToTokens('春分镇', 5)).toBe('春分镇');
    expect(clipToTokens('abcdefgh', 1)).toBe('abcd');
  });

  it('builds all five layers within their budgets', () => {
    const state = buildCompactState(input());
    expect(state.world).toContain('春分镇 第3天');
    expect(state.world).toContain('春');
    expect(state.persona).toContain('阿岚');
    expect(state.persona).toContain('性格：话少');
    expect(state.persona).toContain('最近记得：农场主种了防风草');
    expect(state.memory).toContain('经历：和农场主打过招呼');
    expect(state.relations).toContain('affinity 4');
    expect(state.rumor).toContain('桥要修了(0.6, 2跳)');
    expect(estimateTokens(state.world)).toBeLessThanOrEqual(COMPACT_BUDGET.world);
    expect(estimateTokens(state.persona)).toBeLessThanOrEqual(COMPACT_BUDGET.persona);
    expect(estimateTokens(state.memory)).toBeLessThanOrEqual(COMPACT_BUDGET.memory);
    expect(estimateTokens(state.relations)).toBeLessThanOrEqual(COMPACT_BUDGET.relations);
    expect(estimateTokens(state.rumor)).toBeLessThanOrEqual(COMPACT_BUDGET.rumor);
    expect(totalTokens(state)).toBeLessThanOrEqual(COMPACT_BUDGET.hard);
  });

  it('handles empty memories, reflections, chronicle, festival and no rumor', () => {
    const state = buildCompactState(
      input({
        pinned: [],
        episodic: [],
        reflections: ['他最近有点累'],
        chronicle: ['第 1 季，桥没修'],
        festival: '春分集市',
        rumor: null,
        traits: [],
      }),
    );
    expect(state.world).toContain('春分集市');
    expect(state.persona).not.toContain('性格');
    expect(state.persona).not.toContain('最近记得');
    expect(state.memory).toContain('反思');
    expect(state.memory).toContain('编年');
    expect(state.rumor).toBe('暂时没听说什么');
  });

  it('trims layers in order until under the hard cap', () => {
    const huge: ReturnType<typeof buildCompactState> = {
      world: '世'.repeat(200),
      persona: '人'.repeat(300),
      memory: '忆'.repeat(400),
      relations: '关'.repeat(100),
      rumor: '谣'.repeat(100),
    };
    const fitted = fitCompactState(huge, 500);
    expect(totalTokens(fitted)).toBeLessThanOrEqual(500);
    expect(fitted.rumor.length).toBeLessThan(huge.rumor.length);
    expect(fitted.world.length).toBeGreaterThan(0);
  });

  it('truncates oversized inputs through the layer budgets', () => {
    const state = buildCompactState(
      input({
        pinned: Array.from({ length: 5 }, () => '很长'.repeat(60)),
        episodic: Array.from({ length: 5 }, () => '经历'.repeat(60)),
        reflections: ['反思'.repeat(80), '再反思'.repeat(80)],
        chronicle: ['编年'.repeat(120)],
        rumor: { claim: ' rumor'.repeat(30), confidence: 0.5, ttl: 1 },
      }),
    );
    expect(estimateTokens(state.persona)).toBeLessThanOrEqual(COMPACT_BUDGET.persona);
    expect(estimateTokens(state.memory)).toBeLessThanOrEqual(COMPACT_BUDGET.memory);
    expect(estimateTokens(state.rumor)).toBeLessThanOrEqual(COMPACT_BUDGET.rumor);
    expect(totalTokens(state)).toBeLessThanOrEqual(COMPACT_BUDGET.hard);
  });
});

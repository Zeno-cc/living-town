import { describe, expect, it } from 'vitest';
import { createNewSave } from '../../src/sim/save';
import {
  DEFAULT_ACTION,
  NEWSPAPER_HEIGHT,
  NEWSPAPER_WIDTH,
  NO_RUMOR,
  SEALS,
  buildNewspaper,
  newspaperLines,
  newspaperShareText,
  sealFor,
  tomorrowLine,
} from '../../src/sim/newspaper';
import type { Rumor } from '../../src/sim/state';

function playerRumor(overrides: Partial<Rumor> = {}): Rumor {
  return {
    id: 'r1',
    subject: 'player',
    claim: '你把桥卖了',
    detail: {},
    valence: -1,
    confidence: 0.8,
    source: 'alan',
    ttl: 3,
    path: [],
    refs: [],
    ...overrides,
  };
}

describe('M16 daily newspaper', () => {
  it('draws a postcard-sized page with a state-driven seal', () => {
    expect(NEWSPAPER_WIDTH).toBe(480);
    expect(NEWSPAPER_HEIGHT).toBe(270);
    expect(sealFor(42, 3, { a: 1 })).toBe(sealFor(42, 3, { a: 1 }));
    expect(SEALS).toContain(sealFor(42, 3, {}));
    const seals = new Set<string>();
    for (let day = 1; day < 40; day += 1) seals.add(sealFor(42, day, {}));
    expect(seals.size).toBeGreaterThan(1);
  });

  it('composes title, action, rumor and tomorrow forecast', () => {
    const state = createNewSave(42, 0);
    state.day = 3;
    const page = buildNewspaper(state, { rumors: [playerRumor()], action: '农场主送了阿岚一份礼。' });
    expect(page.title).toBe('春 · 第 3 天 镇报');
    expect(page.action).toBe('农场主送了阿岚一份礼。');
    expect(page.rumor).toBe('镇上在传：你把桥卖了。');
    expect(page.tomorrow).toMatch(/^明天：[晴雨]/);
    expect(SEALS).toContain(page.seal);

    const blank = buildNewspaper(state, {});
    expect(blank.action).toBe(DEFAULT_ACTION);
    expect(blank.rumor).toBe(NO_RUMOR);

    const low = buildNewspaper(state, { rumors: [playerRumor({ confidence: 0.3 }), playerRumor({ id: 'r2', claim: '他种地厉害', valence: 1, confidence: 0.9 })] });
    expect(low.rumor).toBe('镇上在传：他种地厉害。');
  });

  it('announces festivals in the tomorrow line and renders all rows', () => {
    const state = createNewSave(42, 0);
    state.day = 6;
    expect(tomorrowLine(state)).toContain('春分集市');
    state.day = 34;
    expect(tomorrowLine(state)).toContain('夏至河灯');
    state.day = 62;
    expect(tomorrowLine(state)).toContain('秋分丰收宴');
    state.day = 90;
    expect(tomorrowLine(state)).toContain('冬至守夜');
    state.day = 10;
    expect(tomorrowLine(state)).toMatch(/^明天：[晴雨]。$/);

    const page = buildNewspaper(state, { rumors: [playerRumor()] });
    expect(newspaperLines(page).map((line) => line.role)).toEqual([
      'title',
      'action',
      'rumor',
      'tomorrow',
      'seal',
    ]);
    expect(newspaperShareText(page).split('\n')).toHaveLength(4);
  });
});

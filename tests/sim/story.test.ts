import { describe, expect, it } from 'vitest';
import { createNewSave } from '../../src/sim/save';
import {
  STORY_BEATS_PER_MAIN,
  STORY_BEATS_PER_SHORT,
  advanceStory,
  createStoryState,
  ensureStoryState,
  mainDoneCount,
  resolveStory,
  storyOfferFor,
  storyRows,
  storySummary,
  triggerMatches,
} from '../../src/sim/story';
import { MAIN_STORIES, SHORT_STORIES, mainStoryDef, shortStoryDef } from '../../src/sim/storyData';
import type { GameState, StoryId } from '../../src/sim/state';

function fresh(): GameState {
  return createNewSave(7, 1);
}

function advanceToBeats(state: GameState, storyId: StoryId, day = 5): void {
  const def = mainStoryDef(storyId);
  if (!def) throw new Error('missing story');
  advanceStory(state, { type: 'rumor', claim: def.beats[0].trigger.on === 'rumor' ? def.beats[0].trigger.claimContains : 'x', day });
  const beat2 = def.beats[1].trigger;
  if (beat2.on === 'night_secret') advanceStory(state, { type: 'night_secret', npcId: beat2.npcId, day });
  const beat3 = def.beats[2].trigger;
  if (beat3.on === 'talk') {
    advanceStory(state, { type: 'talk', npcId: beat3.npcId, day, region: beat3.region });
  }
}

describe('主线与短链数据表', () => {
  it('defines four main stories with three beats and eight short chains with two', () => {
    expect(MAIN_STORIES.map((story) => story.id)).toEqual(['A', 'B', 'C', 'D']);
    expect(MAIN_STORIES.every((story) => story.beats.length === STORY_BEATS_PER_MAIN)).toBe(true);
    expect(SHORT_STORIES).toHaveLength(8);
    expect(SHORT_STORIES.every((story) => story.beats.length === STORY_BEATS_PER_SHORT)).toBe(true);
    expect(createStoryState().notes).toEqual([]);
    expect(ensureStoryState(undefined).main.A.beats).toBe(0);
  });

  it('matches each trigger kind', () => {
    expect(triggerMatches({ on: 'rumor', claimContains: '修桥' }, { type: 'rumor', claim: '石三反对修桥', day: 1 })).toBe(true);
    expect(triggerMatches({ on: 'talk', npcId: 'alan', minDay: 4 }, { type: 'talk', npcId: 'alan', day: 3 })).toBe(false);
    expect(triggerMatches({ on: 'talk', npcId: 'achao', region: 'river' }, { type: 'talk', npcId: 'achao', day: 3, region: 'river' })).toBe(true);
    expect(triggerMatches({ on: 'night_secret', npcId: 'age' }, { type: 'night_secret', npcId: 'age', day: 2 })).toBe(true);
    expect(triggerMatches({ on: 'letter', minDay: 5 }, { type: 'letter', day: 5 })).toBe(true);
    expect(triggerMatches({ on: 'board_link' }, { type: 'board_link', day: 3 })).toBe(true);
    expect(triggerMatches({ on: 'festival', festival: 'autumn_feast' }, { type: 'festival', festival: 'autumn_feast', day: 63 })).toBe(true);
    expect(triggerMatches({ on: 'action', action: 'till' }, { type: 'action', action: 'till', day: 1 })).toBe(true);
    expect(triggerMatches({ on: 'story_resolve', npcId: 'achao' }, { type: 'story_resolve', npcId: 'achao', storyId: 'C', day: 4 })).toBe(true);
    expect(triggerMatches({ on: 'unknown' as never, npcId: 'x' } as never, { type: 'letter', day: 1 })).toBe(false);
  });
});

describe('主线推进与终局', () => {
  it('advances A through three beats and resolves at the resolved npc', () => {
    const state = fresh();
    const def = mainStoryDef('A');
    expect(def).toBeDefined();
    advanceStory(state, { type: 'rumor', claim: '石三反对修桥', day: 2 });
    expect(state.story.main.A.beats).toBe(1);
    advanceStory(state, { type: 'night_secret', npcId: 'baizhi', day: 3 });
    expect(state.story.main.A.beats).toBe(2);
    advanceStory(state, { type: 'talk', npcId: 'shisan', day: 4 });
    expect(state.story.main.A.beats).toBe(3);
    expect(storyOfferFor(state, 'shisan')?.storyId).toBe('A');
    expect(storyOfferFor(state, 'alan')).toBeNull();
    const progress = resolveStory(state, 'A', 0, 10);
    expect(progress[0].kind).toBe('main_ending');
    expect(state.story.main.A.done).toBe(true);
    expect(state.story.main.A.ending).toContain('石三');
    expect(state.story.main.A.endedDay).toBe(10);
    expect(resolveStory(state, 'A', 0, 10)).toEqual([]);
    expect(mainDoneCount(state)).toBe(1);
    expect(storySummary(state)).toContain('A:3/3✓');
  });

  it('resolves A and B at their festivals without an explicit choice', () => {
    const state = fresh();
    advanceToBeats(state, 'A', 60);
    advanceStory(state, { type: 'festival', festival: 'autumn_feast', day: 63 });
    expect(state.story.main.A.done).toBe(true);

    const b = fresh();
    advanceStory(b, { type: 'letter', day: 5 });
    advanceStory(b, { type: 'night_secret', npcId: 'linyan', day: 6 });
    advanceStory(b, { type: 'board_link', day: 7 });
    expect(b.story.main.B.beats).toBe(3);
    advanceStory(b, { type: 'festival', festival: 'winter_vigil', day: 91 });
    expect(b.story.main.B.done).toBe(true);
    expect(b.story.main.B.ending).toContain('阿歌');
  });

  it('offers two endings for C and applies the chosen text', () => {
    const state = fresh();
    advanceStory(state, { type: 'talk', npcId: 'laomai', day: 2 });
    advanceStory(state, { type: 'night_secret', npcId: 'age', day: 3 });
    advanceStory(state, { type: 'talk', npcId: 'achao', day: 4, region: 'river' });
    expect(state.story.main.C.beats).toBe(3);
    const offer = storyOfferFor(state, 'achao');
    expect(offer?.choices).toEqual(['替他修灯', '替他撒谎']);
    resolveStory(state, 'C', 1, 8);
    expect(state.story.main.C.choice).toBe('替他撒谎');
    expect(state.story.main.C.ending).toContain('隐瞒');
  });

  it('resolves D from the spring market festival', () => {
    const state = fresh();
    advanceStory(state, { type: 'talk', npcId: 'zhoutang', day: 2 });
    advanceStory(state, { type: 'talk', npcId: 'zhoutang', day: 3 });
    advanceStory(state, { type: 'rumor', claim: '农场主要卖地', day: 4 });
    expect(state.story.main.D.beats).toBe(3);
    advanceStory(state, { type: 'festival', festival: 'spring_market', day: 7 });
    expect(state.story.main.D.done).toBe(true);
  });

  it('does not advance beats before all three are done', () => {
    const state = fresh();
    const def = mainStoryDef('A');
    expect(def).toBeDefined();
    advanceStory(state, { type: 'festival', festival: 'autumn_feast', day: 63 });
    expect(state.story.main.A.done).toBe(false);
    expect(resolveStory(state, 'A', 0, 63)).toEqual([]);
    expect(resolveStory(state, 'Z' as StoryId, 0, 63)).toEqual([]);
  });

  it('clamps choice index into range', () => {
    const state = fresh();
    advanceStory(state, { type: 'talk', npcId: 'laomai', day: 2 });
    advanceStory(state, { type: 'night_secret', npcId: 'age', day: 3 });
    advanceStory(state, { type: 'talk', npcId: 'achao', day: 4, region: 'river' });
    resolveStory(state, 'C', 99, 8);
    expect(state.story.main.C.choice).toBe('替他撒谎');
  });
});

describe('短链进度', () => {
  it('completes a short chain in two beats and marks it done', () => {
    const state = fresh();
    const def = shortStoryDef('suhe');
    expect(def).toBeDefined();
    advanceStory(state, { type: 'talk', npcId: 'suhe', day: 3 });
    expect(state.story.short.suhe.beats).toBe(0);
    advanceStory(state, { type: 'talk', npcId: 'suhe', day: 4 });
    expect(state.story.short.suhe.beats).toBe(1);
    advanceStory(state, { type: 'action', action: 'gift', day: 4 });
    expect(state.story.short.suhe).toEqual({ beats: 2, done: true });
    advanceStory(state, { type: 'action', action: 'gift', day: 4 });
    expect(state.story.short.suhe.beats).toBe(2);
    expect(shortStoryDef('nobody')).toBeUndefined();
  });

  it('lists rows with hints for main and short stories', () => {
    const state = fresh();
    const rows = storyRows(state);
    expect(rows.filter((row) => row.kind === 'main')).toHaveLength(4);
    expect(rows.filter((row) => row.kind === 'short')).toHaveLength(8);
    expect(rows[0].progress).toBe('0/3');
    expect(rows[0].hint).toContain('流言');
    expect(rows[4].hint).toContain('阿岚');
  });
});

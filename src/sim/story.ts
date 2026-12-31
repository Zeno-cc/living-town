// 主线与短链状态机（设计文档 §6）：节拍只由纯函数推进，同种子同事件序列结果一致。
// 4 条主线各 3 个节拍 + 终局；8 条短链各 2 个节拍。

import {
  MAIN_STORIES,
  SHORT_STORIES,
  STORY_BEATS_PER_MAIN,
  STORY_BEATS_PER_SHORT,
  mainStoryDef,
  shortStoryDef,
  type MainStoryDef,
  type ShortStoryDef,
  type StoryTrigger,
} from './storyData';
import type { GameState, MainStoryState, ShortStoryState, StoryId, StoryState } from './state';

export type StoryEvent =
  | { type: 'rumor'; claim: string; day: number }
  | { type: 'talk'; npcId: string; day: number; region?: string }
  | { type: 'night_secret'; npcId: string; day: number }
  | { type: 'letter'; day: number }
  | { type: 'board_link'; day: number }
  | { type: 'festival'; festival: string; day: number }
  | { type: 'action'; action: string; day: number }
  | { type: 'story_resolve'; npcId: string; storyId: StoryId; choice?: number; day: number };

export type StoryProgressKind = 'main_beat' | 'main_ending' | 'short_beat' | 'short_done';

export interface StoryProgress {
  kind: StoryProgressKind;
  id: string;
  title: string;
  text: string;
  storyId?: StoryId;
  npcId?: string;
  beat?: number;
}

export function emptyMainStory(): MainStoryState {
  return { beats: 0, done: false, ending: '', choice: '', endedDay: 0 };
}

export function emptyShortStory(): ShortStoryState {
  return { beats: 0, done: false };
}

export function createStoryState(): StoryState {
  const main = {} as Record<StoryId, MainStoryState>;
  for (const def of MAIN_STORIES) main[def.id] = emptyMainStory();
  const short: Record<string, ShortStoryState> = {};
  for (const def of SHORT_STORIES) short[def.npcId] = emptyShortStory();
  return { main, short, notes: [] };
}

export function ensureStoryState(story: StoryState | undefined): StoryState {
  const base = story ?? createStoryState();
  for (const def of MAIN_STORIES) {
    if (!base.main[def.id]) base.main[def.id] = emptyMainStory();
  }
  for (const def of SHORT_STORIES) {
    if (!base.short[def.npcId]) base.short[def.npcId] = emptyShortStory();
  }
  if (!Array.isArray(base.notes)) base.notes = [];
  return base;
}

export function triggerMatches(trigger: StoryTrigger, event: StoryEvent): boolean {
  switch (trigger.on) {
    case 'rumor':
      return event.type === 'rumor' && event.claim.includes(trigger.claimContains);
    case 'talk':
      if (event.type !== 'talk' || event.npcId !== trigger.npcId) return false;
      if (trigger.minDay !== undefined && event.day < trigger.minDay) return false;
      if (trigger.region !== undefined && event.region !== trigger.region) return false;
      return true;
    case 'night_secret':
      return event.type === 'night_secret' && event.npcId === trigger.npcId;
    case 'letter':
      return event.type === 'letter' && (trigger.minDay === undefined || event.day >= trigger.minDay);
    case 'board_link':
      return event.type === 'board_link';
    case 'festival':
      return event.type === 'festival' && event.festival === trigger.festival;
    case 'action':
      return event.type === 'action' && event.action === trigger.action;
    case 'story_resolve':
      return event.type === 'story_resolve' && event.npcId === trigger.npcId;
    default:
      return false;
  }
}

function pushNote(state: StoryState, note: string): void {
  if (!state.notes.includes(note)) state.notes.push(note);
}

function advanceMain(
  state: StoryState,
  def: MainStoryDef,
  event: StoryEvent,
): StoryProgress[] {
  const progress: StoryProgress[] = [];
  const entry = state.main[def.id];
  if (!entry || entry.done) return progress;

  if (entry.beats < STORY_BEATS_PER_MAIN) {
    const beat = def.beats[entry.beats];
    if (beat && triggerMatches(beat.trigger, event)) {
      entry.beats += 1;
      const text = `【${def.id} ${def.title}】${entry.beats}/${STORY_BEATS_PER_MAIN} ${beat.title}`;
      pushNote(state, text);
      progress.push({
        kind: 'main_beat',
        id: beat.id,
        title: beat.title,
        text,
        storyId: def.id,
        beat: entry.beats,
      });
    }
    return progress;
  }

  const matched =
    triggerMatches(def.endingTrigger, event) ||
    (def.festival !== undefined && event.type === 'festival' && event.festival === def.festival) ||
    (event.type === 'story_resolve' && event.storyId === def.id);
  if (!matched) return progress;

  const choiceIndex =
    event.type === 'story_resolve' && typeof event.choice === 'number' ? event.choice : 0;
  const choiceText = def.ending.choices[choiceIndex] ?? '';
  const endingText = def.ending.texts[choiceIndex] ?? def.ending.texts[0] ?? def.ending.title;
  entry.done = true;
  entry.choice = choiceText;
  entry.ending = endingText;
  entry.endedDay = event.day;
  const text = `【${def.id} ${def.title}】结局：${endingText}`;
  pushNote(state, text);
  progress.push({
    kind: 'main_ending',
    id: `${def.id}_ending`,
    title: def.ending.title,
    text,
    storyId: def.id,
  });
  return progress;
}

function advanceShort(
  state: StoryState,
  def: ShortStoryDef,
  event: StoryEvent,
): StoryProgress[] {
  const progress: StoryProgress[] = [];
  const entry = state.short[def.npcId];
  if (!entry || entry.done) return progress;
  if (entry.beats >= STORY_BEATS_PER_SHORT) return progress;
  const beat = def.beats[entry.beats];
  if (!beat || !triggerMatches(beat.trigger, event)) return progress;
  entry.beats += 1;
  if (entry.beats >= STORY_BEATS_PER_SHORT) entry.done = true;
  const text = `【短链·${def.title}】${entry.beats}/${STORY_BEATS_PER_SHORT} ${beat.title}`;
  pushNote(state, text);
  progress.push({
    kind: entry.done ? 'short_done' : 'short_beat',
    id: beat.id,
    title: beat.title,
    text,
    npcId: def.npcId,
    beat: entry.beats,
  });
  return progress;
}

/** 推进一步主线/短链状态机；返回本次新触发的进度（用于提示与测试）。 */
export function advanceStory(state: GameState, event: StoryEvent): StoryProgress[] {
  const story = ensureStoryState(state.story);
  state.story = story;
  const progress: StoryProgress[] = [];
  for (const def of MAIN_STORIES) progress.push(...advanceMain(story, def, event));
  for (const def of SHORT_STORIES) progress.push(...advanceShort(story, def, event));
  return progress;
}

export interface StoryOffer {
  storyId: StoryId;
  title: string;
  choices: string[];
}

/** 该居民身上可以了结的主线（三拍齐了、还没走终局）。 */
export function storyOfferFor(state: GameState, npcId: string): StoryOffer | null {
  const story = ensureStoryState(state.story);
  for (const def of MAIN_STORIES) {
    const entry = story.main[def.id];
    if (!entry || entry.done) continue;
    if (entry.beats < STORY_BEATS_PER_MAIN) continue;
    if (def.resolveNpc !== npcId) continue;
    return { storyId: def.id, title: `${def.id} ${def.title}`, choices: def.ending.choices.slice() };
  }
  return null;
}

/** 玩家找当事人了结主线终局；choiceIndex 选结局变体，无变体时忽略。 */
export function resolveStory(
  state: GameState,
  storyId: StoryId,
  choiceIndex: number,
  day: number,
): StoryProgress[] {
  const def = mainStoryDef(storyId);
  if (!def) return [];
  const entry = ensureStoryState(state.story).main[storyId];
  if (!entry || entry.done || entry.beats < STORY_BEATS_PER_MAIN) return [];
  const choices = def.ending.choices;
  const choice = choices.length > 0 ? Math.max(0, Math.min(choices.length - 1, choiceIndex)) : 0;
  return advanceStory(state, {
    type: 'story_resolve',
    npcId: def.resolveNpc,
    storyId,
    choice,
    day,
  });
}

export interface StoryRow {
  kind: 'main' | 'short';
  id: string;
  title: string;
  progress: string;
  done: boolean;
  hint: string;
  ending: string;
}

/** 镇史/笔记面板的展示行：主线在前，短链在后，带下一步提示。 */
export function storyRows(state: GameState): StoryRow[] {
  const story = ensureStoryState(state.story);
  const rows: StoryRow[] = [];
  for (const def of MAIN_STORIES) {
    const entry = story.main[def.id];
    const beats = entry?.beats ?? 0;
    const done = entry?.done ?? false;
    const next = done ? def.ending : def.beats[Math.min(beats, def.beats.length - 1)];
    rows.push({
      kind: 'main',
      id: def.id,
      title: `${def.id} ${def.title}`,
      progress: `${beats}/${STORY_BEATS_PER_MAIN}`,
      done,
      hint: next ? next.hint : '',
      ending: entry?.ending ?? '',
    });
  }
  for (const def of SHORT_STORIES) {
    const entry = story.short[def.npcId];
    const beats = entry?.beats ?? 0;
    const done = entry?.done ?? false;
    const next = def.beats[Math.min(beats, def.beats.length - 1)];
    rows.push({
      kind: 'short',
      id: def.npcId,
      title: `短链·${def.title}`,
      progress: `${beats}/${STORY_BEATS_PER_SHORT}`,
      done,
      hint: done ? '已经说完了。' : next?.hint ?? '',
      ending: '',
    });
  }
  return rows;
}

export function mainDoneCount(state: GameState): number {
  const story = ensureStoryState(state.story);
  return MAIN_STORIES.filter((def) => story.main[def.id]?.done).length;
}

export function storySummary(state: GameState): string {
  const story = ensureStoryState(state.story);
  return MAIN_STORIES.map((def) => {
    const entry = story.main[def.id];
    return `${def.id}:${entry?.beats ?? 0}/${STORY_BEATS_PER_MAIN}${entry?.done ? '✓' : ''}`;
  }).join(',');
}

export type { MainStoryDef, ShortStoryDef };
export { STORY_BEATS_PER_MAIN, STORY_BEATS_PER_SHORT };

// M16 每日镇报（设计文档 §4.1 M16）：
// 每天睡觉后生成 480×270 PNG：标题（季节 + 日期）、一条玩家行为、一条关于玩家的流言、
// 一条明日预告、一枚随机印章。文字全模板化，印章由 sim 状态决定。

import { SEASON_NAMES, seasonOfDay } from './constants';
import { fnv1a32 } from './rng';
import { weatherForDay, WEATHER_NAMES } from './weather';
import { festivalOfDay } from './festival';
import type { GameState, Newspaper, Rumor } from './state';

export const NEWSPAPER_WIDTH = 480;
export const NEWSPAPER_HEIGHT = 270;

export const SEALS = [
  '春分镇印',
  '镇长闻远',
  '风调雨顺',
  '镇史馆藏',
  '赶集大吉',
  '冬藏',
] as const;

export const DEFAULT_ACTION = '农场主在镇上走了一天。';
export const NO_RUMOR = '镇上还没人议论你。';

export function sealFor(seed: number, day: number, flags: Record<string, number>): string {
  const stamp = Object.keys(flags)
    .sort()
    .map((key) => `${key}=${flags[key]}`)
    .join(',');
  const hash = fnv1a32(`${seed}|${day}|${stamp}`);
  return SEALS[hash % SEALS.length];
}

export interface NewspaperInput {
  action?: string;
  rumors?: readonly Rumor[];
  flags?: Record<string, number>;
}

function topPlayerRumor(rumors: readonly Rumor[] | undefined): Rumor | undefined {
  if (!rumors || rumors.length === 0) return undefined;
  return rumors
    .filter((rumor) => rumor.subject === 'player')
    .slice()
    .sort((a, b) => b.confidence - a.confidence || (a.id < b.id ? -1 : 1))[0];
}

export function tomorrowLine(state: GameState): string {
  const next = state.day + 1;
  const weather = WEATHER_NAMES[weatherForDay(state.seed, next)];
  const festival = festivalOfDay(next);
  if (festival) return `明天：${weather}，${festivalName(festival)}。`;
  return `明天：${weather}。`;
}

function festivalName(id: string): string {
  switch (id) {
    case 'spring_market':
      return '春分集市';
    case 'summer_lantern':
      return '夏至河灯';
    case 'autumn_feast':
      return '秋分丰收宴';
    default:
      return '冬至守夜';
  }
}

export function buildNewspaper(state: GameState, input: NewspaperInput = {}): Newspaper {
  const rumor = topPlayerRumor(input.rumors);
  return {
    day: state.day,
    title: `${SEASON_NAMES[seasonOfDay(state.day)]} · 第 ${state.day} 天 镇报`,
    action: input.action ?? DEFAULT_ACTION,
    rumor: rumor ? `镇上在传：${rumor.claim}。` : NO_RUMOR,
    tomorrow: tomorrowLine(state),
    seal: sealFor(state.seed, state.day, input.flags ?? state.flags),
  };
}

export interface NewspaperLine {
  role: 'title' | 'action' | 'rumor' | 'tomorrow' | 'seal';
  text: string;
}

export function newspaperLines(newspaper: Newspaper): NewspaperLine[] {
  return [
    { role: 'title', text: newspaper.title },
    { role: 'action', text: newspaper.action },
    { role: 'rumor', text: newspaper.rumor },
    { role: 'tomorrow', text: newspaper.tomorrow },
    { role: 'seal', text: newspaper.seal },
  ];
}

/** 分享卡上四行正文（不含印章）。 */
export function newspaperShareText(newspaper: Newspaper): string {
  return [newspaper.title, newspaper.action, newspaper.rumor, newspaper.tomorrow].join('\n');
}

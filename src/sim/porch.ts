// M17 第一夜门廊访客（设计文档 §4.1 M17、§5.2）：
// 第 1 天 23:00，流浪诗人阿歌坐在台阶上。
// 「听」：讲一条 confidence 0.6 的流言（设定上就是错的），送 1 个「旧乐谱」，进入 M02 前置教学；
// 「不听」：留下一张纸片，上面是 M14 里他自己的三音动机。
// 若玩家 23:00 前已睡，则第 2 天 06:00 在信箱发现纸片。

import type { GameState, PorchState } from './state';

export const PORCH_DAY = 1;
export const PORCH_MINUTES = 23 * 60;
export const PORCH_VISITOR = 'age';
export const PORCH_RUMOR_CONFIDENCE = 0.6;
export const PORCH_CLAIM = '新来的农场主运气好';
export const PORCH_ITEM = 'old_score';
export const PORCH_ITEM_NAME = '旧乐谱';
export const BOARD_TUTORIAL_FLAG = 'board_tutorial';

export type PorchChoice = 'listen' | 'ignore' | 'slept';

export function createPorch(): PorchState {
  return { resolved: false, choice: null, slip: false, knocked: false };
}

/** 第 1 天 23:00 之后、还没人应门：阿歌在门廊上。 */
export function porchActive(state: GameState): boolean {
  return (
    state.day === PORCH_DAY &&
    state.minutes >= PORCH_MINUTES &&
    !state.porch.resolved &&
    !state.porch.knocked
  );
}

export function knockPorch(state: GameState): boolean {
  if (!porchActive(state)) return false;
  state.porch.knocked = true;
  return true;
}

export const PORCH_LISTEN_LINE = '镇上都在说新来的农场主运气好。';
export const PORCH_IGNORE_LINE = '门外安静了一会儿，然后是一阵脚步声。';
export const PORCH_SLEPT_LINE = '信箱里有一张纸条，画着三个音。';

export interface PorchOutcome {
  ok: boolean;
  choice: PorchChoice;
  message: string;
}

/** 玩家应门：听 / 不听。 */
export function resolvePorch(state: GameState, choice: 'listen' | 'ignore'): PorchOutcome {
  if (state.porch.resolved) {
    return { ok: false, choice: state.porch.choice ?? 'ignore', message: '门廊已经空了。' };
  }
  if (state.day !== PORCH_DAY || state.minutes < PORCH_MINUTES) {
    return { ok: false, choice, message: '现在没人敲门。' };
  }
  state.porch.resolved = true;
  state.porch.knocked = true;
  state.porch.choice = choice;
  if (choice === 'listen') {
    state.flags[BOARD_TUTORIAL_FLAG] = 1;
    return { ok: true, choice, message: PORCH_LISTEN_LINE };
  }
  state.porch.slip = true;
  return { ok: true, choice, message: PORCH_IGNORE_LINE };
}

/** 23:00 前已睡：第 2 天早上在信箱发现纸片。 */
export function settlePorchSleep(state: GameState): boolean {
  if (state.porch.resolved) return false;
  if (state.day !== PORCH_DAY + 1) return false;
  state.porch.resolved = true;
  state.porch.choice = 'slept';
  state.porch.slip = true;
  state.porch.knocked = true;
  return true;
}

export function porchSlipAvailable(state: GameState): boolean {
  return state.porch.slip;
}

/** 纸片内容：阿歌自己的三音动机。 */
export function slipNotes(motif: readonly number[]): number[] {
  return motif.slice(0, 3);
}

export function slipText(notes: readonly number[]): string {
  const marks = notes.map((note) => (note < 0 ? '♭' : '')).join('');
  return `纸片上画着三个音：${notes.map((n) => Math.abs(n)).join(' ')}${marks ? `（${marks}）` : ''}`;
}

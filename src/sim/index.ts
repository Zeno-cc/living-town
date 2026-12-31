// sim 内核聚合：Sim 接口实现（advance / snapshot / 状态哈希）。

import { advanceMinutes, endDay, seasonOf, weekOf, type DayReport } from './clock';
import { stateHash } from './save';
import type { GameState, Sim, SimSnapshot } from './state';

export interface SimKernel extends Sim {
  readonly lastReport: DayReport | null;
  sleep(): DayReport;
  season(): number;
  week(): number;
}

export function createSim(state: GameState): SimKernel {
  let lastReport: DayReport | null = null;
  return {
    state,
    get lastReport() {
      return lastReport;
    },
    advance(minutes: number): void {
      const reports = advanceMinutes(state, minutes);
      if (reports.length > 0) lastReport = reports[reports.length - 1];
    },
    sleep(): DayReport {
      lastReport = endDay(state, { collapsed: false });
      return lastReport;
    },
    season(): number {
      return seasonOf(state);
    },
    week(): number {
      return weekOf(state);
    },
    snapshot(): SimSnapshot {
      return { day: state.day, minutes: state.minutes, stateHash: stateHash(state) };
    },
  };
}

export * from './state';
export * from './constants';
export * from './rng';
export * from './clock';
export * from './farming';
export * from './inventory';
export * from './energy';
export * from './economy';
export * from './weather';
export * from './pricing';
export * from './festival';
export * from './regions';
export * from './traits';
export * from './gather';
export * from './night';
export * from './lights';
export * from './fund';
export * from './rituals';
export * from './gramophone';
export * from './chronicle';
export * from './witness';
export * from './board';
export * from './letters';
export * from './reputation';
export * from './offline';
export * from './newspaper';
export * from './porch';
export * from './commitments';
export * from './defense';
export * from './townlog';
export * from './spontaneous';
export * from './story';
export * from './storyData';

import { describe, expect, it } from 'vitest';
import { DAY_START_MINUTES, STARTING_GOLD } from '../../src/sim/constants';
import { createSim } from '../../src/sim/index';
import { createNewSave, stateHash } from '../../src/sim/save';
import { plant, till, water } from '../../src/sim/farming';
import { shipItem } from '../../src/sim/economy';
import { sellPriceFor } from '../../src/sim/pricing';
import type { GameState } from '../../src/sim/state';

function fresh(seed = 99): GameState {
  return createNewSave(seed, 1);
}

function idleSim(): GameState {
  const state = fresh();
  state.minutes = 10 * 60;
  return state;
}

describe('createSim', () => {
  it('snapshots day, minutes and a stable state hash', () => {
    const state = fresh();
    const sim = createSim(state);
    const snap = sim.snapshot();
    expect(snap.day).toBe(1);
    expect(snap.minutes).toBe(DAY_START_MINUTES);
    expect(snap.stateHash).toBe(stateHash(state));
    expect(sim.snapshot()).toEqual(snap);
  });

  it('advances minutes and records the last day report', () => {
    const state = fresh();
    const sim = createSim(state);
    expect(sim.lastReport).toBeNull();
    sim.advance(30);
    expect(sim.lastReport).toBeNull();
    expect(sim.snapshot().minutes).toBe(DAY_START_MINUTES + 30);
    sim.advance(18 * 60);
    expect(sim.lastReport?.day).toBe(2);
    expect(sim.lastReport?.collapsed).toBe(true);
    expect(sim.state.day).toBe(2);
  });

  it('sleeps explicitly without the collapse penalty', () => {
    const state = idleSim();
    const sim = createSim(state);
    const report = sim.sleep();
    expect(report.collapsed).toBe(false);
    expect(report.day).toBe(2);
    expect(state.gold).toBe(STARTING_GOLD);
    expect(sim.lastReport).toBe(report);
  });

  it('exposes season and week numbers', () => {
    const state = fresh();
    const sim = createSim(state);
    expect(sim.season()).toBe(0);
    expect(sim.week()).toBe(1);
    state.day = 64;
    expect(sim.season()).toBe(2);
    expect(sim.week()).toBe(10);
  });

  it('runs the day-1 parsnip loop and pays out 60 gold the next morning', () => {
    const state = fresh();
    state.minutes = 9 * 60;
    for (const tile of [0, 1, 2]) {
      expect(till(state, tile)).toBe(true);
      expect(plant(state, tile, 'parsnip')).toBe(true);
      expect(water(state, tile)).toBe(true);
    }
    const sim = createSim(state);
    for (let day = 0; day < 3; day += 1) {
      for (const tile of [0, 1, 2]) state.tiles[tile].watered = true;
      sim.sleep();
    }
    expect(state.tiles[0].crop?.stage).toBe(4);
    expect(state.tiles[0].crop?.daysGrown).toBe(3);
    state.tiles[0].crop = undefined;
    state.tiles[1].crop = undefined;
    state.tiles[2].crop = undefined;
    state.inventory.push({ item: 'parsnip', count: 3 });
    const unit = sellPriceFor(state, 'parsnip') as number;
    expect(shipItem(state, 'parsnip', 3)).toBe(true);
    sim.sleep();
    expect(state.gold).toBe(STARTING_GOLD + unit * 3);
  });

  it('is deterministic for the same seed and input sequence', () => {
    const run = (): string => {
      const state = fresh(2024);
      const sim = createSim(state);
      state.minutes = 8 * 60;
      till(state, 40);
      plant(state, 40, 'parsnip');
      water(state, 40);
      sim.advance(10 * 60);
      sim.advance(3 * 60);
      return sim.snapshot().stateHash;
    };
    expect(run()).toBe(run());
  });

  it('produces different hashes after different inputs', () => {
    const a = createSim(fresh(2024));
    const b = createSim(fresh(2024));
    a.state.minutes = 7 * 60;
    a.advance(10);
    b.state.minutes = 7 * 60;
    b.advance(11);
    expect(a.snapshot().stateHash).not.toBe(b.snapshot().stateHash);
  });
});

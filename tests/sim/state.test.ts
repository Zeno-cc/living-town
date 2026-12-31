import { describe, expect, it } from 'vitest';
import type {
  Facing,
  GameState,
  NpcState,
  QuestState,
  Rumor,
  SaveV2,
  Sim,
  SimSnapshot,
  TileState,
} from '../../src/sim/state';

describe('state types', () => {
  it('exposes a SaveV2 shape usable as GameState', () => {
    const facing: Facing = 'down';
    const tile: TileState = {
      kind: 'soil',
      tilled: true,
      watered: false,
      crop: { crop: 'parsnip', stage: 0, daysGrown: 0 },
    };
    const npc: NpcState = { id: 'alan', x: 1, y: 2, facing, hearts: 0 };
    const rumor: Rumor = {
      id: 'r1',
      subject: 'player',
      claim: 'claim',
      detail: {},
      valence: 0,
      confidence: 0.9,
      source: 'observed',
      ttl: 3,
      path: [],
      refs: [],
    };
    const quest: QuestState = { id: 'q1', state: 'active' };
    const snapshot: SimSnapshot = { day: 1, minutes: 360, stateHash: '00000000' };
    const state: SaveV2 = {
      version: 2,
      seed: 1,
      day: 1,
      minutes: 360,
      gold: 0,
      energy: 100,
      player: { x: 0, y: 0, facing },
      tiles: { 0: tile },
      inventory: [{ item: 'parsnip_seed', count: 1 }],
      flags: { flag: 1 },
      npcs: { alan: npc },
      rumors: [rumor],
      quests: [quest],
      lights: {},
      fund: { donations: {}, built: [] },
      records: [],
      savedAt: 0,
      checksum: '00000000',
    };
    const gameState: GameState = state;
    const sim: Sim = {
      state: gameState,
      advance() {},
      snapshot: () => snapshot,
    };
    expect(sim.snapshot().day).toBe(1);
    expect(sim.state.tiles[0]?.crop?.crop).toBe('parsnip');
  });
});

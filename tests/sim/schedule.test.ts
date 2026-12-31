import { describe, expect, it } from 'vitest';
import { DAY_END_MINUTES, DAY_START_MINUTES } from '../../src/sim/constants';
import {
  createScheduleRunner,
  dayOfWeek,
  findNpcSchedule,
  nodeIndexAt,
  nodesForDay,
  overlayNode,
  resolvePosition,
  validateScheduleNodes,
} from '../../src/sim/schedule';
import type { ScheduleNode, ScheduleTable } from '../../src/sim/schedule';
import { schedules } from '../../src/data';

function node(partial: Partial<ScheduleNode>): ScheduleNode {
  return {
    from: DAY_START_MINUTES,
    to: DAY_END_MINUTES,
    state: 'idle',
    place: '广场',
    x: 1,
    y: 1,
    ...partial,
  };
}

describe('dayOfWeek', () => {
  it('maps day 1..7 onto 1..7 and wraps', () => {
    expect(dayOfWeek(1)).toBe(1);
    expect(dayOfWeek(7)).toBe(7);
    expect(dayOfWeek(8)).toBe(1);
    expect(dayOfWeek(28)).toBe(7);
  });
});

describe('validateScheduleNodes', () => {
  it('accepts a contiguous day', () => {
    const nodes = [
      node({ from: 360, to: 720, state: 'work' }),
      node({ from: 720, to: 1440, state: 'sleep' }),
    ];
    expect(validateScheduleNodes(nodes)).toEqual([]);
  });

  it('reports empty, uncovered, overlapping, inverted and nameless nodes', () => {
    expect(validateScheduleNodes([])).toEqual(['schedule needs at least one node']);
    expect(validateScheduleNodes([node({ from: 400, to: 1440 })]).join()).toMatch(
      /first node must start at 360/,
    );
    expect(validateScheduleNodes([node({ from: 360, to: 1439 })]).join()).toMatch(
      /last node must end at 1440/,
    );
    expect(
      validateScheduleNodes([node({ from: 360, to: 600 }), node({ from: 600, to: 550 })]).join(),
    ).toMatch(/from < to/);
    expect(
      validateScheduleNodes([node({ from: 360, to: 600 }), node({ from: 610, to: 1440 })]).join(),
    ).toMatch(/previous ends at 600/);
    expect(validateScheduleNodes([node({ from: 360, to: 1440, x: Infinity })]).join()).toMatch(
      /non-finite position/,
    );
    expect(validateScheduleNodes([node({ from: 360, to: 1440, place: '' })]).join()).toMatch(
      /place name/,
    );
  });
});

describe('nodesForDay', () => {
  const def = {
    npcId: 'tester',
    days: {
      default: [node({ from: 360, to: 1440, state: 'work' })],
      '7': [node({ from: 360, to: 1440, state: 'social' })],
    },
  };

  it('prefers the weekday override and falls back to default', () => {
    expect(nodesForDay(def, 1)[0].state).toBe('work');
    expect(nodesForDay(def, 7)[0].state).toBe('social');
    expect(nodesForDay(def, 14)[0].state).toBe('social');
  });

  it('throws when no default day exists', () => {
    expect(() => nodesForDay({ npcId: 'x', days: {} }, 1)).toThrow(/no schedule/);
  });
});

describe('nodeIndexAt', () => {
  const nodes = [
    node({ from: 360, to: 500 }),
    node({ from: 500, to: 900 }),
    node({ from: 900, to: 1440 }),
  ];

  it('clamps to the first and last node', () => {
    expect(nodeIndexAt(nodes, 0)).toBe(0);
    expect(nodeIndexAt(nodes, 360)).toBe(0);
    expect(nodeIndexAt(nodes, 499)).toBe(0);
    expect(nodeIndexAt(nodes, 500)).toBe(1);
    expect(nodeIndexAt(nodes, 900)).toBe(2);
    expect(nodeIndexAt(nodes, 1440)).toBe(2);
    expect(nodeIndexAt(nodes, 5000)).toBe(2);
  });

  it('throws on an empty schedule', () => {
    expect(() => nodeIndexAt([], 400)).toThrow(RangeError);
  });
});

describe('resolvePosition', () => {
  const nodes = [
    node({ from: 360, to: 480, state: 'idle', x: 0, y: 0, place: '家' }),
    node({ from: 480, to: 600, state: 'work', x: 4, y: 0, place: '田地' }),
    node({ from: 600, to: 660, state: 'moveTo', x: 4, y: 4, place: '广场' }),
    node({ from: 660, to: 1440, state: 'social', x: 4, y: 4, place: '广场' }),
  ];

  it('walks towards a non-move node before holding the state', () => {
    // 4 tiles at 2 minutes per tile = 8 minutes of travel starting at 480.
    const start = resolvePosition(nodes, 480, 2);
    expect(start).toMatchObject({ x: 0, y: 0, state: 'moveTo', arrived: false, nodeIndex: 1 });

    const mid = resolvePosition(nodes, 484, 2);
    expect(mid).toMatchObject({ x: 2, y: 0, state: 'moveTo', arrived: false });

    const late = resolvePosition(nodes, 487, 2);
    expect(late).toMatchObject({ x: 3, y: 0, state: 'moveTo', arrived: false });

    const arrived = resolvePosition(nodes, 488, 2);
    expect(arrived).toMatchObject({ x: 4, y: 0, state: 'work', arrived: true });

    const held = resolvePosition(nodes, 599, 2);
    expect(held).toMatchObject({ x: 4, y: 0, state: 'work', arrived: true });
  });

  it('turns idle once a moveTo node reaches its destination', () => {
    const walking = resolvePosition(nodes, 601, 2);
    expect(walking).toMatchObject({ state: 'moveTo', arrived: false, x: 4, y: 0 });
    const step = resolvePosition(nodes, 604, 2);
    expect(step).toMatchObject({ state: 'moveTo', arrived: false, x: 4, y: 2 });
    const done = resolvePosition(nodes, 608, 2);
    expect(done).toMatchObject({ state: 'idle', arrived: true, x: 4, y: 4 });
    expect(resolvePosition(nodes, 659, 2).state).toBe('idle');
  });

  it('holds the social node without moving', () => {
    expect(resolvePosition(nodes, 660, 2)).toMatchObject({
      x: 4,
      y: 4,
      state: 'social',
      arrived: true,
      place: '广场',
    });
    expect(resolvePosition(nodes, 1440, 2).state).toBe('social');
  });

  it('clamps minutes before the day starts to the first node', () => {
    expect(resolvePosition(nodes, 0, 2)).toMatchObject({ nodeIndex: 0, x: 0, y: 0 });
  });

  it('treats a moveTo node with zero distance as already arrived', () => {
    const sameSpot = [
      node({ from: 360, to: 600, state: 'idle', x: 7, y: 7 }),
      node({ from: 600, to: 1440, state: 'moveTo', x: 7, y: 7 }),
    ];
    expect(resolvePosition(sameSpot, 601, 2)).toMatchObject({
      state: 'idle',
      arrived: true,
      x: 7,
      y: 7,
    });
  });

  it('interpolates along x before y', () => {
    const diagonal = [
      node({ from: 360, to: 500, state: 'idle', x: 0, y: 0 }),
      node({ from: 500, to: 1440, state: 'work', x: -2, y: -2 }),
    ];
    expect(resolvePosition(diagonal, 502, 1)).toMatchObject({ x: -2, y: 0, state: 'moveTo' });
    expect(resolvePosition(diagonal, 503, 1)).toMatchObject({ x: -2, y: -1 });
    expect(resolvePosition(diagonal, 504, 1)).toMatchObject({ x: -2, y: -2, arrived: true });
  });
});

describe('createScheduleRunner', () => {
  const table = schedules;

  it('resolves every resident through the real data table', () => {
    for (const npcId of ['alan', 'zhoutang', 'laomai']) {
      const runner = createScheduleRunner(table, npcId);
      const morning = runner.positionAt(1, DAY_START_MINUTES);
      expect(morning.state).toBe('sleep');
      expect(Number.isInteger(morning.x)).toBe(true);
      expect(Number.isInteger(morning.y)).toBe(true);
      const evening = runner.positionAt(1, DAY_END_MINUTES);
      expect(evening).toMatchObject({ state: 'sleep', arrived: true });
    }
  });

  it('reports the next node change per day', () => {
    const runner = createScheduleRunner(table, 'zhoutang');
    expect(runner.nextChangeAt(1, 360)).toBe(480);
    expect(runner.nextChangeAt(1, 540)).toBe(1020);
    expect(runner.nextChangeAt(1, 1439)).toBe(1440);
  });

  it('switches to the weekday override on day 7', () => {
    const runner = createScheduleRunner(table, 'alan');
    expect(runner.nodesForDay(1)).not.toBe(runner.nodesForDay(7));
    expect(runner.nodesForDay(7)[3].state).toBe('social');
    expect(runner.nodesForDay(8)).toEqual(runner.nodesForDay(1));
  });

  it('arrives everywhere it is supposed to be, every minute of the day', () => {
    for (const npcId of ['alan', 'zhoutang', 'laomai']) {
      const runner = createScheduleRunner(table, npcId);
      for (const day of [1, 7]) {
        const nodes = runner.nodesForDay(day);
        for (let minute = DAY_START_MINUTES; minute <= DAY_END_MINUTES; minute += 1) {
          const position = runner.positionAt(day, minute);
          const target = nodes[position.nodeIndex];
          expect(position.x).toBeGreaterThanOrEqual(0);
          expect(position.y).toBeGreaterThanOrEqual(0);
          if (position.arrived || position.state !== 'moveTo') {
            expect({ x: position.x, y: position.y }).toEqual({ x: target.x, y: target.y });
          }
        }
        expect(runner.positionAt(day, DAY_END_MINUTES).arrived).toBe(true);
      }
    }
  });

  it('never leaves a resident mid-walk at the end of a node', () => {
    for (const npcId of ['alan', 'zhoutang', 'laomai']) {
      const runner = createScheduleRunner(table, npcId);
      const nodes = runner.nodesForDay(1);
      for (let i = 0; i < nodes.length - 1; i += 1) {
        const atEnd = runner.positionAt(1, nodes[i].to - 1);
        const next = nodes[i + 1];
        const sameSpot = next.x === nodes[i].x && next.y === nodes[i].y;
        if (!sameSpot && next.state !== 'moveTo') {
          expect(atEnd.arrived, `${npcId} node ${i}`).toBe(true);
        }
      }
    }
  });

  it('throws for an unknown resident', () => {
    expect(() => createScheduleRunner(table, 'ghost')).toThrow(/unknown npc/);
  });

  it('exposes the underlying table lookup', () => {
    expect(findNpcSchedule(table, 'laomai')?.npcId).toBe('laomai');
    expect(findNpcSchedule(table, 'ghost')).toBeUndefined();
  });
});

describe('schedule state machine contract', () => {
  it('keeps the moveTo -> idle -> work/social lifecycle monotonic within a node', () => {
    const runner = createScheduleRunner(schedules, 'laomai');
    const samples: string[] = [];
    for (let minute = 780; minute <= 900; minute += 10) {
      samples.push(runner.positionAt(1, minute).state);
    }
    expect(samples.slice(0, 3)).toEqual(['moveTo', 'moveTo', 'moveTo']);
    expect(samples).toContain('social');
    expect(samples[samples.length - 1]).toBe('social');
  });
});

describe('custom table', () => {
  it('honours a different moveMinutesPerTile', () => {
    const table: ScheduleTable = {
      moveMinutesPerTile: 10,
      npcs: {
        slow: {
          npcId: 'slow',
          days: {
            default: [
              node({ from: 360, to: 400, state: 'idle', x: 0, y: 0 }),
              node({ from: 400, to: 1440, state: 'work', x: 2, y: 0 }),
            ],
          },
        },
      },
    };
    const runner = createScheduleRunner(table, 'slow');
    expect(runner.positionAt(1, 410)).toMatchObject({ x: 1, state: 'moveTo' });
    expect(runner.positionAt(1, 419)).toMatchObject({ x: 1, state: 'moveTo' });
    expect(runner.positionAt(1, 420)).toMatchObject({ x: 2, state: 'work' });
  });
});

describe('overlayNode', () => {
  it('cuts a business window into the day and keeps the schedule valid', () => {
    const base = [
      node({ from: DAY_START_MINUTES, to: 600, state: 'idle', x: 0, y: 0 }),
      node({ from: 600, to: 1020, state: 'work', x: 3, y: 0 }),
      node({ from: 1020, to: DAY_END_MINUTES, state: 'social', x: 1, y: 1 }),
    ];
    const shop = node({ from: 600, to: 900, state: 'work', x: 5, y: 5, place: '新铺子' });
    const merged = overlayNode(base, shop);
    expect(validateScheduleNodes(merged)).toEqual([]);
    expect(merged.map((entry) => [entry.from, entry.to])).toEqual([
      [DAY_START_MINUTES, 600],
      [600, 900],
      [900, 1020],
      [1020, DAY_END_MINUTES],
    ]);
    expect(merged[1].place).toBe('新铺子');
    expect(resolvePosition(merged, 720, 2).place).toBe('新铺子');
    expect(resolvePosition(merged, 960, 2).x).toBe(3);
  });
});

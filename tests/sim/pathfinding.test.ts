import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PATH_BUDGET,
  createPathGrid,
  findPath,
  manhattan,
} from '../../src/sim/pathfinding';

const OPEN = ['.....', '.....', '.....'];

describe('manhattan', () => {
  it('counts grid steps', () => {
    expect(manhattan({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(7);
    expect(manhattan({ x: 2, y: 2 }, { x: 2, y: 2 })).toBe(0);
  });
});

describe('createPathGrid', () => {
  const grid = createPathGrid(['..#', '...', '#..']);

  it('walks open cells and blocks walls and out of bounds', () => {
    expect(grid.isWalkable(0, 0)).toBe(true);
    expect(grid.isWalkable(2, 0)).toBe(false);
    expect(grid.isWalkable(0, 2)).toBe(false);
    expect(grid.isWalkable(3, 0)).toBe(false);
    expect(grid.isWalkable(0, 3)).toBe(false);
    expect(grid.isWalkable(-1, 0)).toBe(false);
    expect(grid.width).toBe(3);
    expect(grid.height).toBe(3);
  });

  it('treats cells past a short row as blocked', () => {
    const ragged = createPathGrid(['...', '..']);
    expect(ragged.isWalkable(2, 1)).toBe(false);
    expect(ragged.isWalkable(1, 1)).toBe(true);
  });
});

describe('findPath', () => {
  it('returns the single cell when start equals goal', () => {
    const grid = createPathGrid(OPEN);
    expect(findPath(grid, { x: 1, y: 1 }, { x: 1, y: 1 })).toEqual([{ x: 1, y: 1 }]);
  });

  it('finds a shortest four-way path on open ground', () => {
    const grid = createPathGrid(OPEN);
    const path = findPath(grid, { x: 0, y: 0 }, { x: 4, y: 2 });
    expect(path[0]).toEqual({ x: 0, y: 0 });
    expect(path[path.length - 1]).toEqual({ x: 4, y: 2 });
    expect(path).toHaveLength(7);
    for (let i = 1; i < path.length; i += 1) {
      expect(manhattan(path[i - 1], path[i])).toBe(1);
    }
  });

  it('routes around a wall', () => {
    const grid = createPathGrid(['.....', '.###.', '.....']);
    const path = findPath(grid, { x: 0, y: 1 }, { x: 4, y: 1 });
    expect(path.length).toBeGreaterThan(5);
    expect(path.some((point) => point.x === 2 && point.y === 1)).toBe(false);
    expect(path[path.length - 1]).toEqual({ x: 4, y: 1 });
  });

  it('returns an empty path when the goal is walled off', () => {
    const grid = createPathGrid(['.#.', '.#.', '.#.']);
    expect(findPath(grid, { x: 0, y: 0 }, { x: 2, y: 0 })).toEqual([]);
  });

  it('returns an empty path for blocked or out-of-bounds endpoints', () => {
    const grid = createPathGrid(['.#.', '...']);
    expect(findPath(grid, { x: 1, y: 0 }, { x: 0, y: 0 })).toEqual([]);
    expect(findPath(grid, { x: 0, y: 0 }, { x: 1, y: 0 })).toEqual([]);
    expect(findPath(grid, { x: -1, y: 0 }, { x: 0, y: 0 })).toEqual([]);
    expect(findPath(grid, { x: 0, y: 0 }, { x: 9, y: 9 })).toEqual([]);
  });

  it('respects the node budget and returns empty when it runs out', () => {
    const rows: string[] = [];
    for (let y = 0; y < 20; y += 1) rows.push('.'.repeat(20));
    const grid = createPathGrid(rows);
    const full = findPath(grid, { x: 0, y: 0 }, { x: 19, y: 19 });
    expect(full.length).toBe(39);
    expect(findPath(grid, { x: 0, y: 0 }, { x: 19, y: 19 }, { maxExpanded: 5 })).toEqual([]);
    expect(findPath(grid, { x: 0, y: 0 }, { x: 19, y: 19 }, { maxExpanded: 500 })).toHaveLength(
      39,
    );
  });

  it('honours the default budget for open maps', () => {
    const rows: string[] = [];
    for (let y = 0; y < 30; y += 1) rows.push('.'.repeat(30));
    const grid = createPathGrid(rows);
    const path = findPath(grid, { x: 0, y: 0 }, { x: 29, y: 29 });
    expect(path).toHaveLength(59);
    expect(DEFAULT_PATH_BUDGET).toBeGreaterThan(59);
  });

  it('is deterministic across repeated calls', () => {
    const grid = createPathGrid(['.F..F.', '......', '..FF..', '......']);
    const a = findPath(grid, { x: 0, y: 0 }, { x: 5, y: 3 });
    const b = findPath(grid, { x: 0, y: 0 }, { x: 5, y: 3 });
    expect(a).toEqual(b);
  });

  it('works on a blocked-start map without throwing', () => {
    const grid = createPathGrid(['###', '###']);
    expect(findPath(grid, { x: 0, y: 0 }, { x: 2, y: 1 })).toEqual([]);
  });

  it('never repeats a cell', () => {
    const grid = createPathGrid(['...', '.#.', '...']);
    const path = findPath(grid, { x: 0, y: 0 }, { x: 2, y: 2 });
    const keys = new Set(path.map((point) => `${point.x},${point.y}`));
    expect(keys.size).toBe(path.length);
  });
});

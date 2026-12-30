// 网格 A*（设计文档 §9.4 W3）。4 向移动，带节点预算，不可达返回空数组。

export interface PathPoint {
  x: number;
  y: number;
}

export interface PathGrid {
  width: number;
  height: number;
  isWalkable(x: number, y: number): boolean;
}

export interface PathOptions {
  maxExpanded?: number;
}

export const DEFAULT_PATH_BUDGET = 4096;

const NEIGHBORS: readonly PathPoint[] = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
];

export function manhattan(a: PathPoint, b: PathPoint): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

interface HeapEntry {
  index: number;
  f: number;
  h: number;
  seq: number;
}

class MinHeap {
  private readonly items: HeapEntry[] = [];

  get size(): number {
    return this.items.length;
  }

  push(entry: HeapEntry): void {
    this.items.push(entry);
    this.bubbleUp(this.items.length - 1);
  }

  pop(): HeapEntry | undefined {
    const top = this.items[0];
    const last = this.items.pop();
    if (top === undefined || last === undefined) return undefined;
    if (this.items.length > 0) {
      this.items[0] = last;
      this.sinkDown(0);
    }
    return top;
  }

  private less(a: HeapEntry, b: HeapEntry): boolean {
    if (a.f !== b.f) return a.f < b.f;
    if (a.h !== b.h) return a.h < b.h;
    return a.seq < b.seq;
  }

  private bubbleUp(index: number): void {
    let child = index;
    while (child > 0) {
      const parent = (child - 1) >> 1;
      if (!this.less(this.items[child], this.items[parent])) break;
      [this.items[child], this.items[parent]] = [this.items[parent], this.items[child]];
      child = parent;
    }
  }

  private sinkDown(index: number): void {
    let parent = index;
    const length = this.items.length;
    for (;;) {
      const left = parent * 2 + 1;
      const right = left + 1;
      let smallest = parent;
      if (left < length && this.less(this.items[left], this.items[smallest])) smallest = left;
      if (right < length && this.less(this.items[right], this.items[smallest])) smallest = right;
      if (smallest === parent) return;
      [this.items[parent], this.items[smallest]] = [this.items[smallest], this.items[parent]];
      parent = smallest;
    }
  }
}

function inBounds(grid: PathGrid, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < grid.width && y < grid.height;
}

export function findPath(
  grid: PathGrid,
  from: PathPoint,
  to: PathPoint,
  options: PathOptions = {},
): PathPoint[] {
  const maxExpanded = options.maxExpanded ?? DEFAULT_PATH_BUDGET;
  if (!inBounds(grid, from.x, from.y) || !inBounds(grid, to.x, to.y)) return [];
  if (!grid.isWalkable(from.x, from.y) || !grid.isWalkable(to.x, to.y)) return [];
  if (from.x === to.x && from.y === to.y) return [{ x: from.x, y: from.y }];

  const total = grid.width * grid.height;
  const gScore = new Float64Array(total);
  gScore.fill(Infinity);
  const parent = new Int32Array(total);
  parent.fill(-1);
  const closed = new Uint8Array(total);

  const startIndex = from.y * grid.width + from.x;
  const goalIndex = to.y * grid.width + to.x;
  const heap = new MinHeap();
  let seq = 0;
  gScore[startIndex] = 0;
  heap.push({ index: startIndex, f: manhattan(from, to) * 10, h: manhattan(from, to) * 10, seq });
  seq += 1;

  let expanded = 0;
  while (heap.size > 0) {
    const current = heap.pop();
    if (current === undefined) break;
    const currentIndex = current.index;
    if (closed[currentIndex] === 1) continue;
    closed[currentIndex] = 1;

    if (currentIndex === goalIndex) {
      return buildPath(parent, grid.width, startIndex, goalIndex);
    }

    expanded += 1;
    if (expanded > maxExpanded) return [];

    const cx = currentIndex % grid.width;
    const cy = Math.floor(currentIndex / grid.width);
    for (const offset of NEIGHBORS) {
      const nx = cx + offset.x;
      const ny = cy + offset.y;
      if (!inBounds(grid, nx, ny)) continue;
      if (!grid.isWalkable(nx, ny)) continue;
      const nextIndex = ny * grid.width + nx;
      if (closed[nextIndex] === 1) continue;
      const tentative = gScore[currentIndex] + 10;
      if (tentative >= gScore[nextIndex]) continue;
      gScore[nextIndex] = tentative;
      parent[nextIndex] = currentIndex;
      const h = manhattan({ x: nx, y: ny }, to) * 10;
      heap.push({ index: nextIndex, f: tentative + h, h, seq });
      seq += 1;
    }
  }
  return [];
}

function buildPath(
  parent: Int32Array,
  width: number,
  startIndex: number,
  goalIndex: number,
): PathPoint[] {
  const reversed: PathPoint[] = [];
  let cursor = goalIndex;
  while (cursor !== -1) {
    reversed.push({ x: cursor % width, y: Math.floor(cursor / width) });
    if (cursor === startIndex) break;
    cursor = parent[cursor];
  }
  reversed.reverse();
  return reversed;
}

export function createPathGrid(rows: readonly string[], blocked = '#'): PathGrid {
  const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
  return {
    width,
    height: rows.length,
    isWalkable(x: number, y: number): boolean {
      if (x < 0 || y < 0 || x >= width || y >= rows.length) return false;
      const row = rows[y];
      if (x >= row.length) return false;
      return !blocked.includes(row[x]);
    },
  };
}

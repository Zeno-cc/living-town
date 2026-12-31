// v0 64×64 瓦片地图：左下农场 + 右上镇中心，中间一条河与桥。
// 纯数据，不依赖 Phaser；tiles 的索引步长与 sim 存档一致（MAP_W）。

import { MAP_W } from '../sim/constants';
import type { Facing, TileKind } from '../sim/state';

export const TILE = 16;
export const MAP_SIZE = 64;
export const WORLD_PX = MAP_SIZE * TILE;

export type InteractKind = 'bed' | 'shop' | 'board' | 'shipbox';

export interface Interactable {
  id: string;
  kind: InteractKind;
  label: string;
  x: number;
  y: number;
}

export interface NpcPlacement {
  id: string;
  name: string;
  x: number;
  y: number;
  facing: Facing;
}

export interface BuildingDef {
  id: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  roof: string;
  wall: string;
  doorX: number;
  doorY: number;
}

export interface WorldMapData {
  size: number;
  tiles: TileKind[];
  solid: Uint8Array;
  trees: { x: number; y: number }[];
  buildings: BuildingDef[];
  interactables: Interactable[];
  npcs: NpcPlacement[];
  start: { x: number; y: number };
}

export function mapIndex(x: number, y: number): number {
  return y * MAP_SIZE + x;
}

export function inBounds(x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE;
}

export function kindAt(map: WorldMapData, x: number, y: number): TileKind | undefined {
  if (!inBounds(x, y)) return undefined;
  return map.tiles[mapIndex(x, y)];
}

export function isSolidTile(map: WorldMapData, x: number, y: number): boolean {
  if (!inBounds(x, y)) return true;
  return map.solid[mapIndex(x, y)] === 1;
}

/** 带存档覆盖的碰撞判定：砍掉的树、清掉的石头不再阻挡。 */
export function isSolidAt(
  map: WorldMapData,
  state: { tiles: Record<number, { kind?: TileKind }> } | null,
  x: number,
  y: number,
): boolean {
  if (!inBounds(x, y)) return true;
  const base = map.tiles[mapIndex(x, y)];
  if ((base === 'tree' || base === 'stone') && state?.tiles?.[stateTileKey(x, y)]?.kind === 'grass') {
    return false;
  }
  return map.solid[mapIndex(x, y)] === 1;
}

/** sim 存档里 tiles 的 key：y * MAP_W + x（与 state.ts 契约一致）。 */
export function stateTileKey(x: number, y: number): number {
  return y * MAP_W + x;
}

/** 日程节点 place → v0 64×64 地图上的落脚点。日程坐标按 128×128 设计，v0 按地名投影。 */
export const SCHEDULE_PLACES: Record<string, { x: number; y: number }> = {
  阿岚家: { x: 10, y: 28 },
  农田: { x: 17, y: 45 },
  广场: { x: 45, y: 23 },
  杂货店: { x: 39, y: 20 },
  酒馆: { x: 51, y: 19 },
  周棠家: { x: 58, y: 13 },
  老麦家: { x: 53, y: 21 },
};

export function projectSchedulePosition(
  place: string,
  x: number,
  y: number,
): { x: number; y: number } {
  const spot = SCHEDULE_PLACES[place];
  if (spot) return { x: spot.x, y: spot.y };
  return {
    x: Math.max(1, Math.min(MAP_SIZE - 2, x % MAP_SIZE)),
    y: Math.max(1, Math.min(MAP_SIZE - 2, y % MAP_SIZE)),
  };
}

/** 存档里被砍伐/清理过的格子会写 kind: 'grass'，覆盖静态地图。 */
export function effectiveKindAt(
  map: WorldMapData,
  state: { tiles: Record<number, { kind?: TileKind }> } | null,
  x: number,
  y: number,
): TileKind | undefined {
  if (!inBounds(x, y)) return undefined;
  const override = state?.tiles?.[stateTileKey(x, y)]?.kind;
  if (override !== undefined) return override;
  return map.tiles[mapIndex(x, y)];
}

function hash2(x: number, y: number): number {
  let h = Math.imul(x * 374761393 + y * 668265263, 1274126177);
  h ^= h >>> 13;
  h = Math.imul(h, 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

function fillRect(tiles: TileKind[], x: number, y: number, w: number, h: number, kind: TileKind): void {
  for (let yy = y; yy < y + h; yy += 1) {
    for (let xx = x; xx < x + w; xx += 1) {
      if (inBounds(xx, yy)) tiles[mapIndex(xx, yy)] = kind;
    }
  }
}

export function buildWorldMap(): WorldMapData {
  const size = MAP_SIZE;
  const tiles: TileKind[] = new Array<TileKind>(size * size).fill('grass');

  // 地图外框：一整圈树篱
  fillRect(tiles, 0, 0, size, 1, 'tree');
  fillRect(tiles, 0, size - 1, size, 1, 'tree');
  fillRect(tiles, 0, 0, 1, size, 'tree');
  fillRect(tiles, size - 1, 0, 1, size, 'tree');

  // 河：x=27..28，纵向贯穿；y=42..43 处是桥
  fillRect(tiles, 27, 1, 2, size - 2, 'water');
  fillRect(tiles, 27, 42, 2, 2, 'bridge');

  // 农场池塘
  for (let y = 51; y <= 59; y += 1) {
    for (let x = 18; x <= 26; x += 1) {
      const dx = x - 22;
      const dy = y - 55;
      if (dx * dx + dy * dy <= 9) tiles[mapIndex(x, y)] = 'water';
    }
  }

  // 农场可耕地 6×4
  fillRect(tiles, 14, 47, 6, 4, 'soil');

  // 道路：农场主路（y=42）→ 桥 → 镇里（x=44 上行）→ 广场
  for (let x = 6; x <= 46; x += 1) {
    if (tiles[mapIndex(x, 42)] !== 'bridge') tiles[mapIndex(x, 42)] = 'path';
  }
  fillRect(tiles, 44, 22, 1, 20, 'path');
  fillRect(tiles, 34, 19, 23, 9, 'path');
  fillRect(tiles, 42, 28, 1, 1, 'path');

  // 花坛
  fillRect(tiles, 35, 20, 2, 1, 'flowerbed');
  fillRect(tiles, 45, 20, 2, 1, 'flowerbed');
  fillRect(tiles, 55, 20, 2, 1, 'flowerbed');
  fillRect(tiles, 12, 52, 2, 1, 'flowerbed');

  // 农场碎石
  for (const [sx, sy] of [
    [12, 45],
    [20, 44],
    [10, 50],
  ] as const) {
    tiles[mapIndex(sx, sy)] = 'stone';
  }

  // 乡间小路从农场门口接到主路
  fillRect(tiles, 6, 51, 1, 1, 'path');
  for (let y = 44; y <= 51; y += 1) {
    tiles[mapIndex(10, y)] = 'path';
  }
  for (let x = 10; x <= 12; x += 1) {
    tiles[mapIndex(x, 44)] = 'path';
  }

  const buildings: BuildingDef[] = [
    {
      id: 'farmhouse',
      label: '农舍',
      x: 4,
      y: 46,
      w: 6,
      h: 5,
      roof: '#7a4a3a',
      wall: '#c98f6a',
      doorX: 6,
      doorY: 50,
    },
    {
      id: 'shop',
      label: '种子店',
      x: 37,
      y: 14,
      w: 6,
      h: 6,
      roof: '#24557a',
      wall: '#c98f6a',
      doorX: 39,
      doorY: 19,
    },
    {
      id: 'tavern',
      label: '酒馆',
      x: 48,
      y: 12,
      w: 7,
      h: 7,
      roof: '#b5322c',
      wall: '#c98f6a',
      doorX: 51,
      doorY: 18,
    },
    {
      id: 'house-north',
      label: '民居',
      x: 56,
      y: 9,
      w: 5,
      h: 4,
      roof: '#7a4a3a',
      wall: '#c98f6a',
      doorX: 58,
      doorY: 12,
    },
    {
      id: 'house-west',
      label: '民居',
      x: 8,
      y: 24,
      w: 5,
      h: 4,
      roof: '#7a4a3a',
      wall: '#c98f6a',
      doorX: 10,
      doorY: 27,
    },
  ];

  const interactables: Interactable[] = [
    { id: 'bed', kind: 'bed', label: '回家睡觉', x: 6, y: 50 },
    { id: 'shop', kind: 'shop', label: '种子店', x: 39, y: 19 },
    { id: 'board', kind: 'board', label: '告示板', x: 48, y: 21 },
    { id: 'shipbox', kind: 'shipbox', label: '出货箱', x: 11, y: 43 },
  ];

  const npcs: NpcPlacement[] = [
    { id: 'alan', name: '阿岚', x: 18, y: 42, facing: 'left' },
    { id: 'zhoutang', name: '周棠', x: 39, y: 20, facing: 'down' },
    { id: 'laomai', name: '老麦', x: 51, y: 19, facing: 'down' },
  ];

  const start = { x: 8, y: 52 };

  // 散落树木：只长在普通草地上，避开道路/可耕地/建筑/出生点周围
  const reserved = new Set<number>();
  const reserve = (x: number, y: number, pad: number) => {
    for (let yy = y - pad; yy <= y + pad; yy += 1) {
      for (let xx = x - pad; xx <= x + pad; xx += 1) {
        if (inBounds(xx, yy)) reserved.add(mapIndex(xx, yy));
      }
    }
  };
  for (const b of buildings) {
    for (let yy = b.y - 1; yy <= b.y + b.h; yy += 1) {
      for (let xx = b.x - 1; xx <= b.x + b.w; xx += 1) reserve(xx, yy, 0);
    }
  }
  for (const it of interactables) reserve(it.x, it.y, 1);
  for (const n of npcs) reserve(n.x, n.y, 1);
  for (const spot of Object.values(SCHEDULE_PLACES)) {
    reserve(spot.x, spot.y, 1);
    if (tiles[mapIndex(spot.x, spot.y)] === 'tree') {
      tiles[mapIndex(spot.x, spot.y)] = 'grass';
    }
  }
  reserve(start.x, start.y, 3);

  const trees: { x: number; y: number }[] = [];
  for (let y = 2; y < size - 2; y += 1) {
    for (let x = 2; x < size - 2; x += 1) {
      if (tiles[mapIndex(x, y)] !== 'grass') continue;
      if (reserved.has(mapIndex(x, y))) continue;
      const r = hash2(x, y) % 1000;
      if (r < 45) {
        tiles[mapIndex(x, y)] = 'tree';
        trees.push({ x, y });
      }
    }
  }

  // 碰撞：水、树、石头 + 建筑占地 + 交互对象
  const solid = new Uint8Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const k = tiles[mapIndex(x, y)];
      if (k === 'water' || k === 'tree' || k === 'stone') solid[mapIndex(x, y)] = 1;
    }
  }
  for (const b of buildings) {
    for (let yy = b.y; yy < b.y + b.h; yy += 1) {
      for (let xx = b.x; xx < b.x + b.w; xx += 1) {
        solid[mapIndex(xx, yy)] = 1;
      }
    }
  }
  for (const it of interactables) {
    solid[mapIndex(it.x, it.y)] = 1;
  }

  return { size, tiles, solid, trees, buildings, interactables, npcs, start };
}

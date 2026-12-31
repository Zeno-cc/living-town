// v1 六区域瓦片地图（每区 64×64）：农场、镇中心、杂货店、酒馆、河边、广场。
// 纯数据，不依赖 Phaser；存档 tile key 由 sim/regions.ts 计算。

import { REGION_SIZE } from '../sim/constants';
import { regionTileKey } from '../sim/regions';
import type { CropId, Facing, RegionId, TileKind } from '../sim/state';

export const TILE = 16;
export const MAP_SIZE = REGION_SIZE;
export const WORLD_PX = MAP_SIZE * TILE;

export type InteractKind = 'bed' | 'shop' | 'board' | 'shipbox' | 'warp' | 'festival' | 'stall';

export interface Interactable {
  id: string;
  kind: InteractKind;
  label: string;
  x: number;
  y: number;
  target?: RegionId;
  spawn?: { x: number; y: number };
  crop?: CropId;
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
  region: RegionId;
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

export function isSolidAt(
  map: WorldMapData,
  state: { tiles: Record<number, { kind?: TileKind }> } | null,
  x: number,
  y: number,
): boolean {
  if (!inBounds(x, y)) return true;
  const base = map.tiles[mapIndex(x, y)];
  const override = state?.tiles?.[stateTileKey(map.region, x, y)]?.kind;
  if ((base === 'tree' || base === 'stone') && override === 'grass') return false;
  if (base === 'water' && override === 'bridge') return false;
  return map.solid[mapIndex(x, y)] === 1;
}

/** sim 存档里 tiles 的 key：region * 4096 + y * 64 + x。 */
export function stateTileKey(region: RegionId, x: number, y: number): number {
  return regionTileKey(region, x, y);
}

export interface SchedulePlace {
  region: RegionId;
  x: number;
  y: number;
}

/** 日程节点 place → 区域地图上的落脚点。 */
export const SCHEDULE_PLACES: Record<string, SchedulePlace> = {
  阿岚家: { region: 'farm', x: 10, y: 28 },
  农田: { region: 'farm', x: 17, y: 45 },
  广场: { region: 'square', x: 32, y: 30 },
  杂货店: { region: 'shop', x: 26, y: 15 },
  酒馆: { region: 'tavern', x: 26, y: 15 },
  周棠家: { region: 'town', x: 52, y: 14 },
  老麦家: { region: 'town', x: 58, y: 24 },
  苏禾家: { region: 'town', x: 16, y: 40 },
  林砚家: { region: 'town', x: 6, y: 48 },
  小学: { region: 'town', x: 24, y: 43 },
  石三家: { region: 'town', x: 42, y: 48 },
  石坊: { region: 'town', x: 51, y: 45 },
  小满家: { region: 'town', x: 32, y: 50 },
  邮局: { region: 'town', x: 59, y: 40 },
  花圃: { region: 'square', x: 10, y: 44 },
  教堂: { region: 'square', x: 43, y: 15 },
  阿潮家: { region: 'river', x: 10, y: 18 },
  河岸: { region: 'river', x: 44, y: 30 },
  渡口: { region: 'river', x: 20, y: 50 },
  药师家: { region: 'town', x: 38, y: 38 },
  后山: { region: 'farm', x: 50, y: 22 },
  驿舍: { region: 'town', x: 50, y: 56 },
  镇长家: { region: 'town', x: 58, y: 52 },
  告示板: { region: 'town', x: 34, y: 29 },
  灯塔: { region: 'river', x: 54, y: 12 },
};

export function projectSchedulePosition(
  place: string,
  x: number,
  y: number,
): { region: RegionId; x: number; y: number } {
  const spot = SCHEDULE_PLACES[place];
  if (spot) return { region: spot.region, x: spot.x, y: spot.y };
  return {
    region: 'farm',
    x: Math.max(1, Math.min(MAP_SIZE - 2, x % MAP_SIZE)),
    y: Math.max(1, Math.min(MAP_SIZE - 2, y % MAP_SIZE)),
  };
}

export function effectiveKindAt(
  map: WorldMapData,
  state: { tiles: Record<number, { kind?: TileKind }> } | null,
  x: number,
  y: number,
): TileKind | undefined {
  if (!inBounds(x, y)) return undefined;
  const override = state?.tiles?.[stateTileKey(map.region, x, y)]?.kind;
  if (override !== undefined) return override;
  return map.tiles[mapIndex(x, y)];
}

function hash2(x: number, y: number, salt: number): number {
  let h = Math.imul(x * 374761393 + y * 668265263 + salt * 2654435761, 1274126177);
  h ^= h >>> 13;
  h = Math.imul(h, 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

function fillRect(
  tiles: TileKind[],
  x: number,
  y: number,
  w: number,
  h: number,
  kind: TileKind,
): void {
  for (let yy = y; yy < y + h; yy += 1) {
    for (let xx = x; xx < x + w; xx += 1) {
      if (inBounds(xx, yy)) tiles[mapIndex(xx, yy)] = kind;
    }
  }
}

interface MapSpec {
  region: RegionId;
  tiles: TileKind[];
  buildings: BuildingDef[];
  interactables: Interactable[];
  start: { x: number; y: number };
}

const STALL_CROPS: readonly CropId[] = [
  'parsnip',
  'potato',
  'strawberry',
  'blueberry',
  'corn',
  'pumpkin',
];

function farmTiles(): TileKind[] {
  const size = MAP_SIZE;
  const tiles: TileKind[] = new Array<TileKind>(size * size).fill('grass');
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

  // 道路
  for (let x = 6; x <= 46; x += 1) {
    if (tiles[mapIndex(x, 42)] !== 'bridge') tiles[mapIndex(x, 42)] = 'path';
  }
  fillRect(tiles, 44, 22, 1, 20, 'path');
  fillRect(tiles, 34, 19, 23, 9, 'path');
  fillRect(tiles, 42, 28, 1, 1, 'path');

  fillRect(tiles, 35, 20, 2, 1, 'flowerbed');
  fillRect(tiles, 45, 20, 2, 1, 'flowerbed');
  fillRect(tiles, 55, 20, 2, 1, 'flowerbed');
  fillRect(tiles, 12, 52, 2, 1, 'flowerbed');

  for (const [sx, sy] of [
    [12, 45],
    [20, 44],
    [10, 50],
  ] as const) {
    tiles[mapIndex(sx, sy)] = 'stone';
  }

  fillRect(tiles, 6, 51, 1, 1, 'path');
  for (let y = 43; y <= 51; y += 1) {
    tiles[mapIndex(9, y)] = 'path';
    tiles[mapIndex(10, y)] = 'path';
    tiles[mapIndex(11, y)] = 'path';
  }
  for (let x = 9; x <= 12; x += 1) tiles[mapIndex(x, 44)] = 'path';
  return tiles;
}

function townTiles(): TileKind[] {
  const tiles: TileKind[] = new Array<TileKind>(MAP_SIZE * MAP_SIZE).fill('grass');
  fillRect(tiles, 2, 32, 60, 1, 'path');
  fillRect(tiles, 32, 2, 1, 60, 'path');
  fillRect(tiles, 26, 26, 10, 6, 'path');
  for (let y = 20; y <= 32; y += 1) {
    tiles[mapIndex(9, y)] = 'path';
    tiles[mapIndex(43, y)] = 'path';
  }
  for (let y = 32; y <= 40; y += 1) {
    tiles[mapIndex(16, y)] = 'path';
    tiles[mapIndex(59, y)] = 'path';
  }
  for (let x = 16; x <= 24; x += 1) tiles[mapIndex(x, 44)] = 'path';
  for (let x = 42; x <= 52; x += 1) tiles[mapIndex(x, 46)] = 'path';
  for (let y = 32; y <= 48; y += 1) tiles[mapIndex(52, y)] = 'path';
  for (let x = 30; x <= 36; x += 1) tiles[mapIndex(x, 50)] = 'path';
  // M2 新增三户：药师家、驿舍、镇长家
  for (let y = 32; y <= 38; y += 1) tiles[mapIndex(38, y)] = 'path';
  fillRect(tiles, 36, 38, 5, 1, 'path');
  fillRect(tiles, 50, 48, 3, 1, 'path');
  for (let y = 48; y <= 56; y += 1) tiles[mapIndex(50, y)] = 'path';
  fillRect(tiles, 48, 56, 5, 1, 'path');
  for (let x = 52; x <= 58; x += 1) tiles[mapIndex(x, 48)] = 'path';
  fillRect(tiles, 56, 52, 5, 1, 'path');
  fillRect(tiles, 27, 27, 2, 1, 'flowerbed');
  fillRect(tiles, 33, 27, 2, 1, 'flowerbed');
  return tiles;
}

function shopTiles(): TileKind[] {
  const tiles: TileKind[] = new Array<TileKind>(MAP_SIZE * MAP_SIZE).fill('grass');
  fillRect(tiles, 18, 16, 24, 22, 'path');
  fillRect(tiles, 26, 16, 4, 18, 'path');
  fillRect(tiles, 30, 30, 2, 1, 'flowerbed');
  fillRect(tiles, 20, 34, 2, 1, 'flowerbed');
  return tiles;
}

function tavernTiles(): TileKind[] {
  const tiles: TileKind[] = new Array<TileKind>(MAP_SIZE * MAP_SIZE).fill('grass');
  fillRect(tiles, 18, 16, 24, 22, 'path');
  fillRect(tiles, 26, 16, 4, 18, 'path');
  fillRect(tiles, 32, 32, 6, 2, 'path');
  fillRect(tiles, 22, 20, 1, 1, 'flowerbed');
  return tiles;
}

function riverTiles(): TileKind[] {
  const tiles: TileKind[] = new Array<TileKind>(MAP_SIZE * MAP_SIZE).fill('grass');
  fillRect(tiles, 1, 52, 62, 11, 'water');
  fillRect(tiles, 1, 51, 62, 1, 'path');
  fillRect(tiles, 10, 19, 26, 12, 'path');
  fillRect(tiles, 36, 34, 10, 10, 'path');
  for (let y = 31; y >= 19; y -= 1) tiles[mapIndex(10, y)] = 'path';
  for (let x = 10; x <= 60; x += 1) {
    if (tiles[mapIndex(x, 30)] === 'grass') tiles[mapIndex(x, 30)] = 'path';
  }
  tiles[mapIndex(20, 50)] = 'path';
  return tiles;
}

function squareTiles(): TileKind[] {
  const tiles: TileKind[] = new Array<TileKind>(MAP_SIZE * MAP_SIZE).fill('grass');
  fillRect(tiles, 14, 22, 32, 21, 'path');
  fillRect(tiles, 32, 8, 1, 14, 'path');
  fillRect(tiles, 32, 43, 1, 18, 'path');
  fillRect(tiles, 4, 40, 12, 9, 'flowerbed');
  fillRect(tiles, 22, 14, 4, 2, 'flowerbed');
  fillRect(tiles, 38, 24, 2, 2, 'flowerbed');
  return tiles;
}

function treeSalt(region: RegionId): number {
  switch (region) {
    case 'farm':
      return 0;
    case 'town':
      return 11;
    case 'shop':
      return 23;
    case 'tavern':
      return 37;
    case 'river':
      return 53;
    case 'square':
      return 71;
  }
}

function buildSpec(spec: MapSpec): WorldMapData {
  const size = MAP_SIZE;
  const tiles = spec.tiles;
  const reserved = new Set<number>();
  const reserve = (x: number, y: number, pad: number) => {
    for (let yy = y - pad; yy <= y + pad; yy += 1) {
      for (let xx = x - pad; xx <= x + pad; xx += 1) {
        if (inBounds(xx, yy)) reserved.add(mapIndex(xx, yy));
      }
    }
  };
  for (const b of spec.buildings) {
    for (let yy = b.y - 1; yy <= b.y + b.h; yy += 1) {
      for (let xx = b.x - 1; xx <= b.x + b.w; xx += 1) reserve(xx, yy, 0);
    }
  }
  for (const it of spec.interactables) reserve(it.x, it.y, it.kind === 'warp' ? 0 : 1);
  for (const spot of Object.values(SCHEDULE_PLACES)) {
    if (spot.region !== spec.region) continue;
    reserve(spot.x, spot.y, 1);
    if (tiles[mapIndex(spot.x, spot.y)] === 'tree') tiles[mapIndex(spot.x, spot.y)] = 'grass';
  }
  reserve(spec.start.x, spec.start.y, 2);

  const salt = treeSalt(spec.region);
  const trees: { x: number; y: number }[] = [];
  for (let y = 2; y < size - 2; y += 1) {
    for (let x = 2; x < size - 2; x += 1) {
      if (tiles[mapIndex(x, y)] !== 'grass') continue;
      if (reserved.has(mapIndex(x, y))) continue;
      if (hash2(x, y, salt) % 1000 < 45) {
        tiles[mapIndex(x, y)] = 'tree';
        trees.push({ x, y });
      }
    }
  }

  const solid = new Uint8Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const k = tiles[mapIndex(x, y)];
      if (k === 'water' || k === 'tree' || k === 'stone') solid[mapIndex(x, y)] = 1;
    }
  }
  for (const b of spec.buildings) {
    for (let yy = b.y; yy < b.y + b.h; yy += 1) {
      for (let xx = b.x; xx < b.x + b.w; xx += 1) solid[mapIndex(xx, yy)] = 1;
    }
  }
  for (const it of spec.interactables) {
    if (it.kind === 'warp') continue;
    solid[mapIndex(it.x, it.y)] = 1;
  }

  return {
    region: spec.region,
    size,
    tiles,
    solid,
    trees,
    buildings: spec.buildings,
    interactables: spec.interactables,
    npcs: [],
    start: spec.start,
  };
}

function buildFarm(): WorldMapData {
  const buildings: BuildingDef[] = [
    {
      id: 'farmhouse',
      label: '农舍',
      x: 3,
      y: 46,
      w: 6,
      h: 5,
      roof: '#7a4a3a',
      wall: '#c98f6a',
      doorX: 6,
      doorY: 50,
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
    { id: 'shipbox', kind: 'shipbox', label: '出货箱', x: 11, y: 43 },
    {
      id: 'to-town',
      kind: 'warp',
      label: '前往 镇中心',
      x: 44,
      y: 42,
      target: 'town',
      spawn: { x: 3, y: 32 },
    },
  ];
  return buildSpec({
    region: 'farm',
    tiles: farmTiles(),
    buildings,
    interactables,
    start: { x: 8, y: 52 },
  });
}

function buildTown(): WorldMapData {
  const buildings: BuildingDef[] = [
    { id: 'town-shop', label: '杂货店', x: 6, y: 20, w: 7, h: 5, roof: '#24557a', wall: '#c98f6a', doorX: 9, doorY: 25 },
    { id: 'town-tavern', label: '酒馆', x: 40, y: 20, w: 7, h: 5, roof: '#b5322c', wall: '#c98f6a', doorX: 43, doorY: 25 },
    { id: 'zhou-house', label: '周棠家', x: 50, y: 10, w: 5, h: 4, roof: '#7a4a3a', wall: '#c98f6a', doorX: 52, doorY: 14 },
    { id: 'mai-house', label: '老麦家', x: 56, y: 20, w: 5, h: 4, roof: '#7a4a3a', wall: '#c98f6a', doorX: 58, doorY: 24 },
    { id: 'su-house', label: '苏禾家', x: 14, y: 36, w: 5, h: 4, roof: '#7a4a3a', wall: '#c98f6a', doorX: 16, doorY: 40 },
    { id: 'lin-house', label: '林砚家', x: 4, y: 44, w: 5, h: 4, roof: '#7a4a3a', wall: '#c98f6a', doorX: 6, doorY: 48 },
    { id: 'school', label: '小学', x: 20, y: 38, w: 8, h: 5, roof: '#24557a', wall: '#d8c8a0', doorX: 24, doorY: 43 },
    { id: 'shi-house', label: '石三家', x: 40, y: 44, w: 5, h: 4, roof: '#7a4a3a', wall: '#c98f6a', doorX: 42, doorY: 48 },
    { id: 'stone-yard', label: '石坊', x: 48, y: 40, w: 7, h: 5, roof: '#4a4a52', wall: '#b0a898', doorX: 51, doorY: 45 },
    { id: 'man-house', label: '小满家', x: 30, y: 46, w: 5, h: 4, roof: '#7a4a3a', wall: '#c98f6a', doorX: 32, doorY: 50 },
    { id: 'post', label: '邮局', x: 56, y: 36, w: 6, h: 4, roof: '#3f7a5a', wall: '#d8c8a0', doorX: 59, doorY: 40 },
    { id: 'bai-house', label: '药师家', x: 36, y: 34, w: 5, h: 4, roof: '#3f6a4a', wall: '#c98f6a', doorX: 38, doorY: 38 },
    { id: 'axun-house', label: '驿舍', x: 48, y: 52, w: 5, h: 4, roof: '#7a4a3a', wall: '#c98f6a', doorX: 50, doorY: 56 },
    { id: 'wenyuan-house', label: '镇长家', x: 56, y: 48, w: 5, h: 4, roof: '#24557a', wall: '#c98f6a', doorX: 58, doorY: 52 },
  ];
  const interactables: Interactable[] = [
    { id: 'board', kind: 'board', label: '告示板', x: 34, y: 29 },
    { id: 'to-farm', kind: 'warp', label: '前往 农场', x: 2, y: 32, target: 'farm', spawn: { x: 44, y: 43 } },
    { id: 'to-shop', kind: 'warp', label: '进入 杂货店', x: 9, y: 25, target: 'shop', spawn: { x: 26, y: 20 } },
    { id: 'to-tavern', kind: 'warp', label: '进入 酒馆', x: 43, y: 25, target: 'tavern', spawn: { x: 26, y: 20 } },
    { id: 'to-river', kind: 'warp', label: '前往 河边', x: 61, y: 32, target: 'river', spawn: { x: 57, y: 30 } },
    { id: 'to-square', kind: 'warp', label: '前往 广场', x: 32, y: 2, target: 'square', spawn: { x: 32, y: 46 } },
  ];
  return buildSpec({
    region: 'town',
    tiles: townTiles(),
    buildings,
    interactables,
    start: { x: 32, y: 31 },
  });
}

function buildShop(): WorldMapData {
  const buildings: BuildingDef[] = [
    { id: 'shop-house', label: '杂货店', x: 22, y: 8, w: 10, h: 6, roof: '#24557a', wall: '#c98f6a', doorX: 26, doorY: 14 },
    { id: 'shop-shed', label: '仓库', x: 4, y: 10, w: 5, h: 4, roof: '#7a4a3a', wall: '#c98f6a', doorX: 6, doorY: 14 },
  ];
  const interactables: Interactable[] = [
    { id: 'shop', kind: 'shop', label: '种子店', x: 26, y: 14 },
    { id: 'to-town', kind: 'warp', label: '回到 镇中心', x: 32, y: 44, target: 'town', spawn: { x: 9, y: 26 } },
  ];
  return buildSpec({
    region: 'shop',
    tiles: shopTiles(),
    buildings,
    interactables,
    start: { x: 26, y: 20 },
  });
}

function buildTavern(): WorldMapData {
  const buildings: BuildingDef[] = [
    { id: 'tavern-house', label: '酒馆', x: 22, y: 8, w: 10, h: 6, roof: '#b5322c', wall: '#c98f6a', doorX: 26, doorY: 14 },
  ];
  const interactables: Interactable[] = [
    { id: 'to-town', kind: 'warp', label: '回到 镇中心', x: 32, y: 44, target: 'town', spawn: { x: 43, y: 26 } },
  ];
  return buildSpec({
    region: 'tavern',
    tiles: tavernTiles(),
    buildings,
    interactables,
    start: { x: 26, y: 20 },
  });
}

function buildRiver(): WorldMapData {
  const buildings: BuildingDef[] = [
    { id: 'chao-house', label: '阿潮家', x: 8, y: 14, w: 5, h: 4, roof: '#7a4a3a', wall: '#c98f6a', doorX: 10, doorY: 18 },
  ];
  const interactables: Interactable[] = [
    {
      id: 'to-town',
      kind: 'warp',
      label: '回到 镇中心',
      x: 60,
      y: 30,
      target: 'town',
      spawn: { x: 59, y: 32 },
    },
  ];
  return buildSpec({
    region: 'river',
    tiles: riverTiles(),
    buildings,
    interactables,
    start: { x: 57, y: 30 },
  });
}

function buildSquare(): WorldMapData {
  const buildings: BuildingDef[] = [
    { id: 'church', label: '教堂', x: 40, y: 8, w: 8, h: 6, roof: '#4a5a8a', wall: '#e0d8c0', doorX: 43, doorY: 14 },
  ];
  const interactables: Interactable[] = [
    { id: 'festival', kind: 'festival', label: '春分集市', x: 32, y: 32 },
    { id: 'to-town', kind: 'warp', label: '回到 镇中心', x: 32, y: 60, target: 'town', spawn: { x: 32, y: 3 } },
  ];
  for (let i = 0; i < STALL_CROPS.length; i += 1) {
    interactables.push({
      id: `stall-${STALL_CROPS[i]}`,
      kind: 'stall',
      label: STALL_CROPS[i],
      x: 22 + i * 2,
      y: 36,
      crop: STALL_CROPS[i],
    });
  }
  return buildSpec({
    region: 'square',
    tiles: squareTiles(),
    buildings,
    interactables,
    start: { x: 32, y: 46 },
  });
}

const REGION_BUILDERS: Record<RegionId, () => WorldMapData> = {
  farm: buildFarm,
  town: buildTown,
  shop: buildShop,
  tavern: buildTavern,
  river: buildRiver,
  square: buildSquare,
};

const mapCache = new Map<RegionId, WorldMapData>();

export function getRegionMap(region: RegionId): WorldMapData {
  let map = mapCache.get(region);
  if (!map) {
    map = REGION_BUILDERS[region]();
    mapCache.set(region, map);
  }
  return map;
}

// 地面、建筑用 Kenney CC0 tile 图集绘制；水面动画、雨、夜色仍用 Graphics。

import Phaser from 'phaser';
import { regionTiles } from '../sim/regions';
import type { CropId, GameState, RegionId, Season } from '../sim/state';
import type { SimBridge } from '../ui/simBridge';
import { TILES_KEY } from './atlas';
import { PALETTE, SEASON_TINTS, seasonGrass, hex } from './palette';
import {
  MAP_SIZE,
  TILE,
  inBounds,
  mapIndex,
  stateTileKey,
  type BuildingDef,
  type WorldMapData,
} from './worldMap';

const C = {
  grassDark: hex(PALETTE.grass[0]),
  grass: hex(PALETTE.grass[1]),
  grassLight: hex(PALETTE.grass[2]),
  waterDark: hex(PALETTE.water[0]),
  water: hex(PALETTE.water[1]),
  waterLight: hex(PALETTE.water[2]),
  waterFoam: hex(PALETTE.water[3]),
};

const GRASS_FRAMES = ['grass0', 'grass1', 'farmGrass0', 'farmGrass1', 'farmGrass2'];
const DIRT_FRAMES = ['dirt0', 'dirt1', 'dirt2', 'dirt3'];
const CROPS: readonly CropId[] = ['parsnip', 'potato', 'strawberry', 'blueberry', 'corn', 'pumpkin'];

export function grassColorsFor(season: Season): GrassColors {
  const palette = seasonGrass(season);
  return {
    dark: hex(palette[0]),
    mid: hex(palette[1]),
    light: hex(palette[2]),
    tip: hex(palette[3]),
  };
}

export function seasonTint(season: Season): number {
  return SEASON_TINTS[season];
}

function hash2(x: number, y: number): number {
  let h = Math.imul(x * 374761393 + y * 668265263, 1274126177);
  h ^= h >>> 13;
  h = Math.imul(h, 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

export interface GrassColors {
  dark: number;
  mid: number;
  light: number;
  tip: number;
}

type Stamp = (frame: string, px: number, py: number) => void;

function stamper(rt: Phaser.GameObjects.RenderTexture): Stamp {
  return (frame, px, py) => {
    rt.stamp(TILES_KEY, frame, px, py, { originX: 0, originY: 0 });
  };
}

function grassFrame(x: number, y: number): string {
  const h = hash2(x, y);
  if (h % 97 === 0) return 'flowers';
  return GRASS_FRAMES[h % GRASS_FRAMES.length];
}

function drawTile(
  stamp: Stamp,
  map: WorldMapData,
  x: number,
  y: number,
  kind: string,
): void {
  const px = x * TILE;
  const py = y * TILE;
  const h = hash2(x, y);
  switch (kind) {
    case 'path':
      if ((map.region === 'square' || map.region === 'river') && h % 5 === 0) stamp('cobble', px, py);
      else stamp(DIRT_FRAMES[h % DIRT_FRAMES.length], px, py);
      break;
    case 'bridge':
      stamp('planks', px, py);
      break;
    case 'soil':
      stamp('soil', px, py);
      break;
    case 'stone':
      stamp(grassFrame(x, y), px, py);
      stamp('stone', px, py);
      break;
    case 'flowerbed':
      stamp(grassFrame(x, y), px, py);
      stamp(h % 3 === 0 ? 'sunflower' : 'flowers', px, py);
      break;
    case 'water':
      stamp('grass0', px, py);
      break;
    case 'tree':
    case 'grass':
    default:
      stamp(grassFrame(x, y), px, py);
  }
}

export function roofRowsFor(b: BuildingDef): number {
  return Math.max(1, Math.round(b.h * 0.42));
}

function roofFrames(b: BuildingDef): [string, string] {
  return ['#24557a', '#3f7a5a', '#3f6a4a', '#4a5a8a'].includes(b.roof)
    ? ['roofBlue0', 'roofBlue1']
    : ['roofRed0', 'roofRed1'];
}

function wallFrames(b: BuildingDef): [string, string] {
  return ['#d8c8a0', '#e0d8c0', '#b0a898'].includes(b.wall)
    ? ['wallPlaster0', 'wallPlaster1']
    : ['wallWood0', 'wallWood1'];
}

function drawBuilding(stamp: Stamp, b: BuildingDef): void {
  const roof = roofFrames(b);
  const wall = wallFrames(b);
  const roofRows = roofRowsFor(b);
  for (let ry = 0; ry < roofRows; ry += 1) {
    for (let rx = 0; rx < b.w; rx += 1) {
      stamp(roof[(rx + ry) % 2], (b.x + rx) * TILE, (b.y + ry) * TILE);
    }
  }
  for (let ry = roofRows; ry < b.h; ry += 1) {
    for (let rx = 0; rx < b.w; rx += 1) {
      stamp(wall[(rx + ry) % 2], (b.x + rx) * TILE, (b.y + ry) * TILE);
    }
  }
  stamp('door', b.doorX * TILE, b.doorY * TILE);
  const winX = b.x + 1;
  const winY = b.y + roofRows;
  if (winY < b.y + b.h && !(winX === b.doorX && winY === b.doorY)) {
    stamp('window', winX * TILE, winY * TILE);
  }
}

function drawFestivalDecor(stamp: Stamp, map: WorldMapData): void {
  for (const it of map.interactables) {
    if (it.kind === 'stall') stamp('crate', it.x * TILE, it.y * TILE);
  }
  for (const [fx, fy] of [
    [12, 24], [51, 24], [12, 40], [51, 40], [32, 6], [32, 58],
  ] as const) {
    stamp('sunflower', fx * TILE, fy * TILE);
  }
}

export function drawGround(
  rt: Phaser.GameObjects.RenderTexture,
  map: WorldMapData,
  state: GameState | null = null,
  season: Season | null = null,
  festival = false,
): void {
  rt.clear();
  const stamp = stamper(rt);
  for (let y = 0; y < MAP_SIZE; y += 1) {
    for (let x = 0; x < MAP_SIZE; x += 1) {
      const index = mapIndex(x, y);
      const override = state?.tiles?.[stateTileKey(map.region, x, y)]?.kind;
      drawTile(stamp, map, x, y, override ?? map.tiles[index]);
    }
  }
  for (const b of map.buildings) drawBuilding(stamp, b);
  if (festival && map.region === 'square') drawFestivalDecor(stamp, map);
  rt.setTint(season === null ? 0xffffff : seasonTint(season));
  rt.render();
}

/** 水面：底色 + 岸线 + 2 帧波光。每帧整片重画。 */
export function drawWaterFrame(
  g: Phaser.GameObjects.Graphics,
  map: WorldMapData,
  frame: number,
): void {
  g.clear();
  const shift = frame === 0 ? 0 : 4;
  for (let y = 0; y < MAP_SIZE; y += 1) {
    for (let x = 0; x < MAP_SIZE; x += 1) {
      if (map.tiles[mapIndex(x, y)] !== 'water') continue;
      const px = x * TILE;
      const py = y * TILE;
      const h = hash2(x, y);
      const edge = map.tiles[mapIndex(x, y - 1)] !== 'water';
      const left = x > 0 && map.tiles[mapIndex(x - 1, y)] !== 'water';
      const right = x < MAP_SIZE - 1 && map.tiles[mapIndex(x + 1, y)] !== 'water';
      const bottom = y < MAP_SIZE - 1 && map.tiles[mapIndex(x, y + 1)] !== 'water';
      g.fillStyle(C.water, 1);
      g.fillRect(px, py, TILE, TILE);
      g.fillStyle(C.waterDark, 0.75);
      g.fillRect(px, py + TILE - 3, TILE, 3);
      g.fillStyle(C.waterLight, 1);
      if (edge) g.fillRect(px, py, TILE, 1);
      if (left) g.fillRect(px, py, 1, TILE);
      if (right) g.fillRect(px + TILE - 1, py, 1, TILE);
      if (bottom) g.fillRect(px, py + TILE - 1, TILE, 1);
      g.fillStyle(C.waterFoam, 0.55);
      const wx = px + ((h % 8) + shift) % 12;
      const wy = py + 4 + ((h >>> 4) % 7);
      g.fillRect(wx, wy, 4, 1);
    }
  }
}

function dropFrame(item: string): string {
  if (item === 'wood') return 'branch';
  if (item === 'stone') return 'stone';
  if ((CROPS as readonly string[]).includes(item)) return `${item}3`;
  return 'crate';
}

export function drawCropsLayer(
  rt: Phaser.GameObjects.RenderTexture,
  bridge: SimBridge,
  region: RegionId,
): void {
  rt.clear();
  const stamp = stamper(rt);
  for (const entry of regionTiles(bridge.state, region)) {
    const { x, y, tile } = entry;
    if (!inBounds(x, y)) continue;
    const px = x * TILE;
    const py = y * TILE;
    if (tile.tilled) stamp(tile.watered ? 'soilWet' : 'soil', px, py);
    if (tile.crop) {
      const stage = Math.min(3, Math.max(0, tile.crop.stage));
      stamp(`${tile.crop.crop}${stage}`, px, py);
    }
  }
  for (const drop of bridge.drops()) {
    if (drop.region !== region) continue;
    if (!inBounds(drop.x, drop.y)) continue;
    stamp(dropFrame(drop.item), drop.x * TILE, drop.y * TILE);
  }
  rt.render();
}

export function drawRain(
  g: Phaser.GameObjects.Graphics,
  frame: number,
  width: number,
  height: number,
): void {
  g.clear();
  g.lineStyle(1, 0x9fd9d4, 0.55);
  const shift = frame === 0 ? 0 : 6;
  for (let i = 0; i < 60; i += 1) {
    const x = (i * 97 + shift * 13) % width;
    const y = (i * 53 + shift * 17) % height;
    g.lineBetween(x, y, x - 2, y + 5);
  }
  g.fillStyle(0x16324f, 0.18);
  g.fillRect(0, 0, width, height);
}

export function drawNightOverlay(
  overlay: Phaser.GameObjects.Rectangle,
  minutes: number,
): void {
  let alpha = 0;
  if (minutes >= 18 * 60) {
    alpha = Math.min(0.35, ((minutes - 18 * 60) / (3 * 60)) * 0.35);
  }
  overlay.setAlpha(alpha);
}

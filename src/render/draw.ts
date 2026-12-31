// 地面、建筑、水面、作物图层的程序化绘制。

import Phaser from 'phaser';
import { regionTiles } from '../sim/regions';
import type { CropId, GameState, RegionId, Season } from '../sim/state';
import type { SimBridge } from '../ui/simBridge';
import { PALETTE, SEASON_TINTS, seasonGrass, hex } from './palette';
import { MAP_SIZE, TILE, inBounds, mapIndex, kindAt, stateTileKey, type WorldMapData } from './worldMap';

const C = {
  grassDark: hex(PALETTE.grass[0]),
  grass: hex(PALETTE.grass[1]),
  grassLight: hex(PALETTE.grass[2]),
  grassTip: hex(PALETTE.grass[3]),
  earthDarkest: hex(PALETTE.earth[0]),
  earthDark: hex(PALETTE.earth[1]),
  earth: hex(PALETTE.earth[2]),
  earthLight: hex(PALETTE.earth[3]),
  waterDark: hex(PALETTE.water[0]),
  water: hex(PALETTE.water[1]),
  waterLight: hex(PALETTE.water[2]),
  waterFoam: hex(PALETTE.water[3]),
  outline: hex(PALETTE.outline),
  cream: hex(PALETTE.cream),
  flower: hex(PALETTE.seasonSpring),
  window: hex(PALETTE.seasonSummer),
};

const CROP_COLORS: Record<CropId, number> = {
  parsnip: hex('#e9d9a0'),
  potato: hex('#b08050'),
  strawberry: hex('#d94a4a'),
  blueberry: hex('#4a6fd9'),
  corn: hex('#ffd54a'),
  pumpkin: hex('#e07a3a'),
};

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

function defaultGrass(): GrassColors {
  return { dark: C.grassDark, mid: C.grass, light: C.grassLight, tip: C.grassTip };
}

function drawGrassTile(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  grass: GrassColors = defaultGrass(),
): void {
  const px = x * TILE;
  const py = y * TILE;
  const h = hash2(x, y);
  const patch = h % 7;
  g.fillStyle(patch === 0 ? grass.dark : patch < 3 ? grass.light : grass.mid, 1);
  g.fillRect(px, py, TILE, TILE);
  // 草叶细节
  const tx = px + (h >>> 3) % 13;
  const ty = py + (h >>> 7) % 12;
  g.fillStyle((h & 1) === 0 ? grass.dark : grass.tip, 0.9);
  g.fillRect(tx, ty, 1, 2);
  g.fillRect(tx + 3, (ty + 5) % TILE + py, 1, 1);
}

function drawPathTile(g: Phaser.GameObjects.Graphics, x: number, y: number, tile: number): void {
  const px = x * TILE;
  const py = y * TILE;
  g.fillStyle(tile, 1);
  g.fillRect(px, py, TILE, TILE);
  const h = hash2(x * 3, y * 5);
  g.fillStyle(C.earth, 0.55);
  g.fillRect(px + (h % 12), py + ((h >>> 4) % 12), 2, 1);
  g.fillRect(px + ((h >>> 8) % 13), py + ((h >>> 12) % 13), 1, 1);
  g.fillStyle(C.earthLight, 0.35);
  g.fillRect(px + ((h >>> 16) % 14), py + ((h >>> 20) % 14), 1, 1);
}

function drawWaterTile(g: Phaser.GameObjects.Graphics, map: WorldMapData, x: number, y: number): void {
  const px = x * TILE;
  const py = y * TILE;
  g.fillStyle(C.water, 1);
  g.fillRect(px, py, TILE, TILE);
  g.fillStyle(C.waterDark, 0.75);
  g.fillRect(px, py + TILE - 3, TILE, 3);
  // 岸线高光
  g.fillStyle(C.waterLight, 1);
  if (kindAt(map, x, y - 1) !== 'water') g.fillRect(px, py, TILE, 1);
  if (kindAt(map, x - 1, y) !== 'water') g.fillRect(px, py, 1, TILE);
  if (kindAt(map, x + 1, y) !== 'water') g.fillRect(px + TILE - 1, py, 1, TILE);
  if (kindAt(map, x, y + 1) !== 'water') g.fillRect(px, py + TILE - 1, TILE, 1);
  const h = hash2(x, y);
  g.fillStyle(C.waterLight, 0.6);
  g.fillRect(px + (h % 10) + 2, py + ((h >>> 5) % 10) + 2, 4, 1);
}

function drawBridgeTile(g: Phaser.GameObjects.Graphics, x: number, y: number): void {
  const px = x * TILE;
  const py = y * TILE;
  g.fillStyle(C.earth, 1);
  g.fillRect(px, py, TILE, TILE);
  g.fillStyle(C.earthDark, 1);
  for (let i = 0; i < TILE; i += 4) {
    g.fillRect(px, py + i, TILE, 1);
  }
  g.fillStyle(C.earthDarkest, 1);
  g.fillRect(px, py, 2, TILE);
  g.fillRect(px + TILE - 2, py, 2, TILE);
}

function drawSoilTile(g: Phaser.GameObjects.Graphics, x: number, y: number): void {
  const px = x * TILE;
  const py = y * TILE;
  g.fillStyle(C.earthLight, 1);
  g.fillRect(px, py, TILE, TILE);
  g.fillStyle(C.earth, 0.8);
  for (let i = 2; i < TILE; i += 4) {
    g.fillRect(px, py + i, TILE, 1);
  }
  g.fillStyle(C.earthDark, 0.5);
  g.fillRect(px, py, 1, TILE);
  g.fillRect(px + TILE - 1, py, 1, TILE);
}

function drawStoneTile(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  grass: GrassColors = defaultGrass(),
): void {
  drawGrassTile(g, x, y, grass);
  const px = x * TILE;
  const py = y * TILE;
  g.fillStyle(C.outline, 1);
  g.fillRect(px + 3, py + 5, 10, 8);
  g.fillRect(px + 4, py + 4, 8, 10);
  g.fillStyle(hex(PALETTE.seasonWinter), 1);
  g.fillRect(px + 4, py + 5, 8, 7);
  g.fillStyle(C.waterFoam, 0.8);
  g.fillRect(px + 5, py + 6, 3, 2);
}

function drawFlowerbedTile(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  grass: GrassColors = defaultGrass(),
): void {
  drawGrassTile(g, x, y, grass);
  const px = x * TILE;
  const py = y * TILE;
  g.fillStyle(C.earth, 1);
  g.fillRect(px + 1, py + 2, TILE - 2, TILE - 4);
  const h = hash2(x + 9, y + 4);
  g.fillStyle(C.flower, 1);
  g.fillRect(px + 3 + (h % 4), py + 4 + ((h >>> 4) % 4), 2, 2);
  g.fillStyle(C.cream, 1);
  g.fillRect(px + 9 - (h % 3), py + 8 - ((h >>> 5) % 3), 2, 2);
}

function drawBuilding(g: Phaser.GameObjects.Graphics, map: WorldMapData): void {
  for (const b of map.buildings) {
    const px = b.x * TILE;
    const py = b.y * TILE;
    const w = b.w * TILE;
    const h = b.h * TILE;
    const roofH = Math.round(h * 0.42);

    // 阴影
    g.fillStyle(C.outline, 0.28);
    g.fillRect(px + 3, py + 4, w, h);

    // 墙
    g.fillStyle(hex(b.wall), 1);
    g.fillRect(px, py + roofH, w, h - roofH);
    g.fillStyle(C.outline, 1);
    g.fillRect(px, py + roofH, w, 1);
    g.fillRect(px, py + roofH, 1, h - roofH);
    g.fillRect(px + w - 1, py + roofH, 1, h - roofH);
    g.fillRect(px, py + h - 1, w, 1);

    // 屋顶
    g.fillStyle(hex(b.roof), 1);
    g.fillRect(px - 2, py, w + 4, roofH);
    g.fillStyle(C.outline, 1);
    g.fillRect(px - 2, py, w + 4, 1);
    g.fillRect(px - 2, py + roofH - 1, w + 4, 1);
    g.fillStyle(C.outline, 0.4);
    for (let ry = py + 5; ry < py + roofH - 2; ry += 5) {
      g.fillRect(px, ry, w, 1);
    }

    // 门
    const dx = b.doorX * TILE;
    const dy = b.doorY * TILE;
    g.fillStyle(C.earthDark, 1);
    g.fillRect(dx + 3, dy + 2, 10, 14);
    g.fillStyle(C.earthDarkest, 1);
    g.fillRect(dx + 3, dy + 2, 10, 1);
    g.fillRect(dx + 7, dy + 2, 1, 14);
    g.fillStyle(hex(PALETTE.seasonSummer), 1);
    g.fillRect(dx + 10, dy + 9, 1, 2);

    // 窗：门两侧各一扇
    const winY = py + roofH + 4;
    for (const winX of [px + 4, px + w - 12]) {
      if (Math.abs(winX - dx) < 14) continue;
      g.fillStyle(C.earthDark, 1);
      g.fillRect(winX - 1, winY - 1, 10, 8);
      g.fillStyle(C.window, 1);
      g.fillRect(winX, winY, 8, 6);
      g.fillStyle(C.earthDark, 1);
      g.fillRect(winX + 3, winY, 1, 6);
      g.fillRect(winX, winY + 2, 8, 1);
    }
  }
}

export function drawGround(
  g: Phaser.GameObjects.Graphics,
  map: WorldMapData,
  state: GameState | null = null,
  season: Season | null = null,
): void {
  g.clear();
  const grass = season === null ? defaultGrass() : grassColorsFor(season);
  for (let y = 0; y < MAP_SIZE; y += 1) {
    for (let x = 0; x < MAP_SIZE; x += 1) {
      const index = mapIndex(x, y);
      const override = state?.tiles?.[stateTileKey(map.region, x, y)]?.kind;
      const kind = override ?? map.tiles[index];
      switch (kind) {
        case 'grass':
          drawGrassTile(g, x, y, grass);
          break;
        case 'path':
          drawPathTile(g, x, y, C.earthLight);
          break;
        case 'water':
          drawWaterTile(g, map, x, y);
          break;
        case 'bridge':
          drawBridgeTile(g, x, y);
          break;
        case 'soil':
          drawSoilTile(g, x, y);
          break;
        case 'stone':
          drawStoneTile(g, x, y, grass);
          break;
        case 'flowerbed':
          drawFlowerbedTile(g, x, y, grass);
          break;
        case 'tree':
          drawGrassTile(g, x, y, grass);
          break;
        default:
          drawGrassTile(g, x, y, grass);
      }
    }
  }
  drawBuilding(g, map);
}

export function drawWaterFrame(
  g: Phaser.GameObjects.Graphics,
  map: WorldMapData,
  frame: number,
): void {
  g.clear();
  const shift = frame === 0 ? 0 : 4;
  g.fillStyle(C.waterFoam, 0.55);
  for (let y = 0; y < MAP_SIZE; y += 1) {
    for (let x = 0; x < MAP_SIZE; x += 1) {
      if (map.tiles[mapIndex(x, y)] !== 'water') continue;
      const px = x * TILE;
      const py = y * TILE;
      const h = hash2(x, y);
      const wx = px + ((h % 8) + shift) % 12;
      const wy = py + 4 + ((h >>> 4) % 7);
      g.fillRect(wx, wy, 4, 1);
    }
  }
}

function drawCrop(
  g: Phaser.GameObjects.Graphics,
  px: number,
  py: number,
  cropId: CropId,
  stage: number,
): void {
  const cx = px + 8;
  const base = py + 14;
  const green = C.grassLight;
  const leaf = C.grassTip;
  if (stage <= 0) {
    g.fillStyle(leaf, 1);
    g.fillRect(cx - 1, base - 3, 2, 3);
    g.fillStyle(green, 1);
    g.fillRect(cx - 3, base - 4, 2, 1);
    g.fillRect(cx + 1, base - 4, 2, 1);
    return;
  }
  const height = stage === 1 ? 5 : stage === 2 ? 8 : stage === 3 ? 11 : 13;
  g.fillStyle(C.earthDark, 1);
  g.fillRect(cx - 1, base - height, 2, height);
  g.fillStyle(green, 1);
  g.fillRect(cx - 3, base - height + 1, 2, 3);
  g.fillRect(cx + 1, base - height + 2, 2, 3);
  g.fillStyle(leaf, 1);
  g.fillRect(cx - 4, base - Math.round(height / 2), 3, 2);
  g.fillRect(cx + 1, base - Math.round(height / 2), 3, 2);
  if (stage >= 4) {
    g.fillStyle(CROP_COLORS[cropId], 1);
    g.fillRect(cx - 3, base - height - 3, 6, 4);
    g.fillStyle(C.outline, 0.8);
    g.fillRect(cx - 3, base - height - 3, 6, 1);
  }
}

export function drawCropsLayer(
  g: Phaser.GameObjects.Graphics,
  bridge: SimBridge,
  region: RegionId,
): void {
  g.clear();
  for (const entry of regionTiles(bridge.state, region)) {
    const { x, y, tile } = entry;
    if (!inBounds(x, y)) continue;
    const px = x * TILE;
    const py = y * TILE;
    if (tile.tilled) {
      g.fillStyle(tile.watered ? C.earthDarkest : C.earthDark, 1);
      g.fillRect(px, py, TILE, TILE);
      g.fillStyle(C.earthDarkest, tile.watered ? 0.6 : 0.9);
      for (let i = 3; i < TILE; i += 4) {
        g.fillRect(px, py + i, TILE, 1);
      }
      if (tile.watered) {
        g.fillStyle(C.waterLight, 0.55);
        g.fillRect(px + 2, py + 2, 2, 1);
        g.fillRect(px + 10, py + 7, 2, 1);
        g.fillRect(px + 5, py + 12, 2, 1);
      }
    }
    if (tile.crop) {
      drawCrop(g, px, py, tile.crop.crop, tile.crop.stage);
    }
  }
}

export function drawDropsLayer(
  g: Phaser.GameObjects.Graphics,
  bridge: SimBridge,
  region: RegionId,
): void {
  g.clear();
  for (const drop of bridge.drops()) {
    if (drop.region !== region) continue;
    const px = drop.x * TILE;
    const py = drop.y * TILE;
    const fill =
      drop.item === 'wood'
        ? C.earth
        : drop.item === 'stone'
          ? hex(PALETTE.seasonWinter)
          : C.cream;
    g.fillStyle(C.outline, 0.8);
    g.fillRect(px + 5, py + 10, 7, 4);
    g.fillStyle(fill, 1);
    g.fillRect(px + 6, py + 11, 5, 2);
  }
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

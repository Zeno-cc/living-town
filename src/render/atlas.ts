// 图集帧注册：tiles.png / characters.png 由 tools/ingest-assets.mjs 生成，atlas.json 给出帧表。

import Phaser from 'phaser';

export const TILES_KEY = 'tiles';
export const CHARS_KEY = 'chars';
export const ATLAS_JSON_KEY = 'atlas';

export interface AtlasData {
  tile: number;
  cols: number;
  frames: Record<string, [number, number]>;
  charW: number;
  charH: number;
  charFrames?: number;
  rows: Record<string, number>;
  dirs: string[];
}

export function registerAtlas(scene: Phaser.Scene): void {
  const data = scene.cache.json.get(ATLAS_JSON_KEY) as AtlasData | undefined;
  if (!data) return;
  const tiles = scene.textures.get(TILES_KEY);
  for (const [name, [col, row]] of Object.entries(data.frames)) {
    if (!tiles.has(name)) tiles.add(name, 0, col * data.tile, row * data.tile, data.tile, data.tile);
  }
  const chars = scene.textures.get(CHARS_KEY);
  const charFrames = data.charFrames ?? 2;
  for (const [id, row] of Object.entries(data.rows)) {
    data.dirs.forEach((dir, d) => {
      for (let frame = 0; frame < charFrames; frame += 1) {
        const name = `${id}-${dir}-${frame}`;
        if (!chars.has(name)) {
          chars.add(name, 0, (d * charFrames + frame) * data.charW, row * data.charH, data.charW, data.charH);
        }
      }
    });
  }
}

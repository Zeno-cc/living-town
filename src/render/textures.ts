// 像素小人帧名与树帧选择；图集帧在 PreloadScene 里由 atlas.json 注册。

import type { Facing } from '../sim/state';

export { CHARS_KEY, TILES_KEY } from './atlas';

export const TREE_FRAMES = ['treeBig', 'treeRound', 'treePine'] as const;

/** 每个方向 4 帧行走：原地、迈右腿、原地、迈左腿。 */
export const WALK_FRAMES = 4;

export function playerTextureKey(facing: Facing, frame: number): string {
  return `player-${facing}-${frame}`;
}

export function npcTextureKey(id: string, facing: Facing, frame: number): string {
  return `${id}-${facing}-${frame}`;
}

const NPC_FACINGS: Facing[] = ['down', 'left', 'right', 'up'];

/** 居民朝向按 id 固定散开，同屏时不至于全朝下。 */
export function npcFacing(id: string): Facing {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return NPC_FACINGS[h % NPC_FACINGS.length];
}

export function treeFrame(x: number, y: number): string {
  const h = (Math.imul(x * 73856093 ^ y * 19349663, 83492791) >>> 0) % 100;
  if (h < 18) return 'treePine';
  if (h < 48) return 'treeRound';
  return 'treeBig';
}

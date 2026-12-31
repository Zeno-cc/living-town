// 程序化占位贴图：玩家 4 方向 × 2 帧、3 位居民、树。不依赖外部素材。

import Phaser from 'phaser';
import type { Facing } from '../sim/state';
import { PALETTE, hex } from './palette';

const OUTLINE = hex(PALETTE.outline);
const SKIN = hex(PALETTE.ui[3]);
const HAIR = hex(PALETTE.earth[1]);
const SHIRT = hex(PALETTE.ui[2]);
const PANTS = hex(PALETTE.water[1]);

export const PLAYER_TEXTURE_PREFIX = 'player';
export const TREE_TEXTURE = 'tree';
export const NPC_TEXTURE_PREFIX = 'npc';

const NPC_SHIRTS: Record<string, number> = {
  alan: hex(PALETTE.seasonSpring),
  suhe: hex('#8fbf5f'),
  zhoutang: hex(PALETTE.water[2]),
  laomai: hex(PALETTE.seasonAutumn),
  achao: hex(PALETTE.water[3]),
  linyan: hex(PALETTE.seasonWinter),
  shisan: hex(PALETTE.earth[3]),
  xiaoman: hex(PALETTE.seasonSummer),
  baizhi: hex('#4f8f4a'),
  axun: hex('#8fbf5f'),
  wenyuan: hex('#24557a'),
  age: hex('#b08050'),
};

function makeTexture(
  scene: Phaser.Scene,
  key: string,
  width: number,
  height: number,
  draw: (g: Phaser.GameObjects.Graphics) => void,
): void {
  if (scene.textures.exists(key)) return;
  const g = scene.add.graphics();
  draw(g);
  g.generateTexture(key, width, height);
  g.destroy();
}

function drawPerson(
  g: Phaser.GameObjects.Graphics,
  facing: Facing,
  frame: number,
  shirt: number,
): void {
  // 16×24，脚底在 y=23。先画 1px 深棕描边，再画本体。
  const px = (x: number, y: number, w: number, h: number, color: number) => {
    g.fillStyle(color, 1);
    g.fillRect(x, y, w, h);
  };

  // 描边轮廓
  px(4, 2, 8, 9, OUTLINE);
  px(3, 11, 10, 8, OUTLINE);
  px(3, 19, 10, 5, OUTLINE);

  // 头
  px(5, 3, 6, 7, SKIN);
  if (facing === 'up') {
    px(5, 3, 6, 5, HAIR);
  } else {
    px(5, 3, 6, 2, HAIR);
    if (facing === 'left') {
      px(5, 3, 2, 6, HAIR);
      px(5, 7, 1, 1, OUTLINE);
    } else if (facing === 'right') {
      px(9, 3, 2, 6, HAIR);
      px(10, 7, 1, 1, OUTLINE);
    } else {
      px(6, 7, 1, 1, OUTLINE);
      px(9, 7, 1, 1, OUTLINE);
    }
  }

  // 身体
  px(4, 11, 8, 7, shirt);
  px(4, 11, 8, 1, OUTLINE);
  if (facing === 'left' || facing === 'right') {
    px(facing === 'left' ? 3 : 11, 12, 2, 5, SKIN);
  } else {
    px(3, 12, 1, 5, SKIN);
    px(12, 12, 1, 5, SKIN);
  }

  // 腿：两帧交替
  const legShift = frame === 1 ? 1 : 0;
  if (facing === 'left' || facing === 'right') {
    px(4 + (facing === 'right' ? 2 : 0) + legShift, 19, 3, 4, PANTS);
    px(4 + (facing === 'left' ? 3 : 0) - legShift, 19, 3, 4, PANTS);
  } else {
    px(4, 19, 3, 4 + 0, PANTS);
    px(9, 19, 3, 4, PANTS);
    if (legShift === 1) {
      g.fillStyle(hex(PALETTE.ui[0]), 1);
      g.fillRect(4, 22, 3, 1);
    } else {
      g.fillStyle(hex(PALETTE.ui[0]), 1);
      g.fillRect(9, 22, 3, 1);
    }
  }
}

function drawTree(g: Phaser.GameObjects.Graphics): void {
  const trunk = hex(PALETTE.earth[2]);
  const dark = hex(PALETTE.grass[0]);
  const mid = hex(PALETTE.grass[1]);
  const light = hex(PALETTE.grass[2]);
  g.fillStyle(trunk, 1);
  g.fillRect(7, 16, 2, 7);
  g.fillStyle(dark, 1);
  g.fillRect(3, 5, 10, 12);
  g.fillRect(5, 2, 6, 16);
  g.fillStyle(mid, 1);
  g.fillRect(4, 5, 8, 10);
  g.fillStyle(light, 1);
  g.fillRect(5, 5, 4, 3);
  g.fillRect(8, 9, 2, 2);
}

export function buildTextures(scene: Phaser.Scene): void {
  const facings: Facing[] = ['down', 'up', 'left', 'right'];
  for (const facing of facings) {
    for (const frame of [0, 1]) {
      makeTexture(scene, `${PLAYER_TEXTURE_PREFIX}-${facing}-${frame}`, 16, 24, (g) => {
        drawPerson(g, facing, frame, SHIRT);
      });
    }
  }
  for (const [id, shirt] of Object.entries(NPC_SHIRTS)) {
    makeTexture(scene, `${NPC_TEXTURE_PREFIX}-${id}`, 16, 24, (g) => {
      drawPerson(g, 'down', 0, shirt);
    });
  }
  makeTexture(scene, TREE_TEXTURE, 16, 24, drawTree);
}

export function playerTextureKey(facing: Facing, frame: number): string {
  return `${PLAYER_TEXTURE_PREFIX}-${facing}-${frame}`;
}

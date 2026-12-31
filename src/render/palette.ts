// 设计文档 §3.2 色板：4 组色阶，每组 4 色。

export const PALETTE = {
  grass: ['#1e3a2a', '#2f5d3a', '#4f8f4a', '#8fbf5f'],
  earth: ['#2a1f1a', '#4a3324', '#7a5233', '#b08050'],
  water: ['#16324f', '#24557a', '#3f8fb0', '#9fd9d4'],
  ui: ['#2a1820', '#7a4a3a', '#c98f6a', '#f4d8b8'],
  cream: '#f4f1d0',
  seasonSpring: '#f2a7b5',
  seasonSummer: '#ffd54a',
  seasonAutumn: '#e07a3a',
  seasonWinter: '#6f8aa6',
  night: '#1b2a4a',
  windowGlow: '#ffb35c',
  outline: '#20141a',
  paper: '#f4ecd8',
  ink: '#2b2320',
  seal: '#b5322c',
} as const;

export function hex(value: string): number {
  return Number.parseInt(value.slice(1), 16);
}

export const SEASON_GRASS: Record<0 | 1 | 2 | 3, readonly [string, string, string, string]> = {
  0: PALETTE.grass,
  1: ['#18351f', '#275c2a', '#3f8a3a', '#7ec45a'],
  2: ['#3a2a1a', '#6a4a24', '#9a7a34', '#c9a24a'],
  3: ['#2a3a4a', '#5a7388', '#8fa8b8', '#d8e8f0'],
};

export const SEASON_TINTS: Record<0 | 1 | 2 | 3, number> = {
  0: 0xffffff,
  1: 0xe8f0d0,
  2: 0xffd0a0,
  3: 0xc8e0f0,
};

export function seasonGrass(season: 0 | 1 | 2 | 3): readonly [string, string, string, string] {
  return SEASON_GRASS[season];
}

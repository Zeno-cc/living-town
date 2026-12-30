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

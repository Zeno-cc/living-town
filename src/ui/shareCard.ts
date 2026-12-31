// M16 每日镇报分享卡：480×270 PNG，可复制或下载。
// 文字全来自 sim/newspaper，画布只在浏览器里创建。

import { NEWSPAPER_HEIGHT, NEWSPAPER_WIDTH } from '../sim/newspaper';
import type { Newspaper } from '../sim/state';

export interface ShareRow {
  text: string;
  x: number;
  y: number;
  size: number;
  color: string;
}

export interface ShareLayout {
  width: number;
  height: number;
  paper: string;
  ink: string;
  rows: ShareRow[];
  seal: ShareRow;
}

export const SHARE_PAPER = '#f4ecd8';
export const SHARE_INK = '#2b2320';
export const SHARE_SEAL = '#a8322a';

export function shareCardLayout(page: Newspaper): ShareLayout {
  return {
    width: NEWSPAPER_WIDTH,
    height: NEWSPAPER_HEIGHT,
    paper: SHARE_PAPER,
    ink: SHARE_INK,
    rows: [
      { text: page.title, x: 24, y: 44, size: 20, color: SHARE_INK },
      { text: page.action, x: 24, y: 100, size: 14, color: SHARE_INK },
      { text: page.rumor, x: 24, y: 150, size: 14, color: SHARE_INK },
      { text: page.tomorrow, x: 24, y: 200, size: 14, color: SHARE_INK },
    ],
    seal: { text: page.seal, x: 384, y: 234, size: 13, color: SHARE_SEAL },
  };
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let current = '';
  for (const char of text) {
    const next = current + char;
    if (ctx.measureText(next).width > maxWidth && current.length > 0) {
      lines.push(current);
      current = char;
    } else {
      current = next;
    }
  }
  if (current.length > 0) lines.push(current);
  return lines;
}

/** 画一张 480×270 的镇报分享卡。 */
export function renderShareCard(page: Newspaper): HTMLCanvasElement {
  const layout = shareCardLayout(page);
  const canvas = document.createElement('canvas');
  canvas.width = layout.width;
  canvas.height = layout.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.fillStyle = layout.paper;
  ctx.fillRect(0, 0, layout.width, layout.height);
  ctx.strokeStyle = layout.ink;
  ctx.lineWidth = 2;
  ctx.strokeRect(8, 8, layout.width - 16, layout.height - 16);
  for (const row of layout.rows) {
    ctx.fillStyle = row.color;
    ctx.font = `${row.size}px monospace`;
    const lines = wrapText(ctx, row.text, layout.width - 48);
    lines.slice(0, 2).forEach((line, index) => {
      ctx.fillText(line, row.x, row.y + index * (row.size + 4));
    });
  }
  ctx.fillStyle = layout.seal.color;
  ctx.font = `${layout.seal.size}px monospace`;
  ctx.textAlign = 'center';
  ctx.strokeStyle = layout.seal.color;
  ctx.beginPath();
  ctx.arc(layout.seal.x, layout.seal.y - 4, 34, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillText(layout.seal.text, layout.seal.x, layout.seal.y);
  ctx.textAlign = 'left';
  return canvas;
}

export function shareCardBlob(page: Newspaper): Promise<Blob | null> {
  return new Promise((resolve) => {
    const canvas = renderShareCard(page);
    if (typeof canvas.toBlob !== 'function') {
      resolve(null);
      return;
    }
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}

export function shareCardFileName(page: Newspaper): string {
  return `living-town-day-${page.day}.png`;
}

export async function copyShareCard(page: Newspaper): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.clipboard || !navigator.clipboard.write) {
    return false;
  }
  try {
    const blob = await shareCardBlob(page);
    if (!blob) return false;
    const item = new ClipboardItem({ 'image/png': blob });
    await navigator.clipboard.write([item]);
    return true;
  } catch {
    return false;
  }
}

export function downloadShareCard(page: Newspaper): boolean {
  const canvas = renderShareCard(page);
  if (typeof canvas.toDataURL !== 'function') return false;
  const link = document.createElement('a');
  link.href = canvas.toDataURL('image/png');
  link.download = shareCardFileName(page);
  link.click();
  return true;
}

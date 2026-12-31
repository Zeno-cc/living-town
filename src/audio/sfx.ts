// Kenney CC0 音效播放（HTMLAudio），以及一键静音。无音频环境（vitest）自动空操作。

import { setMuted as setSynthMuted } from './synth';

export type SfxName =
  | 'hoe'
  | 'water'
  | 'harvest'
  | 'chop'
  | 'footstep-0'
  | 'footstep-1'
  | 'footstep-2'
  | 'page'
  | 'stamp'
  | 'dialog'
  | 'whisper'
  | 'bell';

let muted = false;

export function setSfxMuted(value: boolean): void {
  muted = value;
  setSynthMuted(value);
}

export function isSfxMuted(): boolean {
  return muted;
}

export function toggleSfxMuted(): boolean {
  setSfxMuted(!muted);
  return muted;
}

export function playSfx(name: SfxName, volume = 0.5, rate = 1): void {
  if (muted || typeof Audio === 'undefined') return;
  try {
    const audio = new Audio(`assets/audio/${name}.ogg`);
    audio.volume = Math.max(0, Math.min(1, volume));
    audio.playbackRate = rate;
    void audio.play().catch(() => {});
  } catch {
    // 浏览器禁止自动播放时静默跳过
  }
}

export function playFootstep(step: number): void {
  const variant = ((step % 3) + 3) % 3;
  playSfx(`footstep-${variant}` as SfxName, 0.25, 0.92 + (step % 2) * 0.1);
}

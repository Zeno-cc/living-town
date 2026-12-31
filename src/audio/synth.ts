// WebAudio 合成：三音动机、雨声与留声机 BGM 层（无素材也能用）。
// 浏览器之外（vitest）自动降级为空操作。

export interface SynthOptions {
  wave?: OscillatorType;
  gain?: number;
  duration?: number;
}

type AudioCtor = typeof AudioContext;

function audioContextCtor(): AudioCtor | null {
  if (typeof globalThis === 'undefined') return null;
  const scope = globalThis as unknown as {
    AudioContext?: AudioCtor;
    webkitAudioContext?: AudioCtor;
  };
  return scope.AudioContext ?? scope.webkitAudioContext ?? null;
}

let ctx: AudioContext | null = null;
let muted = false;
let bgmTimer: ReturnType<typeof setInterval> | null = null;
let bgmLayer = 'none';

function ensureContext(): AudioContext | null {
  if (ctx) return ctx;
  const Ctor = audioContextCtor();
  if (!Ctor) return null;
  try {
    ctx = new Ctor();
  } catch {
    ctx = null;
  }
  return ctx;
}

export function setMuted(value: boolean): void {
  muted = value;
}

export function isMuted(): boolean {
  return muted;
}

export function synthNote(freq: number, options: SynthOptions = {}): void {
  if (muted) return;
  const audio = ensureContext();
  if (!audio || !Number.isFinite(freq) || freq <= 0) return;
  const now = audio.currentTime;
  const duration = options.duration ?? 0.18;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = options.wave ?? 'sine';
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(options.gain ?? 0.12, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(audio.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export interface MotifVoiceSpec {
  wave: OscillatorType;
  gain: number;
}

export const VOICE_SPECS: Record<string, MotifVoiceSpec> = {
  accordion: { wave: 'triangle', gain: 0.14 },
  harmonica: { wave: 'square', gain: 0.08 },
  harmonica_door: { wave: 'sine', gain: 0.06 },
  whisper: { wave: 'sine', gain: 0.04 },
};

/** 依次播放三音动机，每音间隔 stepMs。 */
export function playMotif(freqs: readonly number[], voice = 'accordion', stepMs = 170): void {
  const spec = VOICE_SPECS[voice] ?? VOICE_SPECS.accordion;
  freqs.slice(0, 3).forEach((freq, index) => {
    if (typeof setTimeout !== 'function') return;
    setTimeout(() => synthNote(freq, { wave: spec.wave, gain: spec.gain }), index * stepMs);
  });
}

const BGM_PATTERNS: Record<string, number[]> = {
  accordion: [0, 4, 7, 4],
  melodica: [0, 5, 7, 12],
  guitar: [0, 7, 5, 2],
  bass: [0, -5, -2, 0],
};

/** 留声机唱片切换：按层级与 BPM 循环奏一个简单动机。 */
export function startBgm(layer: string, bpm: number): void {
  if (bgmTimer && bgmLayer === layer) return;
  stopBgm();
  bgmLayer = layer;
  const pattern = BGM_PATTERNS[layer] ?? BGM_PATTERNS.accordion;
  const base = 293.66;
  const beat = Math.max(120, Math.round(60_000 / Math.max(40, bpm)));
  let step = 0;
  bgmTimer = setInterval(() => {
    const semitone = pattern[step % pattern.length];
    step += 1;
    synthNote(base * Math.pow(2, semitone / 12), {
      wave: layer === 'bass' ? 'sawtooth' : 'triangle',
      gain: layer === 'bass' ? 0.05 : 0.03,
      duration: 0.4,
    });
  }, beat);
}

export function stopBgm(): void {
  if (bgmTimer) clearInterval(bgmTimer);
  bgmTimer = null;
  bgmLayer = 'none';
}

export function currentLayer(): string {
  return bgmLayer;
}

export function resetSynth(): void {
  stopBgm();
  ctx = null;
  muted = false;
}

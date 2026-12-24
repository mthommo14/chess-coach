// The sounds of the board, made here and not recorded: a wooden knock for a move, a harder one for a capture, and one or
// two quiet notes over it for a check and for the end of a game. No file is fetched and nobody's recording is used.
import { Chess } from 'chess.js';

import { appearance } from '../appearance';

export type Sound = 'move' | 'capture' | 'check' | 'end';

export function soundOf(fen: string, taken: boolean): Sound {
  const chess = new Chess(fen);
  if (chess.isGameOver()) return 'end';
  if (chess.inCheck()) return 'check';
  return taken ? 'capture' : 'move';
}

interface Knock {
  /** When it begins and how fast it dies away, in seconds. */
  readonly at: number;
  readonly fade: number;
  readonly pitch: number;
  readonly loud: number;
  /** How much of it is the rattle of wood, and how much a clear note. */
  readonly wood: number;
}

const KNOCK: Knock = { at: 0, fade: 0.022, pitch: 190, loud: 0.5, wood: 0.5 };
const HARD: Knock = { at: 0, fade: 0.028, pitch: 150, loud: 0.62, wood: 0.65 };
const note = (at: number, pitch: number): Knock => ({ at, fade: 0.11, pitch, loud: 0.14, wood: 0 });

const SOUNDS: Record<Sound, readonly Knock[]> = {
  move: [KNOCK],
  capture: [HARD, { ...KNOCK, at: 0.045, pitch: 230, loud: 0.3 }],
  check: [KNOCK, note(0.03, 660)],
  end: [KNOCK, note(0.06, 440), note(0.2, 330)],
};

/** The wave itself, between -1 and 1. It begins and ends at nothing, or it would click. */
export function waveOf(sound: Sound, rate: number): Float32Array<ArrayBuffer> {
  const parts = SOUNDS[sound];
  const length = Math.max(...parts.map(({ at, fade }) => at + 7 * fade));
  const wave = new Float32Array(Math.ceil(length * rate));
  for (const { at, fade, pitch, loud, wood } of parts) {
    let seed = 7;
    let soft = 0;
    for (let i = Math.floor(at * rate), n = 0; i < wave.length; i++, n++) {
      const t = n / rate;
      seed = (seed * 16807) % 2147483647;
      // Noise with its sharp edge taken off sounds like wood and not like a hiss.
      soft += (seed / 1073741823.5 - 1 - soft) * 0.22;
      const body = Math.sin(2 * Math.PI * pitch * t * (1 - Math.min(0.2, t)));
      const rise = Math.min(1, t / 0.0015);
      wave[i] = wave[i]! + loud * rise * Math.exp(-t / fade) * (body * (1 - wood) + soft * wood * 1.6 * Math.exp(-t / 0.012));
    }
  }
  const tail = Math.floor(0.004 * rate);
  for (let i = 0; i < tail; i++) wave[wave.length - 1 - i] = (wave[wave.length - 1 - i]! * i) / tail;
  return wave;
}

/** Two sounds closer than this are one: somebody is leafing through a game. */
const APART_MS = 70;

let context: AudioContext | null = null;
let before = -Infinity;
const buffers = new Map<Sound, AudioBuffer>();

/** A page may only make a sound once somebody has touched it, so nothing is prepared before the first press or key. */
function wake() {
  if (!appearance().sounds) return;
  context ??= new AudioContext({ latencyHint: 'interactive' });
  if (context.state !== 'running') void context.resume();
}

/** Listens for the first press or key. Gives back how to stop listening. */
export function listenForTouch(): () => void {
  const events = ['pointerdown', 'keydown'] as const;
  for (const name of events) window.addEventListener(name, wake, { capture: true, passive: true });
  return () => events.forEach((name) => window.removeEventListener(name, wake, { capture: true }));
}

export function playSound(sound: Sound) {
  if (!context || context.state !== 'running' || !appearance().sounds || document.hidden) return;
  const now = performance.now();
  if (now - before < APART_MS) return;
  before = now;
  let buffer = buffers.get(sound);
  if (!buffer) {
    const wave = waveOf(sound, context.sampleRate);
    buffer = context.createBuffer(1, wave.length, context.sampleRate);
    buffer.copyToChannel(wave, 0);
    buffers.set(sound, buffer);
  }
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);
  source.start();
}

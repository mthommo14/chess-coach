// The sounds of the board, made here and not recorded: a wooden knock for a move, a harder one for a capture, and one or
// two quiet notes over it for a check, for the end of a game and for a puzzle that is solved. No file is fetched and
// nobody's recording is used. A phone that can shake answers a hand as well.
import { Chess } from 'chess.js';

import { appearance } from '../appearance';

export type Sound = 'move' | 'capture' | 'check' | 'end' | 'solved' | 'tick';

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
  // The two rise, where those of an ending fall.
  solved: [KNOCK, note(0.08, 587), note(0.18, 880)],
  // A mistake that goes by under the finger.
  tick: [{ at: 0, fade: 0.007, pitch: 1150, loud: 0.3, wood: 0.35 }],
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
/** A knock begins this long before its piece has quite stopped: the last pixels of a slide are too slow to see. */
const EARLY_MS = 40;
/** And this long after it, it would be a sound of nothing. Only the first can be so late, while the machine wakes. */
const LATE_MS = 100;
/** How much one knock differs from the next. Ten of the same in a row sound like a machine. */
const VARIES = 0.03;

let context: AudioContext | null = null;
let before = -Infinity;
const buffers = new Map<Sound, AudioBuffer>();

/** The page has been there this long before the sound is made ready. */
const READY_MS = 1500;

/**
 * This alone takes 50 to 150 ms and four times as long on a slow machine, so the first key would be answered that much later.
 * It is done before that, while nothing else is, and says nothing until it is woken.
 */
function ready() {
  if (appearance().sounds && typeof AudioContext === 'function') context ??= new AudioContext({ latencyHint: 'interactive' });
}

/** Over once it is awake, which can take the machine from no time to a second. */
let waking: Promise<void> | null = null;

/** A page may only make a sound once somebody has touched it. */
function wake() {
  ready();
  if (context && context.state !== 'running' && appearance().sounds) waking = context.resume().catch(() => undefined);
}

/** Listens for the first press or key. A finger counts when it is lifted. Gives back how to stop listening. */
export function listenForTouch(): () => void {
  const events = ['pointerdown', 'pointerup', 'keydown'] as const;
  for (const name of events) window.addEventListener(name, wake, { capture: true, passive: true });
  // Safari has only had it for a short time.
  const soon = setTimeout(() => (typeof requestIdleCallback === 'function' ? requestIdleCallback(ready) : ready()), READY_MS);
  return () => {
    clearTimeout(soon);
    events.forEach((name) => window.removeEventListener(name, wake, { capture: true }));
  };
}

/** Plays it when the piece has landed, `after` ms from now. */
export function playSound(sound: Sound, after = 0) {
  if (!context || !appearance().sounds || document.hidden) return;
  const at = performance.now() + Math.max(0, after - EARLY_MS);
  if (Math.abs(at - before) < APART_MS) return;
  if (context.state === 'running') return knock(context, sound, at);
  void waking?.then(() => knock(context!, sound, at));
}

function knock(context: AudioContext, sound: Sound, at: number) {
  const wait = at - performance.now();
  if (context.state !== 'running' || wait < -LATE_MS) return;
  before = at;
  let buffer = buffers.get(sound);
  if (!buffer) {
    const wave = waveOf(sound, context.sampleRate);
    buffer = context.createBuffer(1, wave.length, context.sampleRate);
    buffer.copyToChannel(wave, 0);
    buffers.set(sound, buffer);
  }
  const source = context.createBufferSource();
  source.buffer = buffer;
  if (sound === 'move' || sound === 'capture') source.playbackRate.value = 1 + (2 * Math.random() - 1) * VARIES;
  source.connect(context.destination);
  source.start(context.currentTime + Math.max(0, wait) / 1000);
}

/** A touch to feel, on a phone that can. Whoever wants no sounds wants none of this either. */
export function buzz(ms: number) {
  if (appearance().sounds && 'vibrate' in navigator) navigator.vibrate(ms);
}

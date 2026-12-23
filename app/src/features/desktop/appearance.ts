// The desktop look the player chose, kept in this browser. Read synchronously, so the first paint is
// already in the right colours.
import { useSyncExternalStore } from 'react';

import { HARBOUR, parseHex, PRESETS, type BoardColours, type Scheme } from './palette';

export type PieceSet = 'flat' | 'classic';

export interface Appearance {
  /** Null follows the system until the player picks one. */
  readonly theme: Scheme | null;
  /** A preset's id, or "custom". */
  readonly preset: string;
  readonly board: BoardColours;
  readonly pieces: PieceSet;
  readonly coordinates: boolean;
  readonly highlights: boolean;
  readonly dots: boolean;
  /** Board size as a percentage of the room it has, 70 to 100. */
  readonly size: number;
  /** The rail folded down to its icons. */
  readonly folded: boolean;
}

export const KEY = 'chess-coach.desktop-appearance.v1';
/** Settings saved from this version on carry it. Before it every save wrote the pieces down, picked or not, as Flat. */
const PIECES_ARE_PICKED = 2;

export const DEFAULT_APPEARANCE: Appearance = {
  theme: null,
  preset: HARBOUR.id,
  board: { light: HARBOUR.light, dark: HARBOUR.dark },
  pieces: 'classic',
  coordinates: true,
  highlights: true,
  dots: true,
  size: 100,
  folded: false,
};

/** Reads stored settings field by field: one bad field falls back alone. */
export function parseAppearance(value: unknown): Appearance {
  if (typeof value !== 'object' || value === null) return DEFAULT_APPEARANCE;
  const v = value as Record<string, unknown>;
  const flag = (field: unknown, fallback: boolean) => (typeof field === 'boolean' ? field : fallback);
  const preset = PRESETS.find((one) => one.id === v.preset);
  const stored = (typeof v.board === 'object' && v.board !== null ? v.board : {}) as Record<string, unknown>;
  const light = typeof stored.light === 'string' ? parseHex(stored.light) : null;
  const dark = typeof stored.dark === 'string' ? parseHex(stored.dark) : null;
  const custom = v.preset === 'custom' && light && dark ? { light, dark } : null;
  const size = typeof v.size === 'number' && Number.isFinite(v.size) ? Math.round(v.size / 5) * 5 : DEFAULT_APPEARANCE.size;
  return {
    theme: v.theme === 'light' || v.theme === 'dark' ? v.theme : null,
    preset: custom ? 'custom' : (preset ?? HARBOUR).id,
    board: custom ?? { light: (preset ?? HARBOUR).light, dark: (preset ?? HARBOUR).dark },
    pieces: v.pieces === 'flat' && v.version === PIECES_ARE_PICKED ? 'flat' : 'classic',
    coordinates: flag(v.coordinates, true),
    highlights: flag(v.highlights, true),
    dots: flag(v.dots, true),
    size: Math.min(100, Math.max(70, size)),
    folded: flag(v.folded, false),
  };
}

let current: Appearance | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let saveFailed = false;
const listeners = new Set<() => void>();

function read(): Appearance {
  if (current) return current;
  try {
    current = parseAppearance(JSON.parse(window.localStorage.getItem(KEY) ?? 'null'));
  } catch {
    current = DEFAULT_APPEARANCE;
  }
  return current;
}

// Leaving the page must not lose a change made a moment before.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('pagehide', () => {
    if (saveTimer) save();
  });
}

function save() {
  saveTimer = null;
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ version: PIECES_ARE_PICKED, ...current }));
    saveFailed = false;
  } catch {
    saveFailed = true;
  }
  for (const listener of listeners) listener();
}

export function setAppearance(change: Partial<Appearance>) {
  current = { ...read(), ...change };
  for (const listener of listeners) listener();
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 250);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useAppearance(): Appearance {
  return useSyncExternalStore(subscribe, read, () => DEFAULT_APPEARANCE);
}

/** True when this browser would not keep the settings. */
export function useAppearanceUnsaved(): boolean {
  return useSyncExternalStore(subscribe, () => saveFailed, () => false);
}

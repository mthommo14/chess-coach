// How the board looks, as the player chose it, kept in this browser. Read at once, so the first paint is already right.
import { useSyncExternalStore } from 'react';

import { fields, oneOf } from './store/check';
import { BOARD, parseHex, type BoardColours, type Scheme } from './palette';

export const PIECE_SETS = ['classic', 'flat', 'chessnut', 'celtic', 'fantasy', 'spatial'] as const;
export type PieceSet = (typeof PIECE_SETS)[number];

export interface Appearance {
  /** Null follows the system until the player picks one. */
  readonly theme: Scheme | null;
  readonly board: BoardColours;
  readonly pieces: PieceSet;
}

export const KEY = 'chess-coach.desktop-appearance.v1';
/** Settings saved from this version on carry it. Before it every save wrote the pieces down, picked or not, as Flat. */
const VERSION = 2;

export const DEFAULT_APPEARANCE: Appearance = { theme: null, board: BOARD, pieces: 'classic' };

/** Reads stored settings field by field: one bad field falls back alone. */
export function parseAppearance(value: unknown): Appearance {
  const stored = fields(value);
  const board = fields(stored.board);
  const colour = (one: unknown) => (typeof one === 'string' ? parseHex(one) : null);
  return {
    theme: stored.theme === 'light' || stored.theme === 'dark' ? stored.theme : null,
    board: { light: colour(board.light) ?? BOARD.light, dark: colour(board.dark) ?? BOARD.dark },
    pieces: stored.version === VERSION ? oneOf(stored.pieces, PIECE_SETS, 'classic') : 'classic',
  };
}

let current: Appearance | null = null;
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

export function setAppearance(change: Partial<Appearance>) {
  current = { ...read(), ...change };
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ version: VERSION, ...current }));
  } catch {
    // Full or blocked: it holds until the page closes.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const useAppearance = (): Appearance => useSyncExternalStore(subscribe, read, () => DEFAULT_APPEARANCE);

// How the player wants the app to look and the coach to behave, kept in this browser. It is read at once, so the first
// paint is already right.
import { useSyncExternalStore } from 'react';

import type { LevelName } from '@/api/types';
import { fields, oneOf } from '@/lib/check';

import type { Scheme } from './scheme';
import { THREAD_COLORS, type ThreadColor } from './threads';

export const PIECE_SETS = ['classic', 'flat', 'chessnut', 'celtic', 'fantasy', 'spatial'] as const;
export type PieceSet = (typeof PIECE_SETS)[number];

/** What everything lies on. styles/tokens.css has the colours, under the same names. */
export const TABLES = ['green', 'slate', 'oak', 'paper'] as const;
export type Table = (typeof TABLES)[number];

const BOARDS = ['threads', ...THREAD_COLORS] as const;
const EVALUATIONS = ['numbers', 'words', 'off'] as const;
export type Evaluation = (typeof EVALUATIONS)[number];
const NOTATIONS = ['pieces', 'letters'] as const;
const PACES = ['slow', 'normal', 'fast'] as const;
export type Pace = (typeof PACES)[number];
const LINES = [1, 2, 3] as const;

export interface Appearance {
  /** Null follows the computer. */
  readonly theme: Scheme | null;
  readonly table: Table;
  /** A colour for each thread, or one for all of them. */
  readonly board: 'threads' | ThreadColor;
  readonly pieces: PieceSet;
  /** What Stockfish thinks, beside the board. Null is what suits the player's level: see `evaluationFor`. */
  readonly evaluation: Evaluation | null;
  /** Moves with little pieces, or with letters. */
  readonly notation: (typeof NOTATIONS)[number];
  /** How long the coach leaves each move on the board. */
  readonly pace: Pace;
  /** Whether the coach says something without being asked, when the player is stuck. */
  readonly speaksUp: boolean;
  /** How many lines of Stockfish are shown, and whether they are arrows on the board too. */
  readonly lines: (typeof LINES)[number];
  readonly arrows: boolean;
  /** A soft knock for each move on the board. */
  readonly sounds: boolean;
}

export const KEY = 'chess-coach.desktop-appearance.v1';
/** 1 wrote the pieces down as Flat, picked or not. 2 had a free colour for the light and for the dark squares. Up to 3 the
 *  pieces began as Classic, and were written down with any other choice. */
const VERSION = 4;

export const DEFAULT_APPEARANCE: Appearance = {
  theme: null,
  table: 'green',
  board: 'threads',
  pieces: 'chessnut',
  evaluation: null,
  notation: 'pieces',
  pace: 'normal',
  speaksUp: true,
  lines: 1,
  arrows: false,
  sounds: true,
};

/** Reads stored settings field by field: one bad field falls back alone. */
export function parseAppearance(value: unknown): Appearance {
  const stored = fields(value);
  const base = DEFAULT_APPEARANCE;
  const version = typeof stored.version === 'number' ? stored.version : 1;
  // What everybody had without picking it. Nobody can tell any more who did pick it.
  const begunWith = version === 1 ? 'flat' : version < VERSION ? 'classic' : null;
  return {
    theme: stored.theme === 'light' || stored.theme === 'dark' ? stored.theme : base.theme,
    table: oneOf(stored.table, TABLES, base.table),
    board: version >= 3 ? oneOf(stored.board, BOARDS, base.board) : boardOfPair(fields(stored.board).dark),
    pieces: stored.pieces === begunWith ? base.pieces : oneOf(stored.pieces, PIECE_SETS, base.pieces),
    evaluation: EVALUATIONS.find((one) => one === stored.evaluation) ?? null,
    notation: oneOf(stored.notation, NOTATIONS, base.notation),
    pace: oneOf(stored.pace, PACES, base.pace),
    speaksUp: typeof stored.speaksUp === 'boolean' ? stored.speaksUp : base.speaksUp,
    lines: oneOf(stored.lines, LINES, base.lines),
    arrows: typeof stored.arrows === 'boolean' ? stored.arrows : base.arrows,
    sounds: typeof stored.sounds === 'boolean' ? stored.sounds : base.sounds,
  };
}

// ---------- the free colours of version 2 ----------

const OLD_DEFAULT = '#778698';
/** The dark square that each colour had then. */
const DARK_SQUARES: Readonly<Record<ThreadColor, string>> = {
  blue: '#7896bf',
  walnut: '#ae8f68',
  teal: '#5b8d93',
  brick: '#ad7563',
  violet: '#8d7faa',
  olive: '#a1a976',
  plum: '#bd8b9d',
  green: '#6d947b',
};

/** Red against green, and yellow against blue: the hue of a colour and how strong it is, without how light it is. */
function hue(hex: string): readonly [number, number] {
  const [r, g, b] = [1, 3, 5].map((at) => (parseInt(hex.slice(at, at + 2), 16) / 255) ** 2.2) as [number, number, number];
  const l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0515 * b);
  const m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * b);
  const s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * b);
  return [1.978 * l - 2.4286 * m + 0.4506 * s, 0.026 * l + 0.7828 * m - 0.8087 * s];
}

/** The nearest of the eight to the dark squares somebody had picked. Who never picked any gets a colour for each thread. */
function boardOfPair(dark: unknown): Appearance['board'] {
  if (typeof dark !== 'string' || !/^#[0-9a-f]{6}$/i.test(dark) || dark.toUpperCase() === OLD_DEFAULT) return DEFAULT_APPEARANCE.board;
  const [a, b] = hue(dark);
  const away = (color: ThreadColor) => {
    const [x, y] = hue(DARK_SQUARES[color]);
    return Math.hypot(a - x, b - y);
  };
  return THREAD_COLORS.reduce((best, color) => (away(color) < away(best) ? color : best));
}

// ---------- what follows from a setting ----------

/** The colour a thread wears: its own, or the one the player chose for all of them. */
export const wornColor = ({ board }: Pick<Appearance, 'board'>, color: ThreadColor): ThreadColor => (board === 'threads' ? color : board);

/** Words for who is new to the game, numbers from club level up, unless the player chose. */
export const evaluationFor = ({ evaluation }: Pick<Appearance, 'evaluation'>, level: LevelName | null): Evaluation =>
  evaluation ?? (level === 'new' || level === 'beginner' ? 'words' : 'numbers');

/** How many lines of Stockfish stand over the strip: none where they are not read, and a single one stands in it. */
export const linesOver = (look: Pick<Appearance, 'evaluation' | 'lines'>, level: LevelName | null): number =>
  look.lines > 1 && evaluationFor(look, level) === 'numbers' ? look.lines : 0;

// ---------- the store ----------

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
  const onStorage = (event: StorageEvent) => {
    if (event.key !== KEY) return;
    // Another window changed it.
    current = null;
    listener();
  };
  listeners.add(listener);
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

/** The settings now, for what is not drawn: a timer, a request. */
export const appearance = read;
export const useAppearance = (): Appearance => useSyncExternalStore(subscribe, read, () => DEFAULT_APPEARANCE);

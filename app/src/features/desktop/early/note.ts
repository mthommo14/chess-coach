// What the page knows of the player before the app is there: what lay on their table when they left. The app writes it as
// the page goes (keep.ts), and the first screen is drawn from it (draw.ts). This file is in both, so it stays small, and it
// reads what was kept as text that anybody may have written: one thing that is not as it should be, and there is no note.
import { keyFor } from '@/api/player';
import { fields, list, text } from '@/lib/check';

import { KEY as LOOK } from '../appearance';
import type { Lying, Safe } from '../geometry';
import { KEY as TABLE } from '../shell/table/kept';
import { isThreadColor, type ThreadColor } from '../threads';

declare global {
  interface Window {
    /** There while the page as it was left lies over the app: what it was drawn from, and what takes it away. */
    firstScreen?: { readonly drawn: string; readonly give: () => void };
  }
}

export interface BoardNote {
  /** Null while it is being fetched: the board stands there without pieces. */
  readonly fen: string | null;
  /** As Black sees it. */
  readonly turned: boolean;
  /** The two squares of the last move, and that of a king in check. */
  readonly last: readonly [string, string] | null;
  readonly check: string | null;
  /** The front edge says how the two sides stand. */
  readonly weighed: boolean;
}

export interface Note {
  /** The address, the thread on show, and the sum of what is kept of that thread: with another one the board can be another. */
  readonly path: string;
  readonly thread: string;
  readonly sum: string;
  readonly color: ThreadColor;
  /** What lay on the table, as geometry.ts wants to know it. On a table two boards can lie beside each other, and a page has a board. */
  readonly table: boolean;
  readonly view: string | null;
  readonly lying: Pick<Lying, 'page' | 'names' | 'two'>;
  readonly board: BoardNote;
  readonly beside: BoardNote | null;
  /** The whole page as it was seen, where the app would begin with just that. */
  readonly picture: Picture | null;
}

/** What picture.ts has written down, and what it was seen in: with anything else there it would be another one. */
export interface Picture {
  readonly of: string;
  /** A page that says "Today" is wrong tomorrow. */
  readonly day: string;
  readonly drawn: string;
}

export const noteKey = () => keyFor('chess-coach.first-screen.v1');
/** The names that store/workspace.ts keeps the threads under, those of the player who is chosen or of this one. */
export const indexKey = (player?: string) => keyFor('chess-coach.threads.v2', player);
export const threadKey = (id: string, player?: string) => `${keyFor('chess-coach.thread.v2', player)}:${id}`;

/** The name of the script of the app, which is another one after every change. Null while the app is being worked on. */
export const versionOf = (): string | null => document.querySelector('link[rel="preload"][as="script"]')?.getAttribute('href') ?? null;

/** The version of the app, the window, and all that is kept of the threads and of how the table lies and looks. */
export function seenIn(thread: string, { width, height, safe }: { readonly width: number; readonly height: number; readonly safe: Safe }): string | null {
  const version = versionOf();
  const all = [indexKey(), threadKey(thread), TABLE, LOOK].map((key) => localStorage.getItem(key)).join('\n');
  return version ? [version, width, height, ...Object.values(safe), sumOf(all)].join(' ') : null;
}

/** Another number for another text, as good as always. */
export function sumOf(what: string): string {
  let sum = 5381;
  for (let at = 0; at < what.length; at += 1) sum = (Math.imul(sum, 33) ^ what.charCodeAt(at)) | 0;
  return `${what.length}.${(sum >>> 0).toString(36)}`;
}

const SQUARE = /^[a-h][1-8]$/;
const PLACEMENT = /^[1-8pnbrqkPNBRQK]{1,8}(\/[1-8pnbrqkPNBRQK]{1,8}){7}( |$)/;

const squareOf = (value: unknown): string | null => (typeof value === 'string' && SQUARE.test(value) ? value : null);

function boardOf(value: unknown): BoardNote | null {
  const stored = fields(value);
  const { fen, turned, weighed } = stored;
  if (fen !== null && !(typeof fen === 'string' && PLACEMENT.test(fen))) return null;
  if (typeof turned !== 'boolean' || typeof weighed !== 'boolean') return null;
  const [from, to] = list(stored.last).map(squareOf);
  return { fen, turned, weighed, last: from && to ? [from, to] : null, check: squareOf(stored.check) };
}

export function readNote(written: string | null): Note | null {
  let value: unknown;
  try {
    value = JSON.parse(written ?? 'null');
  } catch {
    return null;
  }
  const stored = fields(value);
  const lying = fields(stored.lying);
  const [path, thread, sum, view] = [text(stored.path), text(stored.thread), text(stored.sum), text(stored.view)];
  const board = boardOf(stored.board);
  const beside = stored.beside === null ? null : boardOf(stored.beside);
  const page = ([null, 'board', 'large', 'none'] as const).find((one) => one === lying.page);
  const two = ([null, 'l', 'r'] as const).find((one) => one === lying.two);
  if (path === null || thread === null || sum === null || !board || !isThreadColor(stored.color)) return null;
  if (page === undefined || two === undefined || (two === null) !== (beside === null) || (page === null) !== (view === null)) return null;
  const { of, day, drawn } = fields(stored.picture);
  return {
    path,
    thread,
    sum,
    view,
    board,
    beside,
    color: stored.color,
    table: stored.table === true,
    lying: { page, two, names: lying.names === true },
    picture: typeof of === 'string' && typeof day === 'string' && typeof drawn === 'string' ? { of, day, drawn } : null,
  };
}

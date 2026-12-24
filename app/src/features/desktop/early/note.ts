// What the page knows of the player before the app is there: what lay on their table when they left. The app writes it as
// the page goes (keep.ts), and the first screen is drawn from it (draw.ts). This file is in both, so it stays small, and it
// reads what was kept as text that anybody may have written: one thing that is not as it should be, and there is no note.
import { keyFor } from '@/api/player';
import { fields, list, text } from '@/lib/check';

import type { Lying } from '../geometry';
import { isThreadColor, type ThreadColor } from '../threads';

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
  /** The pictures of the pieces by their codes, where they are not those that everybody begins with. */
  readonly art: Readonly<Record<string, string>> | null;
}

export const noteKey = () => keyFor('chess-coach.first-screen.v1');
/** The names that store/workspace.ts keeps the threads under. */
export const indexKey = () => keyFor('chess-coach.threads.v2');
export const threadKey = (id: string) => `${keyFor('chess-coach.thread.v2')}:${id}`;

/** Another number for another text, as good as always. */
export function sumOf(what: string): string {
  let sum = 5381;
  for (let at = 0; at < what.length; at += 1) sum = (Math.imul(sum, 33) ^ what.charCodeAt(at)) | 0;
  return `${what.length}.${(sum >>> 0).toString(36)}`;
}

const SQUARE = /^[a-h][1-8]$/;
const PLACEMENT = /^[1-8pnbrqkPNBRQK]{1,8}(\/[1-8pnbrqkPNBRQK]{1,8}){7}( |$)/;
/** A picture is one of ours, or drawn in the text itself. Nothing is ever fetched from somewhere else. */
const PICTURE = /^(\/pieces\/[a-z]+\/[wb][PNBRQK]\.svg$|data:image\/svg\+xml,)/;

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
  const art = Object.entries(fields(stored.art)).filter((one): one is [string, string] => typeof one[1] === 'string' && PICTURE.test(one[1]));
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
    art: art.length === 12 ? Object.fromEntries(art) : null,
  };
}

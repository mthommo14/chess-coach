// What the table of games is worked out from: which of its rows are drawn, its order, and what it says it shows. Pure.
import type { GameOutcome, GameSort, GameSummary } from '@/api/types';

import { plural } from '../../format';
import { EVERY, type Asked } from '../../games';
import { isStockfish } from './here';

// ---------- which rows ----------

/** How high a row is, on one line and on two. games.css has the same. */
export const ROW = 52;
export const ROW_OF_TWO = 64;
/** Narrower than this a row has two lines. */
const NARROW = 600;
/** So many more are drawn over and under those in sight, for the next frames of a scroll. */
const SPARE = 8;
/** The rows that are drawn change by so many at a time. */
const STEP = 4;

export interface Span {
  readonly from: number;
  /** The first that is not drawn any more. */
  readonly to: number;
}

export const isNarrow = (width: number): boolean => width < NARROW;

/** The rows to draw when the window begins `top` under the first of them and is `height` high. */
export function rowsInSight(top: number, height: number, row: number, total: number): Span {
  const from = Math.floor((Math.floor(top / row) - SPARE) / STEP) * STEP;
  const to = Math.ceil((Math.ceil((top + height) / row) + SPARE) / STEP) * STEP;
  const last = Math.min(total, Math.max(0, to));
  return { from: Math.min(last, Math.max(0, from)), to: last };
}

/** Where a key leads from a row; null when the key is not for the table. `page` is how many rows are in sight. */
export function rowAfter(key: string, from: number, total: number, page: number): number | null {
  const to = { ArrowDown: from + 1, ArrowUp: from - 1, PageDown: from + page, PageUp: from - page, Home: 0, End: total - 1 }[key];
  return to === undefined ? null : Math.max(0, Math.min(total - 1, to));
}

/** How far the page has to be scrolled for a row to be in sight, between `over` at the top and `under` at the foot. */
export function scrolledTo(row: { readonly top: number; readonly height: number }, now: number, height: number, over: number, under: number): number {
  if (row.top - over < now) return Math.max(0, row.top - over);
  return Math.max(now, row.top + row.height + under - height);
}

// ---------- its order ----------

/** Names begin at A, and numbers and days with the best and the newest. */
const RISES: Readonly<Record<GameSort, boolean>> = { opponent: true, opening: true, accuracy: false, played: false };

/** A head that is pressed sorts by its column, and pressed again the other way round. */
export const sortedBy = (asked: Asked, sort: GameSort): Asked => ({ ...asked, sort, rising: asked.sort === sort ? !asked.rising : RISES[sort] });

export const ORDERS: readonly { readonly id: string; readonly label: string; readonly sort: GameSort; readonly rising: boolean }[] = [
  { id: 'newest', label: 'The newest first', sort: 'played', rising: false },
  { id: 'oldest', label: 'The oldest first', sort: 'played', rising: true },
  { id: 'best', label: 'The most accurate first', sort: 'accuracy', rising: false },
  { id: 'worst', label: 'The least accurate first', sort: 'accuracy', rising: true },
  { id: 'against', label: 'By opponent', sort: 'opponent', rising: true },
  { id: 'opening', label: 'By opening', sort: 'opening', rising: true },
];

// ---------- what it shows ----------

export const RESULTS: Readonly<Record<GameOutcome, { readonly letter: string; readonly word: string }>> = {
  won: { letter: 'W', word: 'Won' },
  lost: { letter: 'L', word: 'Lost' },
  drew: { letter: 'D', word: 'Drawn' },
};

export const KINDS: readonly { readonly value: Asked['kind']; readonly label: string }[] = [
  { value: 'all', label: 'Every speed' },
  { value: 'rapid', label: 'Rapid' },
  { value: 'blitz', label: 'Blitz' },
  { value: 'bullet', label: 'Bullet' },
  { value: 'daily', label: 'Daily' },
];
/** Those that count for nothing: against Stockfish, and between other people. */
export const OTHERS = 'Stockfish and others';

/** What the filter is set to, in as few words as it takes. */
export function filterWords({ kind, seen }: Pick<Asked, 'kind' | 'seen'>): string {
  const what = kind === 'others' ? OTHERS : KINDS.find(({ value }) => value === kind)!.label;
  if (!seen) return what;
  return kind === 'all' ? 'Looked at' : `${what}, looked at`;
}

const ENDED: Readonly<Record<GameOutcome, string>> = { won: ' you won', lost: ' you lost', drew: ' that you drew' };
/** A game of others is won or lost by the side that was taken when it was pasted, and not by the player. */
const ENDED_OF_OTHERS: Readonly<Record<GameOutcome, string>> = { won: ' that our side won', lost: ' that our side lost', drew: ' that ended in a draw' };

/** Whether the list is all there is of the player's games, in whatever order. */
export const isEvery = ({ outcome, kind, seen, words }: Asked): boolean => outcome === null && kind === EVERY.kind && !seen && words === '';

/** What the games that count for nothing can be, when all or only some of them were read. */
const OF = { stockfish: ' against Stockfish', others: ' of others', both: ' against Stockfish and of others', either: ' against Stockfish or of others' } as const;
export type Whose = keyof typeof OF;

/** What the games that count for nothing are. `games` are those that were read so far. */
export function whichOthers(games: readonly Pick<GameSummary, 'opponent' | 'players'>[], total: number): Whose {
  const against = games.filter(isStockfish).length;
  if (against > 0 && against < games.length) return 'both';
  if (games.length === 0 || games.length < total) return 'either';
  return against > 0 ? 'stockfish' : 'others';
}

/**
 * How many games are in the table and which. `seen` is how many of all of them were looked at, when that is known, and
 * `others` says what those are that count for nothing.
 */
export function countWords(asked: Asked, total: number, seen: number | null, others: Whose): string {
  const { outcome, kind, words } = asked;
  if (isEvery(asked)) {
    if (total === 0) return 'No games of your own yet.';
    const all = plural(total, 'game');
    if (seen === null) return `${all}.`;
    if (total === 1) return seen === 0 ? 'One game, and I have not looked at it yet.' : 'One game, and I have looked at it.';
    if (seen === 0) return `${all}, and I have not looked at any of them yet.`;
    return `${all}, and I have looked at ${seen >= total ? 'all' : seen.toLocaleString('en')} of them.`;
  }
  const games = plural(total, kind === 'all' || kind === 'others' ? 'game' : `${kind} game`);
  const against = kind === 'others' ? OF[others] : '';
  const theirs = kind === 'others' && others !== 'stockfish';
  const ended = !outcome ? against : theirs ? `${against}${ENDED_OF_OTHERS[outcome]}` : `${ENDED[outcome]}${against}`;
  const which = `${ended}${asked.seen ? `${outcome ? ' and' : ''} that I have looked at` : ''}`;
  const speed = kind === 'all' || kind === 'others' ? '' : `${kind} `;
  if (words === '') return total === 0 ? `No ${speed}games${which}.` : `${games}${which}.`;
  return total === 0 ? `No ${speed}game${which} fits “${words}”.` : `${games}${which}, with “${words}”.`;
}

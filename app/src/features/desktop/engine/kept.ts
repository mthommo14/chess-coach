// What Stockfish found for the positions that were on show when the page went. The next page begins with it, so the number
// and the front edge of the board stand there at once, and not only when Stockfish has started and thought again.
import { chosenPlayer, keyFor, NOBODY } from '@/api/player';
import { count, fields, list } from '@/lib/check';

import type { Analysis } from './engine';
import type { EngineLine } from './uci';

const keyNow = () => keyFor('chess-coach.found.v1');
/** By the number of lines that were asked for and the position, as engine.ts remembers them. */
type Found = ReadonlyMap<string, Analysis>;

function lineOf(value: unknown): EngineLine | null {
  const { cp, moves } = fields(value);
  const all = list(moves).filter((move): move is string => typeof move === 'string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(move));
  return typeof cp === 'number' && Number.isFinite(cp) && all.length > 0 ? { cp, moves: all } : null;
}

/** `by` is the Stockfish that found it: another one looks for itself. */
export function keptFound(by: string): Found {
  const found = new Map<string, Analysis>();
  try {
    const stored = fields(JSON.parse(localStorage.getItem(keyNow()) ?? 'null'));
    if (stored.by !== by) return found;
    for (const [key, value] of list(stored.found).map(list)) {
      const { fen, cp, depth, finished, lines } = fields(value);
      const all = list(lines).map(lineOf);
      if (typeof key === 'string' && typeof fen === 'string' && key.endsWith(` ${fen}`) && all.length > 0 && all.every((line) => line !== null)) {
        found.set(key, { fen, cp: typeof cp === 'number' && Number.isFinite(cp) ? cp : all[0]!.cp, depth: count(depth), finished: count(finished), lines: all });
      }
    }
  } catch {
    // Unreadable, or no storage: Stockfish thinks again.
  }
  return found;
}

/** Keeps what was found for these positions, and nothing else. */
export function keepFound(by: string, all: Found, fens: readonly string[]) {
  if (chosenPlayer() === NOBODY) return;
  try {
    localStorage.setItem(keyNow(), JSON.stringify({ by, found: [...all].filter(([, { fen }]) => fens.includes(fen)) }));
  } catch {
    // The room is full or closed.
  }
}

// Reading what Stockfish says over UCI. Pure. Scores are turned to White's side here, so nothing after this has to ask.
import type { Color } from '@/api/types';

/** Mates are kept the way the server keeps them: 10000 less the moves to go. */
export const MATE = 10000;
/** Below every mate (`mateIn` in format.ts). An ending that is surely won can be worth 91 pawns to Stockfish, which read as "Mate in 835". */
const WON = 8990;

export interface EngineLine {
  /** White's evaluation in centipawns; a mate in three for White is 9997. */
  readonly cp: number;
  /** The line's moves, in UCI. */
  readonly moves: readonly string[];
}

export interface EngineInfo extends EngineLine {
  readonly depth: number;
  /** Its place among the lines asked for, from 0. */
  readonly rank: number;
}

const field = (words: readonly string[], name: string): number | null => {
  const at = words.indexOf(name);
  const value = at === -1 ? NaN : Number(words[at + 1]);
  return Number.isFinite(value) ? value : null;
};

/** An `info` message with a line in it, or null for anything else. A score that is only a bound says nothing yet. */
export function parseInfo(message: string, turn: Color): EngineInfo | null {
  if (!message.startsWith('info ')) return null;
  const words = message.split(/\s+/);
  const pv = words.indexOf('pv');
  const score = words.indexOf('score');
  const depth = field(words, 'depth');
  if (pv === -1 || score === -1 || depth === null) return null;
  if (words.includes('lowerbound') || words.includes('upperbound')) return null;
  const kind = words[score + 1];
  const value = Number(words[score + 2]);
  if (!Number.isFinite(value) || (kind !== 'cp' && kind !== 'mate')) return null;
  const own = kind === 'cp' ? Math.max(-WON, Math.min(WON, value)) : value > 0 ? MATE - value : -MATE - value;
  const moves = words.slice(pv + 1).filter(Boolean);
  return moves.length === 0 ? null : { depth, rank: (field(words, 'multipv') ?? 1) - 1, cp: turn === 'white' ? own : -own, moves };
}

/** The move of a `bestmove` message: null when it is another message, and '' when there is no legal move. */
export function parseBestMove(message: string): string | null {
  const [, move] = /^bestmove (\S+)/.exec(message) ?? [];
  if (move === undefined) return null;
  return move === '(none)' ? '' : move;
}

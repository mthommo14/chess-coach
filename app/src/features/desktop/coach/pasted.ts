// Where a pasted game stops being one: the last move that could be played, and the one after it that cannot. Pure.
import { Chess } from 'chess.js';

import { moveName } from '../store/line';

/** Everything in a PGN that is no move: headers, comments, marks, numbers and the result. */
const NO_MOVE = /^\s*\[[^\]]*\]\s*$|\{[^}]*\}|;.*$|\$\d+|\d+\s*\.+|1-0|0-1|1\/2-1\/2|\*|[?!]+/gm;
const LINES = /\([^()]*\)/g;

function movesIn(text: string): readonly string[] {
  let left = text.replace(NO_MOVE, ' ');
  // A line inside a line goes first.
  while (LINES.test(left)) left = left.replace(LINES, ' ');
  return left.split(/\s+/).filter(Boolean);
}

/** "I can read it up to 3...Nf6. 4.Bxf8 is not a move there." Null for a text that is no game at all, or a whole one. */
export function whereItStops(text: string): string | null {
  const start = /^\s*\[FEN "([^"]+)"\]/m.exec(text)?.[1];
  let chess: Chess;
  try {
    chess = new Chess(start);
  } catch {
    return null;
  }
  let last: string | null = null;
  for (const san of movesIn(text)) {
    const before = chess.fen();
    try {
      last = moveName(before, chess.move(san).san);
    } catch {
      return last && `I can read it up to ${last}. ${moveName(before, san)} is not a move there.`;
    }
  }
  return null;
}

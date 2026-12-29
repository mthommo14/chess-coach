// A text that was pasted: the games in it, and where one stops being a game: the last move that could be played, and the one
// after it that cannot. Pure.
import { Chess } from 'chess.js';

import { problemIn } from '../board/play/setup';
import { plural } from '../format';
import { moveName } from '../store/line';

const HEADER = /^\s*\[\w+\s+"/;
const FIRST_MOVE = /^\s*1\.(?!\.)/;
const ENDS = /(?:1-0|0-1|1\/2-1\/2|\*)\s*$/;

/** The games of a text one by one, as an export has them under each other. The whole text when there is only one. */
export function gamesIn(text: string): readonly string[] {
  const games: string[][] = [[]];
  let moves = '';
  for (const line of text.trim().split(/\r?\n/)) {
    // Headers after moves are those of the next game. Without headers it begins at move 1 again, after a result.
    if (moves && (HEADER.test(line) || (FIRST_MOVE.test(line) && ENDS.test(moves)))) {
      games.push([]);
      moves = '';
    }
    games.at(-1)!.push(line);
    if (line.trim() && !HEADER.test(line)) moves = line;
  }
  return games.map((lines) => lines.join('\n').trim());
}

/** What became of the games of a text: how many there were, how many could be read, and how many got a board. Null for one. */
export function gamesWords(all: number, read: number, shown: number): string | null {
  if (all === 1) return null;
  const which = shown < read ? `The first ${shown} of ${all} games are on boards of their own.` : read < all ? `${read} of ${all} games ${read === 1 ? 'is on the board' : 'are on boards of their own'}.` : `${all} games, each on a board of its own.`;
  return read < all ? `${which} ${plural(all - read, 'game')} could not be read.` : which;
}

/** Everything in a PGN that is no move: headers, comments, marks, numbers and the result. */
const NO_MOVE = /^\s*\[[^\]]*\]\s*$|\{[^}]*\}|;.*$|\$\d+|\d+\s*\.+|1-0|0-1|1\/2-1\/2|\*|[?!]+/gm;
const LINES = /\([^()]*\)/g;

function movesIn(text: string): readonly string[] {
  let left = text.replace(NO_MOVE, ' ');
  // A line inside a line goes first.
  while (LINES.test(left)) left = left.replace(LINES, ' ');
  return left.split(/\s+/).filter(Boolean);
}

/**
 * What cannot be so in a position, also in the one that a game begins from, or "I can read it up to 3...Nf6. 4.Bxf8 is not a
 * move there." Null for a text that is neither, or a whole one.
 */
export function whereItStops(text: string): string | null {
  const problem = problemIn(text);
  if (problem) return problem;
  for (const game of gamesIn(text)) {
    const stops = stopOf(game);
    if (stops) return stops;
  }
  return null;
}

function stopOf(text: string): string | null {
  const start = /^\s*\[FEN "([^"]+)"\]/m.exec(text)?.[1];
  const problem = start && problemIn(start);
  if (problem) return problem;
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

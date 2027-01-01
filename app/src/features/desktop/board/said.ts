// The board in words, for who does not see it: what has just happened on it and what it asks, and where the pieces are. Pure.
import type { Color } from '@/api/types';
import { placementFromFen } from '@/features/board/pieces';
import type { PieceCode } from '@/features/board/pieceSvgs';

import { sayMoves } from '../coach/moves';
import { drillHint, drillTurn } from '../drill';
import { gradeName } from '../reviewModel';
import { isAsked } from '../store/layers';
import { shownFen } from '../store/line';
import { colorName, type Board } from '../store/model';
import { isGame } from '../store/play';
import type { Strip } from '../store/status';
import { drillOf, missOf, sessionOf } from '../store/subjects';
import { phaseOf } from '../store/walk';
import type { Marked } from './GradeMark';
import { lineOn, saidOf } from './onShow';
import { pieceName } from './pieces';
import { hintOf, hintWords, saidInGame } from './play/said';

const sentences = (parts: readonly string[]) => parts.flatMap((part) => (part ? [/[.?!]$/.test(part) ? part : `${part}.`] : [])).join(' ');

/** Whether the words of the pill ask for something or say how it came out, and nobody else says it. */
function isSaidOver(board: Board): boolean {
  const { subject, line, trial, retry } = board;
  if (trial) return isAsked(trial);
  if (retry !== null) return true;
  if (line.cursor < line.moves.length) return false;
  switch (subject.kind) {
    case 'puzzles': {
      const phase = sessionOf(board)?.puzzle?.phase;
      return phase !== undefined && phase !== 'intro' && phase !== 'replying' && phase !== 'revealing' && phase !== 'weighing';
    }
    case 'lesson': {
      const drill = drillOf(board);
      return drill !== null && drillTurn(drill) !== 'opponent';
    }
    case 'walk': {
      // What a step of a lesson asks is in the words of the coach, which are read out as well.
      const phase = phaseOf(board);
      return phase === 'answered' || phase === 'waiting' || phase === 'paused' || phase === 'done';
    }
    case 'note':
      return subject.answer !== null || line.moves.at(-1)?.by === 'me';
    case 'game':
    case 'ai':
    case 'play':
      return false;
  }
}

/** What a clue points at: the piece in a puzzle, and the move as well where the arrow of it is on the board. */
function clueOf(board: Board): string {
  const puzzle = sessionOf(board)?.puzzle;
  const piece = puzzle?.hintSquare && placementFromFen(puzzle.fen).find(({ square }) => square === puzzle.hintSquare);
  if (piece) return `Hint: the ${pieceName(piece.code)} on ${piece.square}`;
  const fen = shownFen(board);
  const drill = drillOf(board);
  const move = drill && drillHint(drill);
  return hintOf(board, fen) ?? (move ? hintWords(fen, move.from, move.to) : null) ?? '';
}

/** What is said when something changes on the board: what has happened, and what is asked now or how it came out. */
export interface Said {
  readonly news: string;
  readonly asks: string;
}

/** `grade` is what the last move is marked with on the board. The words of a puzzle say that themselves. */
export function saidOn(board: Board, strip: Pick<Strip, 'left'>, grade: Marked | null = null): Said {
  const game = saidInGame(board);
  if (game !== null) return { news: game, asks: '' };
  const line = lineOn(board);
  // A step of a lesson that begins to play is not somebody who went back to the start.
  const move = line.cursor === 0 && phaseOf(board) === 'showing' ? '' : saidOf(line);
  if (board.show) {
    const stands = !board.show.playing && board.show.steps.length > 0;
    return { news: sentences(stands ? [line.cursor > 0 ? move : '', strip.left] : [`${strip.left}${line.cursor > 0 ? `: ${move}` : ''}`]), asks: '' };
  }
  if (!isSaidOver(board)) {
    // A game says its own hint, also before its first move.
    const hint = isGame(board) ? null : hintOf(board, shownFen(board));
    const named = move && grade && grade !== 'good-move' && grade !== 'not-it' ? `, ${gradeName(grade).toLowerCase()}` : '';
    return { news: sentences([hint ?? `${move}${named}`]), asks: '' };
  }
  const session = sessionOf(board);
  const missed = missOf(board) !== null;
  const begins = session?.puzzle?.phase === 'solving' && session.puzzle.played.length <= 1 && !missed && !session.puzzle.other;
  const over = sayMoves(strip.left);
  // After a wrong try the move before it is no news, and a move that mates has said so itself.
  return { news: missed ? '' : sentences([begins ? `Puzzle ${session.index + 1}` : '', move]), asks: sentences([move.endsWith(over.toLowerCase()) ? '' : over, clueOf(board)]) };
}

const ORDER = 'KQRBNP';

/** "White: king g1, rook d1, pawns f2, g2 and h2. Black: ..." */
export function piecesOf(fen: string): string {
  const pieces = placementFromFen(fen);
  const side = (color: Color) => {
    const names = [...ORDER].flatMap((letter) => {
      const squares = pieces.flatMap(({ code, square }) => (code === `${color[0]}${letter}` ? [square] : []));
      const [, name] = pieceName(`w${letter}` as PieceCode).split(' ');
      const last = squares.pop();
      return last ? [`${name}${squares.length > 0 ? 's' : ''} ${squares.length > 0 ? `${squares.join(', ')} and ` : ''}${last}`] : [];
    });
    return `${colorName(color)}: ${names.join(', ') || 'nothing'}.`;
  };
  return `${side('white')} ${side('black')}`;
}

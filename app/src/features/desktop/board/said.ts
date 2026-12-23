// The board in words, for who does not see it: what has just happened on it and what it asks, and where the pieces are. Pure.
import type { Color } from '@/api/types';
import { placementFromFen } from '@/features/board/pieces';
import type { PieceCode } from '@/features/board/pieceSvgs';

import { sayMoves } from '../coach/moves';
import { drillTurn } from '../drill';
import { isAsked } from '../store/layers';
import { colorName, type Board } from '../store/model';
import type { Strip } from '../store/status';
import { drillOf, missOf, sessionOf } from '../store/subjects';
import { phaseOf } from '../store/walk';
import { lineOn, saidOf } from './onShow';
import { pieceName } from './pieces';
import { saidInGame } from './play/said';

const sentences = (parts: readonly string[]) => parts.flatMap((part) => (part ? [/[.?!]$/.test(part) ? part : `${part}.`] : [])).join(' ');

/** Whether the words over the board ask for something or say how it came out, and nobody else says it. */
function isSaidOver(board: Board): boolean {
  const { subject, line, trial, retry } = board;
  if (trial) return isAsked(trial);
  if (retry !== null) return true;
  if (line.cursor < line.moves.length) return false;
  switch (subject.kind) {
    case 'puzzles': {
      const phase = sessionOf(board)?.puzzle?.phase;
      return phase !== undefined && phase !== 'intro' && phase !== 'replying' && phase !== 'revealing';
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

/** The piece that a clue points at, in a puzzle. */
function clueOf(board: Board): string {
  const puzzle = sessionOf(board)?.puzzle;
  const piece = puzzle?.hintSquare && placementFromFen(puzzle.fen).find(({ square }) => square === puzzle.hintSquare);
  return piece ? `Hint: the ${pieceName(piece.code)} on ${piece.square}` : '';
}

/** What is said when something changes on the board: the move, and then what is asked now, or how it came out. */
export function saidOn(board: Board, strip: Pick<Strip, 'left'>): string {
  const game = saidInGame(board);
  if (game !== null) return game;
  const move = saidOf(lineOn(board));
  if (board.show) return `${strip.left}${move ? `: ${move}` : ''}`;
  if (!isSaidOver(board)) return move;
  const session = sessionOf(board);
  const missed = missOf(board) !== null;
  const begins = session?.puzzle?.phase === 'solving' && board.line.moves.length <= 1 && !missed;
  const over = sayMoves(strip.left);
  // The move is no news after a wrong try, nor where the coach has looked at it since. One that mates has said so itself.
  const known = missed || (board.subject.kind === 'walk' && phaseOf(board) === 'answered');
  return sentences([begins ? `Puzzle ${session.index + 1}` : '', known ? '' : move, move.endsWith(over.toLowerCase()) ? '' : over, clueOf(board)]);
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

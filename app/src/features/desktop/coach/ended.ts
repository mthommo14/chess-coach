// What happened at the end of a game against Stockfish or between two people, in one sentence: who won, how, and at which
// move. After a checkmate of the player's own, and after a draw, a second one says why it is one. Pure.
import type { Color, LevelName } from '@/api/types';

import { outOfTime } from '../board/play/clock';
import { upperFirst } from '../format';
import { drawnBy, fenAt } from '../store/line';
import { colorName, other, turnOf, type Board } from '../store/model';
import { isAgainst, isTwo, madeQueen, playEnding, playFen, winnerOf } from '../store/play';
import { mateWords } from './mate';

/** Which move of the game a position asks for. */
const numberAt = (fen: string): number => Number(fen.split(' ')[5]);

const WHY = {
  repetition: 'The same position was on the board three times.',
  material: 'Neither side has enough left to give checkmate.',
  fifty: 'For fifty moves nothing was taken and no pawn was moved.',
} as const;

export function endOfPlay(board: Board, level: LevelName | null): string | null {
  const ending = playEnding(board);
  const winner = winnerOf(board);
  if (ending === null || winner === null || !(isAgainst(board) || isTwo(board))) return null;

  const fen = playFen(board);
  const turn = turnOf(fen);
  const isYou = (side: Color) => !isTwo(board) && side === board.side;
  const name = (side: Color) => (isTwo(board) ? colorName(side) : isYou(side) ? 'you' : 'Stockfish');
  const whose = (side: Color) => (isYou(side) ? 'Your' : `${name(side)}'s`);
  const now = `at move ${numberAt(fen)}`;
  const { line, subject } = board;
  /** At the move that was the last one. */
  const last = line.moves.length === 0 ? now : `at move ${numberAt(fenAt({ ...line, cursor: line.moves.length - 1 }))}`;
  const late = subject.kind === 'play' && subject.clock ? outOfTime(subject.clock) : null;

  if (winner === 'nobody') {
    if (ending === 'stalemate') return `A draw ${last}. It is stalemate: ${name(turn)} ${isYou(turn) ? 'are not in check and have' : 'is not in check and has'} no move.`;
    const why = drawnBy(line);
    if (why === null && late) return `A draw ${now}. ${whose(late)} time was up, and ${name(other(late))} ${isYou(other(late)) ? 'have' : 'has'} too little left to win with.`;
    return `A draw ${last}.${why ? ` ${WHY[why]}` : ''}`;
  }
  switch (ending) {
    case 'resigned':
      return isTwo(board) ? `${colorName(other(winner))} gave up ${now}, so ${colorName(winner)} won.` : `You gave up ${now}.`;
    case 'time':
      return `${whose(other(winner))} time was up ${now}, so ${name(winner)} won.`;
    case 'queen':
      return `${madeQueen(board) ? `${upperFirst(name(winner))} got the first queen` : `${whose(winner)} pawn was the first on the last row`} ${last}, so ${name(winner) === 'Stockfish' ? 'it' : name(winner)} won.`;
    default: {
      const why = isYou(winner) ? mateWords(fen, level) : null;
      const how = why && level === 'new' ? `Checkmate ${last}, and the game is yours.` : `${upperFirst(name(winner))} won by checkmate ${last}.`;
      return why ? `${how} ${why}` : how;
    }
  }
}

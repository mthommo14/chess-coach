// The board beside the page about the player. It is there to be looked at while something about it is changed.
import { lineFrom } from '../../store/line';
import { START_FEN, type Board } from '../../store/model';
import { positionBoard } from '../../store/play';
import { newId } from '../../store/workspace';
import { useSight, type Sight } from '../sight';

/** The Spanish, with Black to move: pieces of both sides on both colours, a last move, and an arrow where its looks are chosen. */
const EXAMPLE = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'a7a6', 'b5a4'];
function exampleBoard(arrow: boolean): Board {
  const line = lineFrom(START_FEN, EXAMPLE.map((uci) => ({ uci })), 'me');
  return positionBoard(newId(), START_FEN, {
    name: 'What it looks like',
    line: { ...line, cursor: line.moves.length },
    drawn: arrow ? { fen: line.moves.at(-1)!.fen, strokes: [{ from: 'g8', to: 'f6', tone: 'neutral' }] } : null,
    caption: { left: 'Your board', right: null, under: 'Every change shows here at once.' },
  });
}
const sightOf = (arrow: boolean): Sight => ({ id: 'look', boards: () => [exampleBoard(arrow)] });

export const useExampleBoard = (arrow: boolean) => useSight('you', sightOf(arrow));

/** A hint in a game against Stockfish: one worker looks for it and for Stockfish's own move, one after the other. */
import { engine } from '../engine/engine';
import { lineFrom } from '../store/line';
import { START_FEN } from '../store/model';
import { playFen } from '../store/play';
import { workspace } from '../store/workspace';
import { hint, playOnBoard, playStockfish } from './actions';

jest.mock('../motion', () => ({ reducedMotion: () => true }));

interface Asked {
  readonly fen: string;
  readonly answer: (uci: string) => void;
  readonly stop: jest.Mock;
}
let asked: Asked[];
beforeEach(() => {
  asked = [];
  jest.spyOn(engine, 'play').mockImplementation(({ fen }, answer) => {
    const stop = jest.fn();
    asked.push({ fen, answer, stop });
    return stop;
  });
});
afterAll(() => void workspace.keepNow());

/** A game from another position in each test, because the last hint is remembered. */
const after = (...ucis: string[]) => lineFrom(START_FEN, ucis.map((uci) => ({ uci })), 'engine').moves.at(-1)!.fen;
const clue = () => workspace.onShow().clue;

test('marks the piece first and then where it goes, and Stockfish is asked once for both', () => {
  playStockfish({ fen: after('e2e4', 'e7e5'), color: 'white' });
  hint();
  expect(asked.map(({ fen }) => fen)).toEqual([playFen(workspace.onShow())]);
  asked[0]!.answer('g1f3');
  expect(clue()).toMatchObject({ squares: ['g1'], arrows: [] });
  hint();
  expect(clue()).toMatchObject({ squares: ['g1'], arrows: [{ from: 'g1', to: 'f3' }] });
  expect(asked).toHaveLength(1);
});

test('is looked for once, however often it is asked for before it comes', () => {
  playStockfish({ fen: after('d2d4', 'd7d5'), color: 'white' });
  hint();
  hint();
  expect(asked).toHaveLength(1);
  asked[0]!.answer('g1f3');
  expect(clue()).toMatchObject({ squares: ['g1'], arrows: [] });
});

test('is no longer looked for once the player has moved, so that Stockfish answers the move at once', () => {
  playStockfish({ fen: after('c2c4', 'c7c5'), color: 'white' });
  hint();
  playOnBoard('g1f3');
  expect(asked[0]!.stop).toHaveBeenCalledTimes(1);
});

test('is still looked for while something else changes on the board, and is asked for anew in another game', () => {
  const fen = after('a2a3', 'a7a6');
  playStockfish({ fen, color: 'white' });
  const first = workspace.onShow().id;
  hint();
  workspace.change((board) => ({ ...board, orientation: 'black' }));
  expect(asked[0]!.stop).not.toHaveBeenCalled();
  playStockfish({ fen, color: 'white' });
  hint();
  expect(asked[0]!.stop).toHaveBeenCalledTimes(1);
  asked[1]!.answer('d2d4');
  expect(clue()).toMatchObject({ fen, squares: ['d2'] });
  expect(workspace.board(first)?.clue).toBeNull();
});

/** The word before a piece is lost, on its way from the store through Stockfish and back. */
import { engine } from '../../engine/engine';
import { move } from '../../store/moves';
import { engineMove, gameFrom, owesMove, playFen, toCheck, warningOf } from '../../store/play';
import { startThread } from '../../store/threads';
import { workspace } from '../../store/workspace';
import { firstWarn } from './playing';

jest.mock('../../engine/engine', () => ({ engine: { play: jest.fn(), look: jest.fn(), rest: jest.fn() }, useEngine: jest.fn() }));
const play = jest.mocked(engine.play);

/** A rook goes where the bishop can take it, on the board on show. */
function begin(id: string): { fen: string; checked: string } {
  let board = move(gameFrom(id, { color: 'white', level: 3 }), 'a2a4', 0);
  board = move(engineMove(board, playFen(board), 'e7e5', 3), 'a1a3', 0);
  workspace.update((space) => startThread(space, `t-${id}`, { boards: [board], active: id }, 0));
  const { fen, uci } = toCheck(board)!;
  return { fen: playFen(board), checked: `${fen}|${uci}` };
}
beforeEach(() => play.mockReset());

test('Stockfish is asked first, and when it would take the piece nobody answers', () => {
  const { fen, checked } = begin('b1');
  const answer = jest.fn(() => jest.fn());
  firstWarn(checked, fen, 'b1', answer);
  expect(play.mock.calls[0]![0]).toEqual({ fen, last: null, step: null });
  play.mock.calls[0]![1]('f8a3');
  expect(warningOf(workspace.board('b1')!)).toMatchObject({ piece: 'r', square: 'a3' });
  expect(owesMove(workspace.board('b1')!)).toBe(false);
  expect(answer).not.toHaveBeenCalled();
});

test('when it would rather do something else, it just answers, and can still be stopped', () => {
  const { fen, checked } = begin('b2');
  const [stopAsking, stopAnswer] = [jest.fn(), jest.fn()];
  play.mockReturnValue(stopAsking);
  const stop = firstWarn(checked, fen, 'b2', () => stopAnswer);
  play.mock.calls[0]![1]('d7d5');
  expect(warningOf(workspace.board('b2')!)).toBeNull();
  stop();
  expect(stopAnswer).toHaveBeenCalled();
});

test('a move that loses nothing, or a player who wants no warning, waits for nothing', () => {
  const answer = jest.fn(() => jest.fn());
  firstWarn(null, 'x', 'b1', answer);
  firstWarn('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1|e2e4', 'x', 'b1', answer);
  expect(answer).toHaveBeenCalledTimes(2);
  expect(play).not.toHaveBeenCalled();
});

test('soon after another warning a rook is given away in silence, and the queen is not', () => {
  const answer = jest.fn(() => () => undefined);
  jest.mocked(engine.play).mockClear();
  firstWarn('rnbqkbnr/pppp1ppp/8/4p3/P7/8/1PPPPPPP/RNBQKBNR w KQkq - 0 2|a1a3|soon', 'x', 'b1', answer);
  expect(answer).toHaveBeenCalledTimes(1);
  // The queen takes a knight that a pawn guards.
  firstWarn('rnbqkb1r/pp1pp1pp/5n2/2p5/P7/5Q2/1PPP1PPP/1NB1KBNR w Kkq - 0 6|f3f6|soon', 'x', 'b1', answer);
  expect(answer).toHaveBeenCalledTimes(1);
  expect(engine.play).toHaveBeenCalledTimes(1);
});

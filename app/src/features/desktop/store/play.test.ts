import { freePlay, newTab, START_FEN, type Tab } from './model';
import { move } from './moves';
import { step } from './line';
import { startTrial } from './layers';
import { coachMove, engineMove, newGame, owesMove, playAs, playFen, playFrom, share, takeBack } from './play';

const fresh = (): Tab => newTab('a', { kind: 'play', label: null });
const sans = (tab: Tab) => tab.line.moves.map((one) => `${one.san} ${one.by}`);

test('a move starts the game, and Stockfish answers the position it was asked about', () => {
  const one = move(fresh(), 'e2e4', 0);
  expect(owesMove(one)).toBe(true);
  const two = engineMove(one, playFen(one), 'e7e5');
  expect(sans(two)).toEqual(['e4 me', 'e5 engine']);
  expect(owesMove(two)).toBe(false);
});

test('an answer that comes after the game has moved on is dropped', () => {
  const one = move(fresh(), 'e2e4', 0);
  const asked = playFen(one);
  const taken = takeBack(one);
  expect(engineMove(taken, asked, 'e7e5')).toBe(taken);
  const again = move(taken, 'd2d4', 0);
  expect(engineMove(again, asked, 'e7e5')).toBe(again);
});

test('on a phone the game takes the place of an empty chat, but not of a message being written', () => {
  expect(move(freePlay('a'), 'e2e4', 0).coachUp).toBe(false);
  expect(move({ ...freePlay('a'), draft: 'Is e4' }, 'e2e4', 0).coachUp).toBe(true);
});

test('the player moves only their own pieces, in their own turn', () => {
  const one = move(fresh(), 'e2e4', 0);
  expect(move(one, 'd2d4', 0)).toBe(one);
  expect(move(one, 'e7e5', 0)).toBe(one);
});

test('Black lets Stockfish begin', () => {
  const black = playAs(fresh(), 'black');
  expect(black.orientation).toBe('black');
  expect(owesMove(black)).toBe(true);
  expect(sans(engineMove(black, START_FEN, 'e2e4'))).toEqual(['e4 engine']);
});

test('the coach moves only with permission, and only in the position it thought about', () => {
  const alone = fresh();
  expect(coachMove(alone, START_FEN, 'e2e4')).toBe(alone);
  const shared = share(alone, true);
  expect(sans(coachMove(shared, START_FEN, 'e2e4'))).toEqual(['e4 coach']);
  const first = move(shared, 'd2d4', 0);
  expect(coachMove(first, START_FEN, 'e2e4')).toBe(first);
  const withdrawn = share(shared, false);
  expect(coachMove(withdrawn, START_FEN, 'e2e4')).toBe(withdrawn);
});

test('taking back undoes the player\'s move and the answer to it', () => {
  const one = move(fresh(), 'e2e4', 0);
  const two = engineMove(one, playFen(one), 'e7e5');
  expect(takeBack(two).line.moves).toEqual([]);
  expect(sans(takeBack(move(two, 'g1f3', 0)))).toEqual(['e4 me', 'e5 engine']);
  const black = engineMove(playAs(fresh(), 'black'), START_FEN, 'e2e4');
  expect(takeBack(black)).toBe(black);
});

test('looking back at an earlier move, a move is a trial and the game is untouched', () => {
  const one = move(fresh(), 'e2e4', 0);
  const two = engineMove(one, playFen(one), 'e7e5');
  const tried = move(step(two, -2), 'd2d4', 0);
  expect(tried.trial!.line.moves).toHaveLength(1);
  expect(sans(tried)).toEqual(sans(two));
  expect(owesMove(startTrial(one))).toBe(false);
});

test('a finished game takes no more moves', () => {
  let tab = fresh();
  for (const [mine, theirs] of [['f2f3', 'e7e5'], ['g2g4', 'd8h4']] as const) {
    tab = move(tab, mine, 0);
    tab = engineMove(tab, playFen(tab), theirs);
  }
  expect(owesMove(tab)).toBe(false);
  expect(move(tab, 'a2a3', 0)).toBe(tab);
  expect(newGame(tab).line.moves).toEqual([]);
});

test('playing on starts from the position, as the side to move', () => {
  const fen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
  const on = playFrom('b', { ...fresh(), opponent: 5 }, fen, 'Rapid loss');
  expect(on).toMatchObject({ side: 'black', opponent: 5, line: { start: fen, moves: [] } });
  expect(owesMove(on)).toBe(false);
});

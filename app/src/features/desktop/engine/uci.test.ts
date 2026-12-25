import { mateIn } from '../format';
import { parseBestMove, parseInfo } from './uci';

test('a line with its score, on White\'s side', () => {
  const text = 'info depth 12 seldepth 18 multipv 2 score cp 34 nodes 40211 nps 900000 hashfull 12 time 44 pv e2e4 e7e5 g1f3';
  expect(parseInfo(text, 'white')).toEqual({ depth: 12, rank: 1, cp: 34, moves: ['e2e4', 'e7e5', 'g1f3'] });
  expect(parseInfo(text, 'black')!.cp).toBe(-34);
});

test('mates are kept as the server keeps them', () => {
  expect(parseInfo('info depth 9 multipv 1 score mate 3 pv a1a8', 'white')!.cp).toBe(9997);
  expect(parseInfo('info depth 9 multipv 1 score mate 3 pv a1a8', 'black')!.cp).toBe(-9997);
  expect(parseInfo('info depth 9 multipv 1 score mate -2 pv a1a8', 'white')!.cp).toBe(-9998);
});

test('an ending that is surely won is no mate', () => {
  expect(mateIn(parseInfo('info depth 20 multipv 1 score cp 9165 pv a1a8', 'white')!.cp)).toBeNull();
  expect(mateIn(parseInfo('info depth 20 multipv 1 score cp 9165 pv a1a8', 'black')!.cp)).toBeNull();
});

test('anything that is not a finished line with a score is passed over', () => {
  expect(parseInfo('info depth 14 currmove e2e4 currmovenumber 1', 'white')).toBeNull();
  expect(parseInfo('info depth 14 multipv 1 score cp 80 lowerbound nodes 9 pv e2e4', 'white')).toBeNull();
  expect(parseInfo('info string NNUE evaluation using nn.nnue', 'white')).toBeNull();
  expect(parseInfo('info depth 0 score mate 0', 'white')).toBeNull();
  expect(parseInfo('uciok', 'white')).toBeNull();
});

test('the best move, and none when the game is over', () => {
  expect(parseBestMove('bestmove e7e8q ponder a1a2')).toBe('e7e8q');
  expect(parseBestMove('bestmove (none)')).toBe('');
  expect(parseBestMove('info depth 1')).toBeNull();
});

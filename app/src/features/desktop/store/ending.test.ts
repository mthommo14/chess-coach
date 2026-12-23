import { endingOf, lineFrom } from './line';
import { START_FEN } from './model';

const SHUFFLE = ['g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1', 'f6g8'];
const line = (start: string, ucis: readonly string[]) => {
  const made = lineFrom(start, ucis.map((uci) => ({ uci })), () => 'me');
  return { ...made, cursor: made.moves.length };
};

test('the same position three times is a draw at its end and not before it, however often it is asked', () => {
  const all = line(START_FEN, SHUFFLE);
  expect([all, { ...all, cursor: 7 }, all, { ...all, cursor: 0 }].map(endingOf)).toEqual(['draw', null, 'draw', null]);
});

test('two boards without a move each have their own ending', () => {
  const { moves } = line(START_FEN, []);
  const mated = { start: 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3', moves, cursor: 0 };
  expect([{ start: START_FEN, moves, cursor: 0 }, mated].map(endingOf)).toEqual([null, 'checkmate']);
});

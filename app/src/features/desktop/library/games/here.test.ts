import { EVERY, NOT_COUNTED } from '../../games';
import { lineFrom } from '../../store/line';
import { freeBoard, START_FEN, type Board, type Thread } from '../../store/model';
import { move } from '../../store/moves';
import { gameFrom, resign } from '../../store/play';
import { makeThread } from '../../store/threads';
import { aboutHere, endHere, gamesHere, isStockfish, narrowed, rowHere, saidHere } from './here';

const MOVES = ['e2e4', 'e7e5', 'g1f3'].map((uci) => ({ uci }));
const board = (id: string): Board => ({ ...gameFrom(id, { color: 'white', level: 3 }), line: lineFrom(START_FEN, MOVES, 'me') });
const over = (id: string) => resign(board(id));
const thread = (id: string, boards: readonly Board[], used: number): Thread => ({ ...makeThread(id, 'blue', boards), used });
const gone = (board: Board): Board => (board.subject.kind === 'play' ? { ...board, subject: { ...board.subject, looked: 'pgn1' } } : board);

describe('the games against Stockfish that nobody has gone through', () => {
  it('are those that are over, the last thread first', () => {
    const here = gamesHere([thread('a', [over('one')], 1), thread('b', [board('going'), over('two')], 2)]);
    expect(here.map((game) => [game.thread, game.board.id, game.outcome, game.opponent])).toEqual([
      ['b', 'two', 'lost', 'Stockfish, step 3'],
      ['a', 'one', 'lost', 'Stockfish, step 3'],
    ]);
  });

  it('are not those that have a review, nor a board that nobody has moved on, nor one of two people', () => {
    const two = resign(move({ ...freeBoard('two'), opponent: null }, 'e2e4', 0));
    expect(gamesHere([thread('a', [gone(over('one'))], 1), thread('b', [freeBoard('empty'), two], 2)])).toEqual([]);
  });

  it('are narrowed as the list of games is', () => {
    const lost = gamesHere([thread('a', [over('one')], 1)]);
    for (const asked of [EVERY, NOT_COUNTED, { ...EVERY, outcome: 'lost' }, { ...EVERY, words: 'stockfish lost' }] as const) expect(narrowed(lost, asked)).toEqual(lost);
    for (const asked of [{ ...EVERY, outcome: 'won' }, { ...EVERY, outcome: 'drew' }, { ...EVERY, words: 'vienna' }, { ...EVERY, seen: true }, { ...EVERY, kind: 'blitz' }] as const) expect(narrowed(lost, asked)).toEqual([]);
  });

  it('say how they ended and that they wait', () => {
    const [game] = gamesHere([thread('a', [over('one')], 1)]);
    expect(rowHere(game!, false)).toEqual({ title: 'Lost to Stockfish, step 3', detail: '2 moves. Not gone through yet' });
    expect(saidHere(game!)).toBe('You lost to Stockfish at step 3');
    expect(saidHere({ outcome: 'won', opponent: 'Stockfish' })).toBe('You beat Stockfish');
    expect(aboutHere(game!, false)).toBe('This is how it ended, after 2 moves. We have not gone through it yet.');
    // Nobody will go through it on the hosted copy, so nothing there says "yet".
    expect(rowHere(game!, true).detail).toBe('2 moves');
    expect(aboutHere(game!, true)).toBe('This is how it ended, after 2 moves. Practice games are not analysed on this site, but you can step through it.');
  });

  it('are shown where they ended, on a board of the page', () => {
    const [game] = gamesHere([thread('a', [over('one')], 1)]);
    expect(endHere(game!, 'new')).toMatchObject({ id: 'new', name: 'How it ended', line: { cursor: 3 }, caption: { left: 'Lost to Stockfish, step 3', under: 'After 2 moves.' } });
  });
});

test('a kept game against Stockfish is told from one of others', () => {
  expect(isStockfish({ opponent: 'Stockfish, step 1', players: null })).toBe(true);
  expect(isStockfish({ opponent: 'example_friend', players: null })).toBe(false);
  expect(isStockfish({ opponent: 'Stockfish', players: 'Alex against Stockfish' })).toBe(false);
});

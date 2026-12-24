import type { AiGame, GameReview } from '@/api/types';

import { freeBoard, PLAY, START_FEN, type Board, type GameSubject } from '../store/model';
import { aheadBy, hasSides, namesOf, takenBy, takenWords } from './sides';

const GAME: GameSubject = { kind: 'game', id: 'g_1', outcome: 'lost', opponent: 'example_friend', endedAt: null, players: null, ready: true, moments: null, toSee: null };
const board = (set: Partial<Board> = {}): Board => freeBoard('b_1', { opponent: null, ...set });

test('who plays at a board, before anything has come from the server', () => {
  expect(hasSides(board())).toBe(false);
  expect(hasSides(board({ opponent: 4 }))).toBe(true);
  expect(hasSides(board({ subject: { ...PLAY, people: { turns: false } } }))).toBe(true);
  expect(hasSides(board({ subject: GAME }))).toBe(true);
  // On a page of the library the page says what the board is.
  expect(hasSides(board({ subject: GAME, caption: { left: 'Your last game', right: null, under: '' } }))).toBe(false);
});

test('the names of both sides', () => {
  expect(namesOf(board({ opponent: 4, side: 'black' }), {})).toEqual({ white: 'Stockfish, step 4', black: 'You' });
  expect(namesOf(board({ subject: { ...PLAY, people: { turns: false } } }), {})).toEqual({ white: 'White', black: 'Black' });
  expect(namesOf(board({ subject: GAME, side: 'white' }), {})).toEqual({ white: 'You', black: 'example_friend' });
  // The review knows which side it was, and the board may have been opened by the game's id alone.
  const review = { id: 'g_1', color: 'black', opponent: 'example_friend', players: null } as GameReview;
  expect(namesOf(board({ subject: { ...GAME, opponent: null }, side: 'white' }), { review })).toEqual({ white: 'example_friend', black: 'You' });
  expect(namesOf(board({ subject: { ...GAME, players: 'Alex against example_player' } }), {})).toEqual({ white: 'Alex', black: 'example_player' });
});

test('a pasted game has the names it came with, before it is kept', () => {
  const pasted = (pgn: string, set: Partial<Board> = {}) => board({ subject: { ...PLAY, pasted: pgn }, ...set });
  const one = pasted('[Event "?"]\n[White "Alex"]\n[Black "Sam"]\n\n1. e4 e5 *');
  expect(hasSides(one)).toBe(true);
  expect(namesOf(one, {})).toEqual({ white: 'Alex', black: 'Sam' });
  // What it does not say is not made up.
  expect(namesOf(pasted('[White "?"]\n[Black "Sam"]\n\n1. e4 *'), {})).toEqual({ white: 'White', black: 'Sam' });
  expect(namesOf(pasted('1. e4 e5 *'), {})).toEqual({ white: 'White', black: 'Black' });
  // Who goes on in it against Stockfish plays it themself.
  expect(namesOf(pasted('[White "Alex"]\n[Black "Sam"]\n\n1. e4 *', { opponent: 4, side: 'black' }), {})).toEqual({ white: 'Stockfish, step 4', black: 'You' });
});

test('two AIs have their names once the game is here', () => {
  const live = board({ subject: { kind: 'ai', id: 'a_1', title: 'Opus against Stockfish', status: 'playing', mine: null } });
  expect(namesOf(live, {})).toEqual({ white: '', black: '' });
  expect(namesOf(live, { ai: { id: 'a_1', white: { name: 'Opus' }, black: { name: 'Stockfish' } } as AiGame })).toEqual({ white: 'Opus', black: 'Stockfish' });
});

test('what was taken comes from the two positions', () => {
  // After 1.e4 d5 2.exd5 Qxd5 3.Nc3 Qxg2 4.Bxg2.
  const now = 'rnb1kbnr/ppp1pppp/8/8/8/2N5/PPPP1PBP/R1BQK1NR b KQkq - 0 4';
  expect(takenBy('white', START_FEN, now)).toEqual(['bQ', 'bP']);
  expect(takenBy('black', START_FEN, now)).toEqual(['wP', 'wP']);
  expect(aheadBy('white', now)).toBe(8);
  expect(aheadBy('black', now)).toBe(0);
  expect(takenBy('white', now, now)).toEqual([]);
});

test('a pawn that became a queen was not taken', () => {
  expect(takenBy('black', '4k3/P7/8/8/8/8/P7/4K3 w - - 0 1', 'Q3k3/8/8/8/8/8/P7/4K3 b - - 0 1')).toEqual([]);
  expect(takenBy('white', '4k3/P7/8/8/8/8/p7/4K3 w - - 0 1', 'Q3k3/8/8/8/8/8/8/4K3 b - - 0 1')).toEqual(['bP']);
});

test('the same in words', () => {
  expect(takenWords(['wR', 'wP', 'wP'], 2)).toBe('has taken a rook and 2 pawns, 2 ahead');
  expect(takenWords(['bQ'], 0)).toBe('has taken a queen');
  expect(takenWords([], 3)).toBe('3 ahead');
  expect(takenWords([], 0)).toBe('');
});

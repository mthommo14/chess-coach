import type { AiGame, GameReview } from '@/api/types';

import { lineFrom } from '../store/line';
import { freeBoard, PLAY, START_FEN, type Board, type GameSubject, type PuzzlesSubject } from '../store/model';
import { aheadBy, hasSides, namesOf, queensAreOff, takenBy, takenWords, wayHere } from './sides';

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

describe('a puzzle', () => {
  // A game in which the queens came off on d8: 1.e4 e5 2.Nf3 Nc6 3.d4 d6 4.dxe5 dxe5 5.Qxd8+ Nxd8.
  const NOW = 'r1bnkbnr/ppp2ppp/8/4p3/4P3/5N2/PPP2PPP/RNB1KB1R w KQkq - 0 6';
  const on = (puzzle: object | null): Board => {
    const subject = { kind: 'puzzles', id: 's_1', session: { puzzle } } as unknown as PuzzlesSubject;
    return board({ subject, side: 'white', line: { start: NOW, moves: [], cursor: 0 } });
  };
  const own = (color: 'white' | 'black') => on({ puzzle: { game: { opponent: 'example_friend', my_color: color } } });

  test('has two sides from before it is here until the set is over', () => {
    expect(hasSides(own('white'))).toBe(true);
    expect(hasSides(board({ subject: { kind: 'puzzles', id: 's_1', session: null } as unknown as PuzzlesSubject }))).toBe(true);
    expect(hasSides(on(null))).toBe(false);
  });

  test('from a game of the player says who they were in it, also where the other side is to be solved for', () => {
    expect(namesOf(own('white'), {})).toEqual({ white: 'You', black: 'example_friend' });
    expect(namesOf(own('black'), {})).toEqual({ white: 'example_friend', black: 'You' });
    expect(namesOf(on({ puzzle: { game: null } }), {})).toEqual({ white: 'White', black: 'Black' });
    expect(namesOf(board({ subject: { kind: 'puzzles', id: 's_1', session: null } as unknown as PuzzlesSubject }), {})).toEqual({ white: '', black: '' });
  });

  test('says what is gone from the board, though it begins in the middle of a game', () => {
    expect(takenBy('white', wayHere(own('white')))).toEqual(['bQ', 'bP']);
    expect(takenBy('black', wayHere(own('white')))).toEqual(['wQ', 'wP']);
    expect(queensAreOff(NOW)).toBe(true);
    // A queen on one side is enough, and the letters of castling are none.
    expect(queensAreOff('4k3/8/8/8/8/8/8/3QK2R w K - 0 1')).toBe(false);
    expect(queensAreOff(START_FEN)).toBe(false);
  });
});

test('a game that goes on from a puzzle has the taken pieces that stood beside the puzzle', () => {
  const start = '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 30';
  const line = { start, moves: [], cursor: 0 };
  const after = { kind: 'puzzles', id: 's1' } as unknown as PuzzlesSubject;
  expect([board({ subject: after, line }), board({ subject: { ...PLAY, after }, line }), board({ line })].map((one) => wayHere(one)[0])).toEqual([START_FEN, START_FEN, start]);
});

test('two AIs have their names once the game is here', () => {
  const live = board({ subject: { kind: 'ai', id: 'a_1', title: 'Opus against Stockfish', status: 'playing', mine: null } });
  expect(namesOf(live, {})).toEqual({ white: '', black: '' });
  expect(namesOf(live, { ai: { id: 'a_1', white: { name: 'Opus' }, black: { name: 'Stockfish' } } as AiGame })).toEqual({ white: 'Opus', black: 'Stockfish' });
});

test('what was taken comes from the two positions', () => {
  // After 1.e4 d5 2.exd5 Qxd5 3.Nc3 Qxg2 4.Bxg2.
  const now = 'rnb1kbnr/ppp1pppp/8/8/8/2N5/PPPP1PBP/R1BQK1NR b KQkq - 0 4';
  expect(takenBy('white', [START_FEN, now])).toEqual(['bQ', 'bP']);
  expect(takenBy('black', [START_FEN, now])).toEqual(['wP', 'wP']);
  expect(aheadBy('white', now)).toBe(8);
  expect(aheadBy('black', now)).toBe(0);
  expect(takenBy('white', [now, now])).toEqual([]);
});

test('a pawn that became a queen was not taken', () => {
  expect(takenBy('black', ['4k3/P7/8/8/8/8/P7/4K3 w - - 0 1', 'Q3k3/8/8/8/8/8/P7/4K3 b - - 0 1'])).toEqual([]);
  expect(takenBy('white', ['4k3/P7/8/8/8/8/p7/4K3 w - - 0 1', 'Q3k3/8/8/8/8/8/8/4K3 b - - 0 1'])).toEqual(['bP']);
});

test('a queen that was taken stays taken when a pawn becomes a new one', () => {
  const played = (start: string, ...moves: string[]) => ({ ...lineFrom(start, moves.map((uci) => ({ uci })), 'me'), cursor: moves.length });
  const line = played(START_FEN, 'd2d4', 'e7e5', 'd4e5', 'd7d6', 'e5d6', 'b8c6', 'd6c7', 'd8d1', 'e1d1', 'c8d7', 'c7c8q');
  expect(takenBy('black', wayHere(board({ line })))).toEqual(['wQ']);
  expect(takenBy('white', wayHere(board({ line })))).toEqual(['bQ', 'bP', 'bP', 'bP']);
  // It goes by the position that is looked at, and by what is tried from there.
  expect(takenBy('black', wayHere(board({ line: { ...line, cursor: 7 } })))).toEqual([]);
  const trial = { line: played(line.moves[6]!.fen, 'd8c7') } as Board['trial'];
  expect(takenBy('black', wayHere(board({ line, trial })))).toEqual(['wP']);
});

test('the same in words', () => {
  expect(takenWords(['wR', 'wP', 'wP'], 2)).toBe('has taken a rook and 2 pawns, 2 ahead');
  expect(takenWords(['bQ'], 0)).toBe('has taken a queen');
  expect(takenWords([], 3)).toBe('3 ahead');
  expect(takenWords([], 0)).toBe('');
});

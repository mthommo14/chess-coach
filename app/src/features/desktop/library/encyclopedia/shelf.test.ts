import { foundWords, gameWords, levelWord, paragraphs, playOut, rankOf, sideOf, suits, writtenFor } from './shelf';

test('a note says who it is for only when that is above the player', () => {
  expect(writtenFor('club', rankOf('beginner'))).toBe('Written for club players');
  expect(writtenFor('club', rankOf('club'))).toBeNull();
  expect(writtenFor('improver', rankOf('new'))).toBe('Written for players who know the basics');
  expect(writtenFor('everyone', rankOf('new'))).toBeNull();
  expect(writtenFor('expert', rankOf(null))).toBe('Written for strong players');
  expect(levelWord('club', rankOf('beginner'))).toBe('Club');
  expect(levelWord('club', rankOf('club'))).toBeUndefined();
});

test('what is too hard suits less than what is too easy', () => {
  expect(suits('expert', rankOf('club'))).toBeGreaterThan(suits('improver', rankOf('club')));
  expect(suits('beginner', rankOf('beginner'))).toBe(suits('improver', rankOf('beginner')));
});

test('each sentence is a paragraph, and a list stays a list', () => {
  expect(paragraphs('One.\nTwo.\nThree.')).toBe('One.\n\nTwo.\n\nThree.');
  expect(paragraphs('One.\n\nTwo:\n\n- a\n- b\n  more')).toBe('One.\n\nTwo:\n\n- a\n- b\n  more');
  expect(paragraphs('First:\n1. a\n2. b')).toBe('First:\n1. a\n2. b');
});

test('a famous game is named with its result in words', () => {
  const game = { white: 'Paul Morphy', black: 'Duke of Brunswick', event: 'Paris', year: 1858, result: '1-0', source: '' };
  expect(gameWords(game)).toBe('Paul Morphy against Duke of Brunswick, Paris, 1858. White won.');
  expect(gameWords({ ...game, result: '*' })).toBe('Paul Morphy against Duke of Brunswick, Paris, 1858.');
});

const board = (start_fen: string, set: object = {}) => ({ start_fen, moves: [], orientation: 'white', verdict: null, answer: null, name: null, question: null, text: '', ...set }) as never;
const note = (topic: string, boards: readonly never[]) => ({ topic, title: 'The Vienna Gambit', opening: null, boards });
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

test('an opening is played on from where it begins, by the side it belongs to', () => {
  const play = playOut(note('openings', [board(START, { moves: [{ uci: 'e2e4', san: 'e4' }, { uci: 'c7c6', san: 'c6' }], orientation: 'black' })]));
  expect(play).toMatchObject({ color: 'black', goal: null, title: 'Vienna Gambit against Stockfish' });
  expect(play!.fen).toMatch(/^rnbqkbnr\/pp1ppppp\/2p5\/8\/4P3\//);
  expect(sideOf(play!.fen)).toBe('black');
});

test('an ending is won by the side that wins it, or held by the side with less', () => {
  expect(playOut(note('endgames', [board('4k3/8/4K3/4P3/8/8/8/8 b - - 0 1', { verdict: 'White wins' })]))).toMatchObject({ color: 'white', goal: 'win' });
  expect(playOut(note('endgames', [board('4k3/8/8/4K3/4P3/8/8/8 b - - 0 1', { verdict: 'Draw' })]))).toMatchObject({ color: 'black', goal: 'draw' });
  // Nobody has less, so nobody holds.
  expect(playOut(note('endgames', [board('4k3/8/8/8/8/8/8/4K3 w - - 0 1', { verdict: 'Draw' })]))).toBeNull();
  expect(playOut(note('endgames', [board(START, { answer: { uci: 'e2e4', san: 'e4' } })]))).toBeNull();
  expect(playOut(note('tactics', [board(START)]))).toBeNull();
});

test('how much was found is said to those who cannot see it', () => {
  expect(foundWords({ notes: [], openings: [] })).toBe('Nothing found');
  expect(foundWords({ notes: [{} as never], openings: [] })).toBe('1 thing found');
  expect(foundWords({ notes: [{} as never], openings: [{} as never] })).toBe('2 things found');
});

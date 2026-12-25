import { besides, captionOf, foundWords, gameWords, groupsOf, paragraphs, playOut, pointOf, rankOf, sourceName, suits, writtenFor } from './shelf';

test('a note says who it is for only when that is above the player', () => {
  expect(writtenFor('club', rankOf('beginner'))).toBe('Written for club players');
  expect(writtenFor('club', rankOf('club'))).toBeNull();
  expect(writtenFor('improver', rankOf('new'))).toBe('Written for players who know the basics');
  expect(writtenFor('everyone', rankOf('new'))).toBeNull();
  expect(writtenFor('expert', rankOf(null))).toBe('Written for strong players');
});

const listed = (id: string, level: string, board = true) => ({ id, topic: 'tactics', title: id, about: '', level, has_board: board, board: board ? { fen: '', orientation: 'white', last_move: null } : null }) as never;

test('a topic is grouped by who it is for, and the next page of it is the next one in that order', () => {
  const notes = [listed('hard', 'expert'), listed('words', 'beginner', false), listed('first', 'beginner'), listed('all', 'everyone')];
  expect(groupsOf(notes).map(({ title, notes: some }) => [title, some.map((one) => one.id)])).toEqual([['To begin with', ['first', 'words']], ['For everyone', ['all']], ['For strong players', ['hard']]]);
  expect(besides(notes, 'words')).toMatchObject({ before: { id: 'first' }, after: { id: 'all' } });
  expect(besides(notes, 'first').before).toBeNull();
  expect(besides(notes, 'hard').after).toBeNull();
  expect(besides(notes, 'gone')).toEqual({ before: null, after: null });
});

test('beside a diagram stands what is so there, and never what gives a move away', () => {
  const one = { name: null, text: 'The rook is gone.', verdict: 'White wins', question: null };
  const about = { title: 'Forks', game: null };
  expect(captionOf(one, about, false)).toEqual({ head: 'White wins', says: 'The rook is gone.' });
  expect(captionOf({ ...one, name: 'The bridge' }, about, false).head).toBe('The bridge');
  expect(captionOf({ ...one, verdict: 'Nc7+ is allowed' }, about, false).head).toBeNull();
  expect(captionOf({ ...one, question: 'Win the rook.' }, about, true)).toEqual({ head: 'A move to find', says: 'Win the rook.' });
  expect(captionOf({ ...one, text: 'Forks', verdict: 'About equal' }, about, false)).toEqual({ head: 'How it begins', says: 'About equal.' });
  expect(captionOf({ ...one, text: 'Forks', verdict: null }, { ...about, game: {} as never }, false)).toEqual({ head: 'The whole game', says: null });
});

test('a diagram of a whole line shows where it leads, and any other where it begins', () => {
  const moves = [{ uci: 'e2e4', san: 'e4' }, { uci: 'e7e5', san: 'e5' }];
  expect(pointOf({ start_fen: START, moves }, false)).toBe(2);
  expect(pointOf({ start_fen: START, moves }, true)).toBe(0);
  expect(pointOf({ start_fen: '4k3/8/8/8/8/8/8/4K2R w - - 0 1', moves }, false)).toBe(0);
});

test('a source is called by the name people know', () => {
  expect(sourceName('https://en.wikipedia.org/wiki/Opera_Game')).toBe('Wikipedia');
  expect(sourceName('https://www.pgnmentor.com/files.html')).toBe('PGN Mentor');
  expect(sourceName('https://www.example.org/a')).toBe('example.org');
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

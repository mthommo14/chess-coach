import type { EncyclopediaFound, GameSummary, PuzzleSetSummary } from '@/api/types';

import { bestOf, find, fits, meaningOf, openingName, type Known } from './find';
import type { Answer } from './latest';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const vienna: EncyclopediaFound['openings'][number] = {
  name: 'Vienna Game: Vienna Gambit',
  eco: 'C29',
  moves: ['e2e4 e4', 'e7e5 e5', 'b1c3 Nc3', 'g8f6 Nf6', 'f2f4 f4'].map((one) => ({ uci: one.split(' ')[0]!, san: one.split(' ')[1]! })),
};
const game = { id: 'g1', outcome: 'won', opponent: 'Alex', opening: 'Vienna Game', ended_at: '2026-11-12T03:00:00Z' } as GameSummary;
const set = { id: 's1', title: 'Queen sacrifices', attempted: 4, count: 10, first_fen: START, orientation: 'white' } as PuzzleSetSummary;
const known: Known = {
  threads: [{ id: 't1', title: 'The Vienna Gambit', about: 'Lesson', fen: START, flip: false, color: 'blue' }],
  places: [{ view: 'games', label: 'Games' }, { view: 'puzzles', label: 'Puzzles' }],
  sets: [set],
  lessons: [],
  walks: [],
  games: null,
  found: null,
  fetches: true,
};
/** What the server found for these words. */
const said = <T,>(words: string, data: T): Answer<T> => ({ words, data });
const viennas = said('vienna', { openings: [vienna], notes: [] });
const titles = (typed: string, more: Partial<Known> = {}) => find(typed, { ...known, ...more }, new Date('2026-12-23T04:00:00Z')).map((one) => one.title);

test('with nothing typed it offers what can be done and the threads used last', () => {
  expect(titles('')).toEqual(['New thread', 'Turn the board', 'A new game', 'Set up a position', 'Paste a game or a position', 'Look for new games', 'The Vienna Gambit']);
  expect(titles('', { fetches: false })).not.toContain('Look for new games');
});

test('an opening can be taught or played, and what is there already is found with it', () => {
  expect(titles('vienna', { games: said('vienna', [game]), found: viennas })).toEqual([
    'Teach me the Vienna Gambit', 'Play the Vienna Gambit against Stockfish', 'Ask the coach: vienna', 'The Vienna Gambit', 'Beat Alex',
  ]);
  const rows = find('vienna', { ...known, games: said('vienna', [game]), found: viennas }, new Date('2026-12-23T04:00:00Z'));
  expect(rows.map((one) => one.detail)).toEqual(['A lesson on the Vienna Game', 'From move 3', undefined, 'Lesson', 'Vienna Game, 12 November']);
});

test('a row has the position the server gives it, from the side it is seen from', () => {
  const pictured = { ...game, board: { fen: START, orientation: 'black', last_move: null } } as GameSummary;
  expect(find('alex', { ...known, games: said('alex', [pictured]) }).find((one) => one.id === 'game:g1')).toMatchObject({ fen: START, flip: true });
});

test('what the server found for other words is still listed, and leads nowhere', () => {
  const note: EncyclopediaFound['notes'][number] = { id: 'n1', topic: 'openings', title: 'The Vienna Game', about: 'An opening', level: 'everyone', has_board: true };
  const before = { ...known, games: said('alex', [game]), found: said('vienna', { openings: [vienna], notes: [note] }) };
  const rows = (typed: string) => find(typed, before).map((one) => [one.id, one.old ?? false]);
  // The list is the same as before the next letter, so that nothing jumps.
  expect(rows('london')).toEqual([
    ['teach:Vienna Game: Vienna Gambit', true],
    ['play:Vienna Game: Vienna Gambit', true],
    ['ask', false],
    ['game:g1', true],
    ['note:n1', true],
  ]);
  // What the page finds by itself belongs to what is typed, at once.
  expect(rows('vienna g').filter(([, old]) => !old).map(([id]) => id)).toEqual(['ask', 'thread:t1']);
  expect(rows('puz')).toContainEqual(['place:puzzles', false]);
  // Each answer for itself, and for what it was asked about: "teach me the vienna" asks about "vienna".
  expect(rows('teach me the  vienna ')).toEqual([['teach:Vienna Game: Vienna Gambit', false], ['ask', false], ['thread:t1', false], ['game:g1', true], ['note:n1', false]]);
});

test('a place of the library is found by its name', () => {
  expect(titles('puz')).toEqual(['Ask the coach: puz', 'Puzzles']);
});

test('a place is found by what is in it too, and a slip is only forgiven where the words mean nothing else', () => {
  const places = [...known.places, { view: 'you' as const, label: 'Alex' }];
  const slip = { openings: [vienna], notes: [] };
  expect(titles('settings', { places, found: said('settings', slip) })).toEqual(['Ask the coach: settings', 'Alex']);
  expect(find('settings', { ...known, places })[1]!.detail).toBe('You and your settings');
  expect(titles('viena', { places, found: said('viena', slip) })[0]).toBe('Teach me the Vienna Gambit');
});

test('Enter takes what was found, and asks the coach only what is a question or found nowhere', () => {
  const best = (typed: string) => {
    const found = find(typed, known);
    return found[bestOf(typed, found)]!.title;
  };
  expect(best('puz')).toBe('Puzzles');
  expect(best('')).toBe('New thread');
  expect(best('zzz')).toBe('Ask the coach about it');
  expect(best('is the vienna gambit good?')).toBe('Ask the coach: is the vienna gambit good?');
});

test('who says what they want gets only that', () => {
  expect(titles('teach me the vienna', { found: viennas })[0]).toBe('Teach me the Vienna Gambit');
  expect(titles('play the vienna against stockfish', { found: viennas })).toEqual(['Play the Vienna Gambit against Stockfish', 'Ask the coach: play the vienna against stockfish', 'The Vienna Gambit']);
});

test('a question goes to the coach first, and so does what is found nowhere', () => {
  expect(titles('why is my king not safe?')[0]).toBe('Ask the coach: why is my king not safe?');
  expect(titles('zzz')).toEqual(['Ask the coach about it']);
});

test('words fit by their beginnings, without capitals, accents or apostrophes', () => {
  expect(fits('vie gam', 'Vienna Gambit')).toBe(true);
  expect(fits('kings', "King's Indian")).toBe(true);
  expect(fits('reti', 'Réti Opening')).toBe(true);
  expect(fits('ambit', 'Vienna Gambit')).toBe(false);
});

test('what somebody means by a few words', () => {
  expect(meaningOf(' Teach me  the Alien Gambit')).toEqual({ verb: 'teach', about: 'Alien Gambit' });
  expect(meaningOf('play the vienna against Stockfish')).toEqual({ verb: 'play', about: 'vienna' });
  expect(meaningOf('player')).toEqual({ verb: null, about: 'player' });
  expect(openingName('Italian Game')).toEqual({ short: 'Italian Game', family: null });
  expect(openingName('Giuoco Piano Game: ...5.d3 h6')).toEqual({ short: 'Giuoco Piano Game', family: null });
  expect(openingName('Ruy Lopez: Exchange Variation...5.d4 exd4')).toEqual({ short: 'Exchange Variation', family: 'Ruy Lopez' });
});

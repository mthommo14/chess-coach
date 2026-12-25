import type { EncyclopediaFound, GameSummary, NoteSummary, PuzzleSetSummary } from '@/api/types';

import { bestOf, find, GROUPS, meaningOf, openingName, type Group, type Known } from './find';
import type { Answer } from './latest';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
type Opening = EncyclopediaFound['openings'][number];
const vienna: Opening = {
  name: 'Vienna Game: Vienna Gambit',
  eco: 'C29',
  moves: ['e2e4 e4', 'e7e5 e5', 'b1c3 Nc3', 'g8f6 Nf6', 'f2f4 f4'].map((one) => ({ uci: one.split(' ')[0]!, san: one.split(' ')[1]! })),
};
const opening = (name: string): Opening => ({ ...vienna, name });
const game = { id: 'g1', outcome: 'won', opponent: 'Alex', opening: 'Vienna Game', ended_at: '2026-11-12T03:00:00Z' } as GameSummary;
const set = { id: 's1', title: 'Queen sacrifices', attempted: 4, count: 10, first_fen: START, orientation: 'white' } as PuzzleSetSummary;
const note = (title: string, about = 'A note'): NoteSummary => ({ id: title, topic: 'tactics', title, about, level: 'everyone', has_board: true, board: null });
const known: Known = {
  threads: [{ id: 't1', title: 'The Vienna Gambit', about: 'Lesson', fen: START, flip: false, color: 'blue' }],
  places: [{ view: 'games', label: 'Games' }, { view: 'puzzles', label: 'Puzzles' }],
  sets: [set],
  lessons: [],
  walks: [],
  notes: [],
  last: null,
  games: null,
  found: null,
  fetches: true,
  dark: false,
  sounds: true,
  engine: true,
  game: false,
};
const now = new Date('2026-12-23T04:00:00Z');
/** What the server found for these words. */
const said = <T,>(words: string, data: T): Answer<T> => ({ words, data });
const viennas = said('vienna', { openings: [vienna], notes: [] });
const titles = (typed: string, more: Partial<Known> = {}) => find(typed, { ...known, ...more }, { now }).map((one) => one.title);

// ---------- the best row first ----------

/** As much as there is in a real library, so that each word has something to be mistaken for. */
const full: Known = {
  ...known,
  threads: [
    { id: 't1', title: 'Fork and pin on f7', about: 'Yesterday', fen: START, flip: false, color: 'blue' },
    { id: 't2', title: 'Why did I lose with Black?', about: 'Monday', fen: START, flip: true, color: 'blue' },
    { id: 't3', title: 'My last game against the Sicilian', about: 'Monday', fen: START, flip: true, color: 'blue' },
  ],
  places: [
    { view: 'games', label: 'Games' }, { view: 'puzzles', label: 'Puzzles' }, { view: 'lessons', label: 'Openings' }, { view: 'ai', label: 'AI games' },
    { view: 'encyclopedia', label: 'Encyclopedia' }, { view: 'progress', label: 'Progress' }, { view: 'you', label: 'Alex' },
  ],
  sets: [{ ...set, title: 'Puzzles about forks' }],
  notes: ['Pins', 'Breaking a pin', 'Forks', 'The Sicilian Defence', 'Rook endings: the Lucena position', 'Darkness on the board', 'Playing for a win', 'The last rank', 'Black and White'].map((title) => note(title)),
  last: game,
  game: true,
};
const first = (typed: string, more: Partial<Known> = {}) => {
  const found = find(typed, { ...full, ...more }, { now });
  return found[bestOf(typed, found)]!;
};

test.each<[string, string]>([
  ['pin', 'Pins'],
  ['fork', 'Forks'],
  ['sicilian', 'The Sicilian Defence'],
  ['my last game', 'Your last game: Beat Alex'],
  ['play', 'Play a new game'],
  ['dark', 'Dark theme'],
  ['settings', 'Settings'],
  ['rook endgame', 'Puzzles: rook endings'],
  ['black', 'Play Black against Stockfish'],
  ['puzzles', 'Puzzles'],
])('"%s" has what it means on the first row: %s', (typed, title) => {
  expect(find(typed, full, { now })[0]!.title).toBe(title);
  expect(first(typed).title).toBe(title);
});

test.each<[string, string]>([
  ['play black', 'Play Black against Stockfish'],
  ['play as white', 'Play White against Stockfish'],
  ['flip', 'Turn the board'],
  ['light', 'Light theme'],
  ['mute', 'Turn the sounds off'],
  ['engine', 'Turn the engine off'],
  ['win chance', 'Turn the engine off'],
  ['pgn', 'Paste a game or a position'],
  ['copy pgn', 'Copy the game'],
  ['copy fen', 'Copy the position'],
  ['screenshot', 'Save a picture of the board'],
  ['friend', 'Play a person here'],
  ['stats', 'Progress'],
])('"%s" is something to do or a place to go: %s', (typed, title) => {
  expect(first(typed).title).toBe(title);
});

// "Set" is a whole word already.
test.each<[string, string]>([
  ['puz','Puzzles'], ['set', 'Set up a position'], ['sett', 'Settings'],['dar', 'Dark theme'], ['sic', 'The Sicilian Defence'], ['pro', 'Progress'], ['ope', 'Openings'], ['fli', 'Turn the board'], ['new', 'New thread'],
])('three letters are enough: "%s" leads to %s', (typed, title) => {
  expect(first(typed).title).toBe(title);
});

test('what the server finds later does not push the best row down', () => {
  const later = { found: said('sicilian', { openings: [opening('Sicilian Defense'), opening('Sicilian Defense: Najdorf Variation')], notes: [note('The Sicilian Defence'), note('The open file')] }), games: said('sicilian', [{ ...game, opening: 'Sicilian Defense' }]) };
  expect(first('sicilian', later).title).toBe('The Sicilian Defence');
  expect(find('sicilian', { ...full, ...later }, { now }).filter(({ title }) => title === 'The Sicilian Defence')).toHaveLength(1);
});

test('two of each kind are listed, and the rest is one press away', () => {
  const notes = ['Pins', 'Pins in the opening', 'Breaking a pin', 'Pinned pieces'].map((title) => note(title));
  const rows = (open?: Group) => find('pin', { ...known, notes }, { now, open: new Set(open ? [open] : []) }).filter(({ group }) => group === 'Encyclopedia');
  expect(rows().map(({ title }) => title)).toEqual(['Pins', 'Pins in the opening', '2 more']);
  expect(rows()[2]!.goal).toEqual({ do: 'more', group: 'Encyclopedia', next: 'note:Breaking a pin' });
  expect(rows('Encyclopedia').map(({ title }) => title)).toEqual(['Pins', 'Pins in the opening', 'Breaking a pin', 'Pinned pieces']);
  // One more row takes no more room than the words that there is one.
  expect(find('pin', { ...known, notes: notes.slice(0, 3) }, { now }).some(({ goal }) => goal.do === 'more' && goal.group === 'Encyclopedia')).toBe(false);
});

test('the rows of a kind stand together, whatever was typed', () => {
  for (const typed of ['', 'p', 'pin', 'game', 'black', 'vienna', 'the', 'why is that?']) {
    const groups = find(typed, { ...full, found: viennas, games: said('vienna', [game]) }, { now }).map(({ group }) => group);
    const runs = groups.filter((group, index) => group !== groups[index - 1]);
    expect(runs).toHaveLength(new Set(groups).size);
    expect(groups.every((group) => GROUPS.includes(group))).toBe(true);
  }
});

test('the sounds, the engine and the theme say how they are now, and a game is only copied where there is one', () => {
  const dark = find('theme', { ...known, dark: true }, { now });
  expect(dark.map(({ title, detail }) => [title, detail]).slice(0, 2)).toEqual([['Dark theme', 'It is on now'], ['Light theme', undefined]]);
  expect(titles('sound', { sounds: false })[0]).toBe('Turn the sounds on');
  expect(titles('engine', { engine: false })[0]).toBe('Turn the engine on');
  expect(titles('copy')).not.toContain('Copy the game');
  expect(titles('copy', { game: true })).toContain('Copy the game');
});

// ---------- what is found ----------

test('with nothing typed there are the places with their letters, and none of them is meant yet', () => {
  const rows = find('', known);
  expect(rows.map(({ title, hotkey }) => `${hotkey} ${title}`)).toEqual(['P Play', 'G Games', 'U Puzzles', 'L Lessons', 'E Encyclopedia', 'R Progress', 'I AI games']);
  expect(bestOf('', rows)).toBe(-1);
  expect(bestOf('  ', rows)).toBe(-1);
});

test('new games are looked for only where there is an account', () => {
  expect(titles('refresh')).toContain('Look for new games');
  expect(titles('refresh', { fetches: false })).not.toContain('Look for new games');
});

test('an opening has the board that its moves lead to, as the side sees it that made the last of them', () => {
  const rows = find('vienna', { ...known, found: viennas }, { now });
  const row = rows.find(({ title }) => title === 'Teach me the Vienna Gambit')!;
  expect(row).toMatchObject({ fen: expect.stringMatching(/^rnbqkb1r\/pppp1ppp\/5n2\/4p3\/4PP2\/2N5\/PPPP2PP\/R1BQKBNR b/), flip: false });
});

test('an opening can be taught or played, and what is there already is found with it', () => {
  const rows = find('vienna', { ...known, games: said('vienna', [game]), found: viennas }, { now });
  expect(rows.map(({ title, detail }) => [title, detail])).toEqual([
    ['The Vienna Gambit', 'Lesson'],
    ['Teach me the Vienna Gambit', 'A lesson on the Vienna Game'],
    ['Play the Vienna Gambit against Stockfish', 'From move 3'],
    ['Beat Alex', 'Vienna Game, 12 November'],
    ['Ask the coach: vienna', undefined],
  ]);
});

test('a row has the position the server gives it, from the side it is seen from', () => {
  const pictured = { ...game, board: { fen: START, orientation: 'black', last_move: null } } as GameSummary;
  expect(find('alex', { ...known, games: said('alex', [pictured]) }).find((one) => one.id === 'game:g1')).toMatchObject({ fen: START, flip: true });
});

test('what the server found for other words is still listed, and leads nowhere', () => {
  const before = { ...known, games: said('alex', [game]), found: said('vienna', { openings: [vienna], notes: [{ ...note('The Vienna Game'), id: 'n1' }] }) };
  const rows = (typed: string) => find(typed, before).map((one) => [one.id, one.old ?? false]);
  // What was there before the next letter is still there, so that the list does not empty and fill again.
  expect(rows('london')).toEqual([
    ['note:n1', true],
    ['teach:Vienna Game: Vienna Gambit', true],
    ['play:Vienna Game: Vienna Gambit', true],
    ['game:g1', true],
    ['ask', false],
  ]);
  // What the page finds by itself belongs to what is typed, at once, and so does a note that is called so.
  expect(rows('vienna g').filter(([, old]) => !old).map(([id]) => id)).toEqual(['thread:t1', 'note:n1', 'ask']);
  expect(rows('puz')).toContainEqual(['place:puzzles', false]);
  // Each answer for itself, and for what it was asked about: "teach me the vienna" asks about "vienna".
  expect(rows('teach me the  vienna ')).toEqual([['teach:Vienna Game: Vienna Gambit', false], ['thread:t1', false], ['note:n1', false], ['game:g1', true], ['ask', false]]);
});

test('a place is found by what is in it too, and a slip is only forgiven where the words mean nothing else', () => {
  const places = [...known.places, { view: 'you' as const, label: 'Alex' }];
  const slip = { openings: [vienna], notes: [] };
  expect(titles('settings', { places, found: said('settings', slip) })).toEqual(['Settings', 'Ask the coach: settings']);
  expect(find('settings', { ...known, places })[0]!.detail).toBe('Alex: your level, the look and the sounds');
  expect(titles('alex', { places })[0]).toBe('Settings');
  expect(titles('viena', { places, threads: [], found: said('viena', slip) })[0]).toBe('Teach me the Vienna Gambit');
});

test('Enter takes what was found, and asks the coach only what is a question or found nowhere', () => {
  const best = (typed: string) => {
    const found = find(typed, known);
    return found[bestOf(typed, found)]!.title;
  };
  expect(best('puz')).toBe('Puzzles');
  expect(best('zzz')).toBe('Ask the coach about it');
  expect(best('is the vienna gambit good?')).toBe('Ask the coach: is the vienna gambit good?');
});

test('who says what they want gets that first, and nothing else of the opening', () => {
  expect(titles('teach me the vienna', { found: viennas })[0]).toBe('Teach me the Vienna Gambit');
  expect(titles('play the vienna against stockfish', { found: viennas })).toEqual(['Play the Vienna Gambit against Stockfish', 'The Vienna Gambit', 'Ask the coach: play the vienna against stockfish']);
});

test('a question goes to the coach first, and so does what is found nowhere', () => {
  expect(titles('why is my king not safe?')[0]).toBe('Ask the coach: why is my king not safe?');
  expect(titles('zzz')).toEqual(['Ask the coach about it']);
});

test('what somebody means by a few words', () => {
  expect(meaningOf(' Teach me  the Alien Gambit')).toEqual({ verb: 'teach', about: 'Alien Gambit' });
  expect(meaningOf('play the vienna against Stockfish')).toEqual({ verb: 'play', about: 'vienna' });
  expect(meaningOf('player')).toEqual({ verb: null, about: 'player' });
  expect(openingName('Italian Game')).toEqual({ short: 'Italian Game', family: null });
  expect(openingName('Giuoco Piano Game: ...5.d3 h6')).toEqual({ short: 'Giuoco Piano Game', family: null });
  expect(openingName('Ruy Lopez: Exchange Variation...5.d4 exd4')).toEqual({ short: 'Exchange Variation', family: 'Ruy Lopez' });
});

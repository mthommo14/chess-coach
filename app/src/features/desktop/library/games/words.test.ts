import type { GameSummary } from '@/api/types';
import { setTimeZone } from '@/lib/time';

import { START_FEN } from '../../store/model';
import { dayWord, endedOf, endWords, jobWords, rowOf, sectionsOf, timeLeft, turnWords } from './words';

const game = (changes: Partial<GameSummary> = {}) =>
  ({ id: '1', outcome: 'lost', opponent: 'example_friend', opening: 'Sicilian Defense: Najdorf Variation', verdict: null, ended_at: '2026-12-22T02:53:47Z', ...changes }) as GameSummary;

describe('under the board', () => {
  test('stands how the game went and the move it turned on, with the numbers of the verdict', () => {
    expect(turnWords('Slipped away over several moves. The turn came when you played 18...Re8: your win chance went from 50% to 21%.')).toBe(
      'Slipped away over several moves. You played 18...Re8, and your win chance went from 50% to 21%.',
    );
    expect(turnWords("Won after a real fight. The turn came when White played 21.Qxd5+: White's win chance went from 57% to 13%.")).toBe("Won after a real fight. White played 21.Qxd5+, and White's win chance went from 57% to 13%.");
    expect(turnWords('In trouble from the opening.')).toBe('In trouble from the opening.');
    expect(turnWords(null)).toBe('I have not looked at it yet. This is how it ended.');
  });

  test('stands how it ended, for the player', () => {
    const said = (outcome: 'won' | 'lost' | 'drew', how: string | null) => endWords(game({ outcome, how, players: null, color: 'white' }));
    expect([said('won', 'checkmated'), said('lost', 'resigned'), said('lost', 'timeout'), said('won', 'abandoned'), said('lost', 'abandoned')]).toEqual([
      'You won by checkmate',
      'You lost by resignation',
      'You lost on time',
      'They left the game',
      'You left the game',
    ]);
    expect([said('drew', 'repetition'), said('drew', 'agreed'), said('drew', 'stalemate')]).toEqual(['A draw by repetition', 'A draw by agreement', 'A draw by stalemate']);
    // A pasted game does not always say it.
    expect([said('won', 'lose'), said('drew', null)]).toEqual(['You won', 'A draw']);
  });

  test('stands which side won a game of others', () => {
    const said = (outcome: 'won' | 'lost', color: 'white' | 'black', how = 'checkmated') => endWords(game({ outcome, how, players: 'Morphy against Duke Karl', color }));
    expect([said('won', 'white'), said('lost', 'white'), said('won', 'black', 'timeout'), said('lost', 'black', 'abandoned')]).toEqual(['White won by checkmate', 'Black won by checkmate', 'Black won on time', 'Black left the game']);
  });
});

test('a day is said as short as it can be, with the year when that is another', () => {
  // A Thursday.
  const said = (day: string) => dayWord(`${day}T04:00:00Z`, new Date('2026-12-24T04:00:00Z'));
  expect(['2026-12-24', '2026-12-23', '2026-12-21', '2026-12-20', '2026-01-02', '2025-12-31'].map(said)).toEqual(['Today', 'Yesterday', 'Mon', '20 Dec', '2 Jan', '31 Dec 2025']);
  // In the first days of a year the last ones of the year before are still near.
  expect(['2026-12-31', '2026-12-28', '2026-12-27'].map((day) => dayWord(`${day}T04:00:00Z`, new Date('2027-01-01T04:00:00Z')))).toEqual(['Yesterday', 'Mon', '27 Dec 2026']);
  expect(['1858', '1858-03'].map((at) => dayWord(at, new Date('2027-01-01T04:00:00Z')))).toEqual(['1858', 'Mar 1858']);
});

describe('the sections', () => {
  const ended = (...days: string[]) => days.map((day) => ({ ended_at: `2026-${day}T04:00:00Z` }));
  // A Thursday.
  const NOW = new Date('2026-12-24T04:00:00Z');
  const said = (games: readonly { readonly ended_at: string }[], now = NOW) => sectionsOf(games, now).map(({ title, games: found }) => [title, ...found.map(({ end }) => end)]);

  test('are this week from Monday, last week, and then the months', () => {
    expect(said(ended('12-24', '12-23', '12-22', '12-21', '12-20', '12-14', '12-13', '12-01', '11-30'))).toEqual([
      ['This week', 'Today', 'Yesterday', 'Tue', 'Mon'],
      ['Last week', '20 Dec', '14 Dec'],
      ['Earlier in December', '13 Dec', '1 Dec'],
      ['November', '30 Nov'],
    ]);
  });

  test('call yesterday so in the week before too, and name the year when it is another', () => {
    expect(said([...ended('12-20'), { ended_at: '2025-12-24T04:00:00Z' }], new Date('2026-12-21T04:00:00Z'))).toEqual([
      ['Last week', 'Yesterday'],
      ['December 2025', '24 Dec'],
    ]);
  });

  test('go by the day where the player lives', () => {
    // Nine in the evening in Perth, and already the next day in Auckland.
    const late = [{ ended_at: '2026-12-23T13:00:00Z' }];
    expect(said(late)).toEqual([['This week', 'Yesterday']]);
    setTimeZone('Pacific/Auckland');
    expect(said(late)).toEqual([['This week', 'Today']]);
    setTimeZone('Australia/Perth');
  });

  test('a clock that is behind does not make a game of tomorrow', () => expect(said(ended('12-25'))).toEqual([['This week', 'Today']]));
});

test('a row says who, what was played and how it went', () => {
  expect(rowOf(game({ verdict: 'Slipped away over several moves. The turn came when you played 18...Re8: your win chance went from 50% to 21%.' }))).toEqual({
    title: 'Lost to example_friend',
    detail: 'Sicilian. Slipped away over several moves.',
  });
  expect(rowOf(game({ outcome: 'drew' }))).toEqual({ title: 'Drew with example_friend', detail: 'Sicilian. Not looked at yet' });
  expect(rowOf(game({ opening: null })).detail).toBe('Not looked at yet');
});

describe('work that goes on', () => {
  const at = (seconds: number, done: number) => ({ at: seconds * 1000, done });

  test('says what is done and how far it has got', () => {
    expect(jobWords({ kind: 'refresh', step: 'Analysing your new rapid games', done: 3, total: 12 })).toBe('Analysing your new rapid games, 3 of 12');
    expect(jobWords({ kind: 'refresh', step: null, done: 0, total: 0 })).toBe('Looking for new games');
    expect(jobWords({ kind: 'game', step: 'Stockfish is looking at the moves', done: 34, total: 80 })).toBe('Stockfish is looking at the moves, 34 of 80');
    // Its last steps count something else.
    expect(jobWords({ kind: 'game', step: 'Checking new puzzles from your games', done: 1, total: 4 })).toBe('Checking new puzzles from your games, 1 of 4');
    expect(jobWords({ kind: 'game', step: null, done: 0, total: 0 })).toBe('Waiting for Stockfish');
  });

  test('promises no time before this computer has shown how fast it is', () => {
    expect(timeLeft(at(0, 0), at(300, 1), 12)).toBeNull();
    expect(timeLeft(at(0, 0), at(10, 5), 12)).toBeNull();
    expect(timeLeft(at(0, 0), at(300, 12), 12)).toBeNull();
  });

  test('and then goes by what was done since somebody watched', () => {
    expect(timeLeft(at(0, 4), at(120, 6), 12)).toBe('about 6 minutes left');
    expect(timeLeft(at(0, 0), at(60, 2), 3)).toBe('less than a minute left');
    expect(timeLeft(at(0, 0), at(600, 2), 30)).toBe('about 2 hours left');
  });
});

test('a game of two others, or of two at one board, ended for White or Black and never for you', () => {
  const said = (how: string, outcome: 'won' | 'lost' | 'drew', color: 'white' | 'black') => endedOf({ how, outcome, color, players: 'White against Black', verdict: null, start_fen: START_FEN }, 41);
  // The server tells it from one side: whoever has that side "lost" when the other one won.
  expect(said('resigned', 'lost', 'white')).toBe('White resigned after move 21.');
  expect(said('resigned', 'lost', 'black')).toBe('Black resigned after move 21.');
  expect(said('resigned', 'won', 'white')).toBe('Black resigned after move 21.');
  expect(said('timeout', 'won', 'black')).toBe('White ran out of time on move 21.');
  expect(said('abandoned', 'lost', 'black')).toBe('Black left the game after move 21.');
  expect(said('agreed', 'drew', 'white')).toBe('They agreed a draw after move 21.');
});

test('how a game ended is said when neither the board nor the verdict says it', () => {
  const said = (how: string, outcome: 'won' | 'lost' | 'drew', plies: number, verdict: string | null = null, start = START_FEN) => endedOf({ how, outcome, verdict, start_fen: start, players: null, color: 'white' }, plies);
  // After 121 plies it is Black's move 61, and after 62 it is White's move 32.
  expect(said('timeout', 'lost', 121)).toBe('You ran out of time on move 61.');
  expect(said('timeout', 'won', 62)).toBe('They ran out of time on move 32.');
  expect(said('timeout', 'won', 62, 'Won on time without a winning position.')).toBeNull();
  expect(said('resigned', 'won', 41)).toBe('They resigned after move 21.');
  expect(said('agreed', 'drew', 22)).toBe('You agreed a draw after move 11.');
  // A game that began in the middle goes on counting from there, and Black can have the first move.
  const middle = '8/8/4k3/8/8/4K3/4P3/8 b - - 0 40';
  expect(said('resigned', 'won', 1, null, middle)).toBe('They resigned after move 40.');
  expect(said('resigned', 'won', 2, null, middle)).toBe('They resigned after move 41.');
  expect(said('timeout', 'lost', 1, null, middle)).toBe('You ran out of time on move 41.');
  // Checkmate is on the board, and a pasted game does not always say how it was lost.
  for (const how of ['checkmated', 'stalemate', 'lose']) expect(said(how, 'lost', 9)).toBeNull();
});

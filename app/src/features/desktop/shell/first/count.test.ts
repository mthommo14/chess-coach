import shared from '../../../../../../docs/shared.json';
import { COUNTS, countedWords, countNewest, forgetCounted, furtherFor, offersFor, UNCOUNTED, waitWords } from './count';

const game = (time: string, time_class = 'rapid', rules = 'chess') => ({ end_time: Date.parse(time) / 1000, time_class, rules });
const url = (month: string) => `https://api.chess.com/pub/player/example_player/games/${month}`;
const times = (count: number, month: string, kind = 'rapid') => Array.from({ length: count }, (_, index) => game(`${month.replace('/', '-')}-15T10:00:${String(index % 60).padStart(2, '0')}Z`, kind));

/** Chess.com with these months, and what it was asked for, in order. */
function site(months: Readonly<Record<string, readonly unknown[]>>) {
  const asked: string[] = [];
  const answer = async (address: string) => {
    asked.push(address.split('/games/')[1]!);
    const body = address.endsWith('/archives') ? { archives: Object.keys(months).map(url) } : { games: months[address.slice(-7)] };
    return { ok: true, json: async () => body };
  };
  return { asked, answer };
}
const { signal } = new AbortController();
beforeEach(forgetCounted);

test('the server takes the numbers that are offered', () => {
  expect(COUNTS).toEqual(shared.game_counts);
});

test('the games of the kind they play most are counted, the newest first, until there are enough', async () => {
  const { asked, answer } = site({
    '2024/01': times(30, '2024/01'),
    '2024/03': times(70, '2024/03'),
    // After a long break.
    '2026/11': [...times(40, '2026/11', 'blitz'), game('2026-11-20T10:00:00Z', 'rapid', 'chess960')],
    '2026/12': times(50, '2026/12'),
  });
  expect(await countNewest('Example_Player', 100, signal, answer)).toEqual({ kind: 'rapid', games: 100, more: true });
  expect(asked).toEqual(['archives', '2026/12', '2026/11', '2024/03']);
});

test('with fewer than that all of them are counted', async () => {
  const { answer } = site({ '2025/01': times(5, '2025/01'), '2026/12': [...times(7, '2026/12'), ...times(3, '2026/12', 'bullet')] });
  expect(await countNewest('example_player', 100, signal, answer)).toEqual({ kind: 'rapid', games: 12, more: false });
});

test('of two kinds that are played as much the slower counts, and a variant is no game to look at', async () => {
  const { answer } = site({ '2026/12': [...times(3, '2026/12', 'bullet'), ...times(3, '2026/12', 'blitz')] });
  expect(await countNewest('example_player', 100, signal, answer)).toMatchObject({ kind: 'blitz', games: 3 });
  forgetCounted();
  const variants = site({ '2026/12': [game('2026-12-01T10:00:00Z', 'rapid', 'chess960')] });
  expect(await countNewest('example_player', 100, signal, variants.answer)).toEqual({ kind: null, games: 0, more: false });
});

test('a month that was read is not asked for again', async () => {
  const { asked, answer } = site({ '2026/12': times(3, '2026/12') });
  await countNewest('example_player', 100, signal, answer);
  await countNewest('example_player', 100, signal, answer);
  expect(asked).toEqual(['archives', '2026/12']);
});

test('nobody waits for years to be counted', async () => {
  const all = Array.from({ length: 40 }, (_, index) => `${2023 + Math.floor(index / 12)}/${String((index % 12) + 1).padStart(2, '0')}`);
  const { asked, answer } = site(Object.fromEntries(all.map((month) => [month, times(1, month)])));
  expect(await countNewest('example_player', 100, signal, answer)).toEqual({ kind: 'rapid', games: 24, more: true });
  expect(asked).toHaveLength(25);
});

test('it fails when Chess.com does not answer', async () => {
  await expect(countNewest('example_player', 100, signal, async () => ({ ok: false, json: async () => ({}) }))).rejects.toThrow();
});

test('how long it takes is rough', () => {
  expect([1, 7, 12, 20, 40, 60, 100, 300].map(waitWords)).toEqual(['a few minutes', 'a few minutes', 'about 10 minutes', 'about 15 minutes', 'about 25 minutes', 'about 40 minutes', 'about an hour', 'about 3 hours']);
});

describe('in words', () => {
  const rapid = (games: number, more = false) => countedWords({ kind: 'rapid', games, more }, 20);

  it('says what counts, and how many there are where those are fewer', () => {
    expect(rapid(100, true)).toBe('Your newest rapid games count, because you play those the most.');
    expect(rapid(20)).toBe('Your newest rapid games count, because you play those the most.');
    expect(rapid(12)).toBe('There are only 12 rapid games there. I look at all of them.');
    expect(rapid(1)).toBe('There is only 1 rapid game there. I look at it.');
    expect(rapid(12, true)).toBe('You play rapid games the most. I have counted 12 and look further back for the others.');
  });

  it('says so when there are none', () => {
    expect(countedWords({ kind: null, games: 0, more: false }, 20)).toBe('There are no games there that I can look at yet. I bring them in as you play.');
    expect(countedWords({ kind: null, games: 0, more: true }, 20)).toBe(UNCOUNTED);
  });
});

describe('what is offered', () => {
  it('takes no longer than the games that there are', () => {
    expect(offersFor(30)).toEqual([{ count: 20, looks: 20, all: false }, { count: 40, looks: 30, all: true }, { count: 100, looks: 30, all: true }]);
  });

  const player = { games_asked: 20, analysed_of_kind: 20, games_of_kind: 60, since: '2026-09-27' };
  const counts = (now: object) => furtherFor({ ...player, ...now }).map(({ count, looks }) => [count, looks]);

  it('later is only more than they have, and takes as long as what is missing', () => {
    expect(counts({})).toEqual([[40, 20], [100, 80]]);
    expect(counts({ analysed_of_kind: 45 })).toEqual([[100, 55]]);
    expect(counts({ games_asked: 100, analysed_of_kind: 100 })).toEqual([]);
    // Who was never asked has the newest 40.
    expect(counts({ games_asked: null, analysed_of_kind: 40 })).toEqual([[100, 60]]);
    expect(counts({ games_asked: null, analysed_of_kind: 12 })).toEqual([[100, 88]]);
  });

  it('later is nothing where all of them are here and were looked at', () => {
    expect(counts({ since: '2007-01-01', games_of_kind: 20 })).toEqual([]);
    expect(counts({ since: '2007-01-01', games_of_kind: 30 })).toEqual([[40, 10]]);
    expect(counts({ since: '2007-01-01', games_of_kind: 60 })).toEqual([[40, 20], [100, 40]]);
  });
});

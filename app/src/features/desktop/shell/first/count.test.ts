import { countedWords, countSince, forgetCounted } from './count';

const ZONE = 'Australia/Perth';
const game = (time: string, time_class = 'rapid', rules = 'chess') => ({ end_time: Date.parse(time) / 1000, time_class, rules });
const url = (month: string) => `https://api.chess.com/pub/player/example_player/games/${month}`;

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

test('games are counted from midnight on where the player is, whichever month they are filed under', async () => {
  const { asked, answer } = site({
    '2026/08': [game('2026-08-20T10:00:00Z')],
    // Midnight in Perth on the first of October is still September in UTC, and at Chess.com.
    '2026/09': [game('2026-09-30T15:59:00Z'), game('2026-09-30T16:01:00Z')],
    '2026/10': [game('2026-10-02T10:00:00Z', 'blitz'), game('2026-10-03T10:00:00Z', 'rapid', 'chess960')],
    '2026/12': [game('2026-12-01T10:00:00Z')],
  });
  expect(await countSince('Example_Player', '2026-10-01', signal, ZONE, answer)).toEqual({ total: 3, most: { kind: 'rapid', games: 2 }, more: false });
  // One after the other, the newest first, and nothing older than it takes.
  expect(asked).toEqual(['archives', '2026/12', '2026/10', '2026/09']);
});

test('a month that was read is not asked for again', async () => {
  const { asked, answer } = site({ '2026/11': [], '2026/12': [game('2026-12-01T10:00:00Z')] });
  await countSince('example_player', '2026-12-10', signal, ZONE, answer);
  await countSince('example_player', '2026-11-20', signal, ZONE, answer);
  expect(asked).toEqual(['archives', '2026/12', '2026/11']);
});

test('nobody waits for years to be counted', async () => {
  const all = Array.from({ length: 40 }, (_, index) => `${2023 + Math.floor(index / 12)}/${String((index % 12) + 1).padStart(2, '0')}`);
  const { asked, answer } = site(Object.fromEntries(all.map((month) => [month, [game(`${month.replace('/', '-')}-15T10:00:00Z`)]])));
  expect(await countSince('example_player', '2020-01-01', signal, ZONE, answer)).toMatchObject({ total: 24, more: true });
  expect(asked).toHaveLength(25);
});

test('it fails when Chess.com does not answer', async () => {
  await expect(countSince('example_player', '2026-10-01', signal, ZONE, async () => ({ ok: false, json: async () => ({}) }))).rejects.toThrow();
});

describe('in words', () => {
  const rapid = (total: number, games = total, more = false) => countedWords({ total, most: games ? { kind: 'rapid', games } : null, more }, '1 October');

  it('says how many there are and what is looked at first', () => {
    expect(rapid(214, 180)).toBe('214 games since 1 October. The newest 40 rapid games are looked at first.');
    expect(rapid(30, 25)).toBe('30 games since 1 October. The 25 rapid games are looked at first.');
    expect(rapid(6)).toBe('6 games since 1 October. I look at all of them.');
    expect(rapid(1)).toBe('1 game since 1 October. I look at it.');
    expect(rapid(1800, 900, true)).toBe('More than 1,800 games since 1 October. The newest 40 rapid games are looked at first.');
  });

  it('says so when there are none, and when there are more than are brought in', () => {
    expect(rapid(0)).toBe('There are no games since 1 October. Choose an earlier day, or I bring them in as you play.');
    expect(rapid(6100)).toBe('There are more than 5,000 games since 1 October, and I bring in the newest 5,000. The newest 40 rapid games are looked at first.');
  });
});

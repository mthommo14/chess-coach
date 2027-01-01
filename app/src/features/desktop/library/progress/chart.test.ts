import { averageOf, gameAfter, levelsOf, nearest, resultWords, spotsOf, ticksOf, underOf } from './chart';

const at = (accuracy: number) => ({ accuracy });
const day = (ended_at: string) => ({ ended_at });

describe('how high it is', () => {
  test('it goes from 100 down to the ten under the worst game', () => {
    expect(levelsOf([at(91), at(73.5)]).map(({ value, top }) => [value, Math.round(top)])).toEqual([[100, 0], [90, 33], [80, 67], [70, 100]]);
  });

  test('good games do not make a small difference look large', () => {
    expect(levelsOf([at(97), at(99)]).map(({ value }) => value)).toEqual([100, 90, 80]);
  });

  test('a very bad one makes the steps longer, and is still in the picture', () => {
    const games = [at(88), at(31)];
    const levels = levelsOf(games);
    expect(levels.map(({ value }) => value)).toEqual([100, 80, 60, 40, 20]);
    expect(Math.max(...spotsOf(games, levels).map(({ top }) => top))).toBeLessThan(100);
    expect(underOf(games)).toBeNull();
  });

  const many = (...worst: readonly number[]) => [...Array.from({ length: 40 }, (_, index) => at(60 + (index % 30))), ...worst.map(at)];
  const values = (games: ReturnType<typeof many>) => levelsOf(games).map(({ value }) => value);

  test('games in the forties are in it like all others', () => {
    expect(values(many(47, 44, 41))).toEqual([100, 80, 60, 40]);
    expect(underOf(many(47, 44, 41))).toBeNull();
  });

  test('one game that went very badly leaves the others their room, and stands at the edge', () => {
    for (const worst of [38, 31, 4]) {
      const games = many(worst);
      expect(values(games)).toEqual([100, 80, 60, 40]);
      expect(spotsOf(games, levelsOf(games)).at(-1)!.top).toBe(100);
      expect(underOf(games)).toBe(40);
    }
  });

  test('for a player who often has such games it goes down to them', () => {
    expect(values(many(38, 36, 35, 33, 31))).toEqual([100, 80, 60, 40, 20]);
    expect(values(many(12, 9, 8, 6, 4))).toEqual([100, 80, 60, 40, 20, 0]);
    expect(underOf(many(38, 36, 35, 33, 31))).toBeNull();
  });

  test('it is one game in twenty, and not two of the first forty', () => {
    const some = (count: number, ...worst: readonly number[]) => [...Array.from({ length: count - worst.length }, (_, index) => at(60 + (index % 30))), ...worst.map(at)];
    expect(values(some(39, 33, 12))).toEqual([100, 80, 60, 40, 20]);
    expect(values(some(40, 33, 12))).toEqual([100, 80, 60, 40]);
  });

  test('of a handful no game is left out', () => {
    expect(values([at(80), at(70), at(75), at(12)])).toEqual([100, 80, 60, 40, 20, 0]);
    expect(values([at(80), at(70), at(75), at(66), at(12)])).toEqual([100, 80, 60, 40]);
  });
});

test('games stand one after another, a better one higher', () => {
  const games = [at(90), at(80)];
  expect(spotsOf(games, levelsOf(games))).toEqual([{ left: 25, top: 50 }, { left: 75, top: 100 }]);
});

describe('the average', () => {
  const games = [at(80), at(90), at(100), at(90)];
  const levels = levelsOf(games);

  test('begins where there are enough games, and stands under the last of them', () => {
    const average = averageOf(games, 3, levels);
    expect(average.map(({ value }) => Math.round(value))).toEqual([90, 93]);
    expect(average.map(({ left }) => left)).toEqual([62.5, 87.5]);
    expect(averageOf(games.slice(0, 2), 3, levels)).toEqual([]);
  });

  test('has a range as wide as the server says of twenty, and none when all are the same', () => {
    const twenty = Array.from({ length: 20 }, (_, index) => at(index % 2 === 0 ? 80 : 90));
    const [one] = averageOf(twenty, 20, levelsOf(twenty));
    // Half the range is 2.4 points, and the picture is 20 high.
    expect(one!.under - one!.over).toBeCloseTo(((2 * 2.4) / 20) * 100, 0);
    const [same] = averageOf(Array.from({ length: 20 }, () => at(85)), 20, levels);
    expect(same!.under).toBe(same!.over);
  });
});

describe('the days under it', () => {
  test('a few days, as far apart as their words need', () => {
    const games = ['2026-12-01T04:00:00Z', '2026-12-01T05:00:00Z', '2026-12-08T04:00:00Z', '2026-12-20T04:00:00Z'].map(day);
    expect(ticksOf(games).map(({ label }) => label)).toEqual(['1 Dec', '8 Dec', '20 Dec']);
  });

  test('of a long time the months, with the year when there are two', () => {
    const months = (from: number, to: number, year: number) => Array.from({ length: to - from + 1 }, (_, index) => day(`${year}-${String(from + index).padStart(2, '0')}-10T04:00:00Z`));
    expect(ticksOf(months(6, 11, 2026)).map(({ label }) => label)).toEqual(['Jul', 'Sep', 'Nov']);
    expect(ticksOf([...months(9, 12, 2025), ...months(1, 3, 2026)])[0]!.label).toBe('Oct 2025');
  });

  test('stand clear of each other on the narrowest phone', () => {
    // The picture is 226 pixels wide there. The widest words take 46 of them ("25 May") and 64 ("May 2026"), and 6 stay free.
    const gaps = (ticks: ReturnType<typeof ticksOf>) => ticks.slice(1).map(({ left }, index) => ((left - ticks[index]!.left) / 100) * 226);
    const every = (days: number, count: number) => Array.from({ length: count }, (_, index) => day(new Date(Date.UTC(2025, 9, 1, 4) + index * days * 86_400_000).toISOString()));
    const least = (days: number) => Math.min(...Array.from({ length: 61 }, (_, index) => gaps(ticksOf(every(days, 20 + index)))).flat());
    expect(least(1)).toBeGreaterThanOrEqual(46 + 6);
    expect(least(7)).toBeGreaterThanOrEqual(64 + 6);
  });

  test('one game has one day, and none has none', () => {
    expect(ticksOf([day('2026-12-01T04:00:00Z')])).toEqual([{ left: 50, label: '1 Dec' }]);
    expect(ticksOf([])).toEqual([]);
  });
});

test('the nearest game is the one that is meant, and across counts for more', () => {
  const spots = [{ left: 10, top: 90 }, { left: 20, top: 10 }];
  expect(nearest(spots, 12, 40, 400, 200)).toBe(0);
  expect(nearest(spots, 18, 40, 400, 200)).toBe(1);
  expect(nearest([spots[0]!], 99, 0, 400, 200)).toBe(0);
});

test('the keys go from game to game and stop at the ends', () => {
  expect(['ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End'].map((key) => gameAfter(key, 5, 12))).toEqual([4, 6, 11, 0, 0, 11]);
  expect(gameAfter('ArrowLeft', 0, 12)).toBe(0);
  expect(gameAfter('a', 5, 12)).toBeNull();
});

test('a game is named by how it went and its day', () => {
  const now = new Date('2026-12-24T04:00:00Z');
  expect(resultWords({ outcome: 'lost', ended_at: '2026-12-22T04:00:00Z' }, now)).toBe('Lost, 22 December');
  expect(resultWords({ outcome: 'drew', ended_at: '2026-12-24T01:00:00Z' }, now)).toBe('Drawn, today');
});

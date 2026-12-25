import { EVERY, type Asked } from '../../games';
import { countWords, filterWords, rowAfter, rowsInSight, scrolledTo, sortedBy, whichOthers } from './table';

describe('the rows that are drawn', () => {
  test('are those in sight with a few around them, however many there are', () => {
    expect(rowsInSight(0, 700, 52, 3665)).toEqual({ from: 0, to: 24 });
    const middle = rowsInSight(52 * 2000, 700, 52, 3665);
    expect(middle).toEqual({ from: 1992, to: 2024 });
  });

  test('always hold the whole window, wherever it stands', () => {
    for (let top = 0; top < 52 * 400; top += 37) {
      const { from, to } = rowsInSight(top, 700, 52, 400);
      expect(from * 52).toBeLessThanOrEqual(top);
      expect(to * 52).toBeGreaterThanOrEqual(Math.min(400 * 52, top + 700));
    }
  });

  test('are none too many of a short list, and none of an empty one', () => {
    expect(rowsInSight(0, 700, 52, 1)).toEqual({ from: 0, to: 1 });
    expect(rowsInSight(0, 700, 52, 0)).toEqual({ from: 0, to: 0 });
    // The head of the page is still in sight, and after a filter the window can be far under a short list.
    expect(rowsInSight(-900, 700, 52, 30)).toEqual({ from: 0, to: 8 });
    expect(rowsInSight(9000, 700, 52, 3)).toEqual({ from: 3, to: 3 });
  });
});

describe('the keys', () => {
  test('go along the rows and stop at both ends', () => {
    const to = (key: string, from: number) => rowAfter(key, from, 100, 12);
    expect([to('ArrowDown', 0), to('ArrowUp', 0), to('ArrowDown', 99), to('PageDown', 5), to('PageUp', 5), to('Home', 40), to('End', 40)]).toEqual([1, 0, 99, 17, 0, 0, 99]);
    expect(to('ArrowLeft', 5)).toBeNull();
    expect(to('a', 5)).toBeNull();
  });

  test('scroll no further than the row needs, and not at all when it is in sight', () => {
    const row = (index: number) => ({ top: 100 + index * 52, height: 52 });
    expect(scrolledTo(row(3), 0, 700, 90, 20)).toBe(0);
    expect(scrolledTo(row(12), 0, 700, 90, 20)).toBe(100 + 13 * 52 + 20 - 700);
    // Going up, the heads of the table lie over the top of it.
    expect(scrolledTo(row(3), 400, 700, 90, 20)).toBe(100 + 3 * 52 - 90);
    expect(scrolledTo(row(0), 400, 700, 200, 20)).toBe(0);
  });
});

test('a head sorts by its column, names from A and numbers from the best, and pressed again the other way', () => {
  const way = ({ sort, rising }: Asked) => [sort, rising];
  const byName = sortedBy(EVERY, 'opponent');
  expect(way(byName)).toEqual(['opponent', true]);
  expect(way(sortedBy(byName, 'opponent'))).toEqual(['opponent', false]);
  expect(way(sortedBy(byName, 'accuracy'))).toEqual(['accuracy', false]);
  expect(way(sortedBy(EVERY, 'played'))).toEqual(['played', true]);
  expect(sortedBy({ ...EVERY, outcome: 'won', words: 'pirc' }, 'opening')).toMatchObject({ outcome: 'won', words: 'pirc' });
});

test('the filter says what it is set to', () => {
  expect(filterWords(EVERY)).toBe('Every speed');
  expect(filterWords({ kind: 'blitz', seen: false })).toBe('Blitz');
  expect(filterWords({ kind: 'all', seen: true })).toBe('Looked at');
  expect(filterWords({ kind: 'rapid', seen: true })).toBe('Rapid, looked at');
  expect(filterWords({ kind: 'others', seen: false })).toBe('Stockfish and others');
});

describe('the sentence over the table', () => {
  const said = (set: Partial<Asked>, total: number, seen: number | null = 45) => countWords({ ...EVERY, ...set }, total, seen, 'either');

  test('says how many there are, and how many were looked at', () => {
    expect(said({}, 3665)).toBe('3,665 games, and I have looked at 45 of them.');
    expect(said({ sort: 'opponent', rising: true }, 3665)).toBe('3,665 games, and I have looked at 45 of them.');
    expect(said({}, 45)).toBe('45 games, and I have looked at all of them.');
    expect(said({}, 12, 0)).toBe('12 games, and I have not looked at any of them yet.');
    expect(said({}, 1, 0)).toBe('One game, and I have not looked at it yet.');
    expect(said({}, 1, 1)).toBe('One game, and I have looked at it.');
    expect(said({}, 12, null)).toBe('12 games.');
    // Somebody who has only games of others can ask for their own.
    expect(said({}, 0, 0)).toBe('No games of your own yet.');
  });

  test('says which of them, when it is not all', () => {
    expect(said({ outcome: 'won' }, 1745)).toBe('1,745 games you won.');
    expect(said({ outcome: 'lost', kind: 'blitz' }, 1)).toBe('1 blitz game you lost.');
    expect(said({ outcome: 'drew', seen: true }, 3)).toBe('3 games that you drew and that I have looked at.');
    expect(said({ seen: true }, 45)).toBe('45 games that I have looked at.');
    expect(said({ kind: 'daily' }, 0)).toBe('No daily games.');
    expect(said({ outcome: 'drew' }, 0)).toBe('No games that you drew.');
  });

  describe('of those that count for nothing', () => {
    const stockfish = { opponent: 'Stockfish, step 1', players: null };
    const morphy = { opponent: '', players: 'Morphy against Duke Karl' };
    const others = (games: Parameters<typeof whichOthers>[0], total = games.length, set: Partial<Asked> = {}) => countWords({ ...EVERY, kind: 'others', ...set }, total, null, whichOthers(games, total));

    test('does not call a game the player had against Stockfish one of others', () => {
      expect(others([stockfish])).toBe('1 game against Stockfish.');
      expect(others([morphy, morphy])).toBe('2 games of others.');
      expect(others([stockfish, morphy])).toBe('2 games against Stockfish and of others.');
      expect(others([stockfish], 1, { outcome: 'won' })).toBe('1 game you won against Stockfish.');
      expect(others([])).toBe('No games against Stockfish or of others.');
    });

    test('does not say what those are that were not read', () => {
      expect(others([stockfish], 80)).toBe('80 games against Stockfish or of others.');
      expect(others([stockfish, morphy], 80)).toBe('80 games against Stockfish and of others.');
      expect(others([stockfish], 80, { outcome: 'won' })).toBe('80 games against Stockfish or of others that our side won.');
    });

    test('never tells the player that they won, lost or drew a game of others', () => {
      expect(others([morphy], 1, { outcome: 'won' })).toBe('1 game of others that our side won.');
      expect(others([stockfish, morphy], 2, { outcome: 'lost' })).toBe('2 games against Stockfish and of others that our side lost.');
      expect(others([morphy], 1, { outcome: 'drew' })).toBe('1 game of others that ended in a draw.');
      const sets = [{}, { seen: true }, { words: 'morphy' }, { seen: true, words: 'morphy' }];
      for (const outcome of ['won', 'lost', 'drew'] as const) {
        for (const games of [[], [morphy], [morphy, stockfish]]) {
          for (const set of sets) expect(others(games, games.length, { ...set, outcome })).not.toMatch(/\byou\b/i);
        }
      }
    });

    test('says all that they are narrowed to', () => {
      expect(others([morphy], 1, { outcome: 'won', seen: true })).toBe('1 game of others that our side won and that I have looked at.');
      expect(others([morphy], 1, { outcome: 'won', words: 'morphy' })).toBe('1 game of others that our side won, with “morphy”.');
      expect(others([], 0, { outcome: 'lost' })).toBe('No games against Stockfish or of others that our side lost.');
      expect(others([], 0, { outcome: 'won', words: 'zzz' })).toBe('No game against Stockfish or of others that our side won fits “zzz”.');
      expect(others([stockfish], 1, { outcome: 'won', seen: true })).toBe('1 game you won against Stockfish and that I have looked at.');
      expect(others([morphy], 1, { seen: true })).toBe('1 game of others that I have looked at.');
    });
  });

  test('says what was looked for', () => {
    expect(said({ words: 'sici' }, 412)).toBe('412 games, with “sici”.');
    expect(said({ words: 'sici', outcome: 'won' }, 200)).toBe('200 games you won, with “sici”.');
    expect(said({ words: 'zzz' }, 0)).toBe('No game fits “zzz”.');
    // What else is set can be why.
    expect(said({ words: 'zzz', outcome: 'lost', kind: 'rapid' }, 0)).toBe('No rapid game you lost fits “zzz”.');
  });
});

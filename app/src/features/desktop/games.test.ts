import { api } from '@/api/client';
import type { GameSummary } from '@/api/types';

import { joined, listKey, moreGames, type GameList } from './games';
import { peek, provide } from './resource';

jest.mock('@/api/client', () => ({ ...jest.requireActual('@/api/client'), api: { games: jest.fn() } }));
const games = api.games as jest.Mock;

const page = (from: number, count: number, total = 120): GameList => ({ games: Array.from({ length: count }, (_, index) => ({ id: String(from + index) }) as GameSummary), total });

test('a game that comes twice, because a new one moved the others along, is in the list once', () => {
  const list = joined([page(0, 50), page(49, 50, 121)]);
  expect(list.games.map(({ id }) => id)).toEqual(Array.from({ length: 99 }, (_, index) => String(index)));
  expect(list.total).toBe(121);
});

test('more of a list are the ones after those that are here, with the same words and kind', async () => {
  const asked = { filter: 'lost', words: 'alex' } as const;
  provide(listKey(asked), page(0, 50));
  games.mockResolvedValue(page(50, 50));
  await moreGames(asked);
  expect(games).toHaveBeenLastCalledWith({ limit: 50, offset: 50, speed: 'all', outcome: 'lost', q: 'alex' });
  games.mockResolvedValue(page(100, 20));
  await moreGames(asked);
  expect(games).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 100 }));
  expect(peek<GameList>(listKey(asked))!.games).toHaveLength(120);
});

test('the games of others are asked for by themselves', async () => {
  const asked = { filter: 'others', words: '' } as const;
  provide(listKey(asked), page(0, 50));
  games.mockResolvedValue(page(50, 1));
  await moreGames(asked);
  expect(games).toHaveBeenLastCalledWith({ limit: 50, offset: 50, speed: 'all', yours: false });
});

test('a speed is asked for as one, and not as a result', async () => {
  const asked = { filter: 'blitz', words: '' } as const;
  provide(listKey(asked), page(0, 50));
  games.mockResolvedValue(page(50, 1));
  await moreGames(asked);
  expect(games).toHaveBeenLastCalledWith({ limit: 50, offset: 50, speed: 'blitz' });
});

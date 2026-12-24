// The list of games, shared by the parts that read it, and the look for new ones.
import { api } from '@/api/client';
import type { GameOutcome, GamesPage, GameSummary, TimeClass } from '@/api/types';

import { startJob } from './jobs';
import { peek, prefetch, provide, useResource } from './resource';
import type { LibraryView } from './store/model';

const PAGE = 25;
/** Every game of the player's, those that ended one way, those of one speed, or the ones they kept that others played. */
export type Filter = 'all' | GameOutcome | TimeClass | 'others';

const OUTCOMES: readonly Filter[] = ['won', 'lost', 'drew'];
const isOutcome = (filter: Filter): filter is GameOutcome => OUTCOMES.includes(filter);

/** What the list is narrowed to: a kind of game, and words to find an opponent or an opening by. */
export interface Asked {
  readonly filter: Filter;
  readonly words: string;
}

const ask = ({ filter, words }: Asked, limit: number, offset: number) =>
  api.games({
    limit,
    offset,
    speed: filter === 'all' || filter === 'others' || isOutcome(filter) ? 'all' : filter,
    ...(filter === 'others' ? { yours: false } : {}),
    ...(isOutcome(filter) ? { outcome: filter } : {}),
    ...(words ? { q: words } : {}),
  });

const EVERY: Asked = { filter: 'all', words: '' };

const readFirst = () => ask(EVERY, PAGE, 0);
/** The newest games of every speed. */
export const useGames = () => useResource<GamesPage>('games:first', readFirst);

/** The newest game of others that was kept, for a page that has none of the player's own to show. */
export const useOthers = (wanted: boolean) => useResource<GamesPage>(wanted ? 'games:others' : null, () => ask({ filter: 'others', words: '' }, 1, 0));

const readNewest = () => api.games({ limit: 100 });
/** The newest rapid games, as many as the server gives at once: enough to see how far back the analysis has got. */
export const useNewestGames = () => useResource<GamesPage>('games:newest', readNewest);

// ---------- a list that grows ----------

const AT_ONCE = 50;

export interface GameList {
  readonly games: readonly GameSummary[];
  readonly total: number;
}

/** How many pages of each list are on show, so that all of them are asked for again when something changed. */
const shown = new Map<string, number>();

export const listKey = ({ filter, words }: Asked) => `games:list:${filter}:${words}`;

/** Pages after one another. A game that ended in the meantime moves the others along, so one can come twice. */
export function joined(pages: readonly GameList[]): GameList {
  const games = new Map(pages.flatMap((page) => page.games).map((game) => [game.id, game]));
  return { games: [...games.values()], total: pages.at(-1)!.total };
}

/** The games that fit, the newest first, as far as they were asked for. */
export function useGameList(asked: Asked) {
  const key = listKey(asked);
  return useResource<GameList>(key, () => readList(asked));
}

const readList = async (asked: Asked): Promise<GameList> =>
  joined(await Promise.all(Array.from({ length: shown.get(listKey(asked)) ?? 1 }, (_, page) => ask(asked, AT_ONCE, page * AT_ONCE))));

/** Reads the lists that a page of the library opens with, before it does. */
export function aheadOfGames(view: LibraryView) {
  if (view === 'games' || view === 'puzzles') prefetch('games:first', readFirst);
  if (view === 'games') prefetch(listKey(EVERY), () => readList(EVERY));
  if (view === 'lessons' || view === 'progress') prefetch('games:newest', readNewest);
}

/** The next page, after those that are here. */
export async function moreGames(asked: Asked): Promise<void> {
  const key = listKey(asked);
  const pages = shown.get(key) ?? 1;
  const next = await ask(asked, AT_ONCE, pages * AT_ONCE);
  const here = peek<GameList>(key);
  if (!here || (shown.get(key) ?? 1) !== pages) return;
  shown.set(key, pages + 1);
  provide(key, joined([here, next]));
}

/** Days of games a look for new ones goes back over. */
const LOOK_DAYS = 7;

/** Fetches the newest games and analyses those of the last `days`. */
export const refreshGames = (days: number = LOOK_DAYS) => startJob({ kind: 'refresh', days });

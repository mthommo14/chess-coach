// The list of games, shared by the screens that read it, and the check for new ones.
import { api } from '@/api/client';
import type { GameOutcome, GamesPage } from '@/api/types';

import { startJob } from './jobs';
import { useResource } from './resource';

export const PAGE = 25;
export type Filter = 'all' | GameOutcome;

export const pageKey = (filter: Filter, page: number) => `games:${filter}:${page}`;

/** One page of games. A null page loads nothing. */
export function useGames(filter: Filter, page: number | null) {
  return useResource<GamesPage>(page === null ? null : pageKey(filter, page), () =>
    api.games({ limit: PAGE, offset: (page ?? 0) * PAGE, ...(filter === 'all' ? {} : { outcome: filter }) }),
  );
}

/** One game with its review. A null id loads nothing. */
export function useGame(id: string | null) {
  return useResource(id === null ? null : `game:${id}`, () => api.game(id!));
}

/** The newest games in one page, enough to see how far back the analysis has got. */
export function useNewestGames() {
  return useResource<GamesPage>('games:newest', () => api.games({ limit: 100 }));
}

let lastDays = 7;

/** Fetches the newest games and analyses the rapid ones of the last `days`. */
export function refreshGames(days: number) {
  lastDays = days;
  return startJob({ kind: 'refresh', days });
}
export const checkForGames = () => void refreshGames(7);
/** The same check once more, after it failed. */
export const refreshAgain = () => void refreshGames(lastDays);

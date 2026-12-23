// The list of games, shared by the parts that read it, and the check for new ones.
import { api } from '@/api/client';
import type { GameOutcome, GamesPage } from '@/api/types';

import type { IconName } from './Icon';
import { startJob } from './jobs';
import { useResource } from './resource';

/** The mark of each result. */
export const RESULT: Record<GameOutcome, { readonly icon: IconName; readonly tone: 'good' | 'bad' | 'muted' }> = {
  won: { icon: 'circle-check', tone: 'good' },
  lost: { icon: 'circle-x', tone: 'bad' },
  drew: { icon: 'circle-minus', tone: 'muted' },
};

export const PAGE = 25;
export type Filter = 'all' | GameOutcome;

export const pageKey = (filter: Filter, page: number) => `games:${filter}:${page}`;

/** One page of games of every speed. A null page loads nothing. */
export function useGames(filter: Filter, page: number | null) {
  return useResource<GamesPage>(page === null ? null : pageKey(filter, page), () =>
    api.games({ speed: 'all', limit: PAGE, offset: (page ?? 0) * PAGE, ...(filter === 'all' ? {} : { outcome: filter }) }),
  );
}

/** The newest rapid games, as many as the server gives at once: enough to search, and to see how far back the analysis has got. */
export const useNewestGames = () => useResource<GamesPage>('games:newest', () => api.games({ limit: 100 }));

/** Fetches the newest games and analyses the rapid ones of the last `days`. */
export const refreshGames = (days: number) => startJob({ kind: 'refresh', days });

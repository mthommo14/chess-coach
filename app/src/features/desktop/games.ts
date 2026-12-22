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

export const checkForGames = () => void startJob({ kind: 'refresh', days: 7 });

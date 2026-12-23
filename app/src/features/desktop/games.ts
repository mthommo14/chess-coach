// The list of games, shared by the screens that read it, and the check for new ones.
import { api } from '@/api/client';
import type { GameOutcome, GamesPage, GameSpeed } from '@/api/types';

import type { IconName } from './Icon';
import { startJob } from './jobs';
import { useResource } from './resource';

/** The mark of each result. */
export const RESULT: Record<GameOutcome, { readonly icon: IconName; readonly tone: string }> = {
  won: { icon: 'circle-check', tone: 'best' },
  lost: { icon: 'circle-x', tone: 'blunder' },
  drew: { icon: 'circle-minus', tone: '' },
};

export const PAGE = 25;
export type Filter = 'all' | GameOutcome;

export const pageKey = (filter: Filter, page: number, speed: GameSpeed = 'rapid') => `games:${speed}:${filter}:${page}`;

/** One page of games. A null page loads nothing. */
export function useGames(filter: Filter, page: number | null, speed: GameSpeed = 'rapid') {
  return useResource<GamesPage>(page === null ? null : pageKey(filter, page, speed), () =>
    api.games({ speed, limit: PAGE, offset: (page ?? 0) * PAGE, ...(filter === 'all' ? {} : { outcome: filter }) }),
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

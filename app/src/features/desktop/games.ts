// The list of games, shared by the parts that read it, and the look for new ones.
import { api } from '@/api/client';
import type { GameOutcome, GameSort, GamesPage, Job, TimeClass } from '@/api/types';

import { startJob } from './jobs';
import { peek, prefetch, useResource } from './resource';
import type { LibraryView } from './store/model';

/** What the list is narrowed to, and the order it is in. */
export interface Asked {
  readonly outcome: GameOutcome | null;
  /** Every speed, one of them, or the games of others that were kept. */
  readonly kind: 'all' | TimeClass | 'others';
  /** Only those that were looked at. */
  readonly seen: boolean;
  /** To find an opponent or an opening by. */
  readonly words: string;
  readonly sort: GameSort;
  readonly rising: boolean;
}

/** All of them, the newest first. */
export const EVERY: Asked = { outcome: null, kind: 'all', seen: false, words: '', sort: 'played', rising: false };

/** How many are asked for at once. */
export const AT_ONCE = 50;

const ask = ({ outcome, kind, seen, words, sort, rising }: Asked, page: number) =>
  api.games({
    limit: AT_ONCE,
    offset: page * AT_ONCE,
    speed: kind === 'others' ? 'all' : kind,
    ...(kind === 'others' ? { yours: false } : {}),
    ...(outcome ? { outcome } : {}),
    ...(seen ? { analysed: true } : {}),
    ...(sort === EVERY.sort && rising === EVERY.rising ? {} : { sort, rising }),
    ...(words ? { q: words } : {}),
  });

/** The first page of all of them has a name of its own, because it is kept for the next visit. */
export function pageKey(asked: Asked, page: number): string {
  const { outcome, kind, seen, words, sort, rising } = asked;
  const name = [kind, outcome ?? '', seen ? 'seen' : '', sort, rising ? 'up' : '', words].join(':');
  return page === 0 && name === FIRST ? 'games:first' : `games:list:${page}:${name}`;
}
const FIRST = 'all:::played::';

/** Fifty games of a list. A null page asks for nothing. */
export const useGamePage = (asked: Asked, page: number | null) => useResource<GamesPage>(page === null ? null : pageKey(asked, page), () => ask(asked, page!));
export const peekGamePage = (asked: Asked, page: number) => peek<GamesPage>(pageKey(asked, page));

/** The newest games of every speed. */
export const useGames = () => useGamePage(EVERY, 0);

/** Those that count for nothing, the newest first. A page that has none of the player's own begins with them. */
export const NOT_COUNTED: Asked = { ...EVERY, kind: 'others' };

const readNewest = () => api.games({ limit: 100 });
/** The newest rapid games, as many as the server gives at once: enough to see how far back the analysis has got. */
export const useNewestGames = () => useResource<GamesPage>('games:newest', readNewest);

/** Reads the lists that a page of the library opens with, before it does. */
export function aheadOfGames(view: LibraryView) {
  if (view === 'games' || view === 'puzzles') prefetch(pageKey(EVERY, 0), () => ask(EVERY, 0));
  if (view === 'lessons' || view === 'progress') prefetch('games:newest', readNewest);
}

/** Days of games a look for new ones goes back over. */
const LOOK_DAYS = 7;

/** Fetches the newest games and analyses those of the last `days`. */
export const refreshGames = (days: number = LOOK_DAYS) => startJob({ kind: 'refresh', days });

/** The same again after it has failed. Who has only just come here still waits for their first games, and not for those of a week. */
export const lookAgain = ({ kind }: Pick<Job, 'kind'>) => (kind === 'first' ? startJob({ kind }) : refreshGames());

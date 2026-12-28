// How far back to analyse for a pattern to show. Pure.
import type { GameSummary } from '@/api/types';

const DAY_MS = 86_400_000;
/** The furthest a refresh looks back. */
const MAX_DAYS = 365;

export interface More {
  readonly days: number;
  readonly games: number;
}

/**
 * The shortest refresh that brings the analysed games to `needed`, or adds as many again once they are there.
 * `games` are the newest ones, newest first. Null when none of them is left to analyse. On the hosted copy a refresh goes
 * on until `needed` are analysed, and no further.
 */
export function moreToAnalyse(games: readonly Pick<GameSummary, 'ended_at' | 'analysed'>[], analysed: number, needed: number, now: number, hosted: boolean): More | null {
  const missing = Math.max(0, needed - analysed);
  const wanted = missing || (hosted ? 0 : needed);
  const ages = games.filter((game) => !game.analysed).map((game) => (now - Date.parse(game.ended_at)) / DAY_MS);
  const last = ages.filter((age) => age < MAX_DAYS).slice(0, wanted).at(-1);
  if (last === undefined) return null;
  const days = Math.max(1, Math.floor(last) + 1);
  const within = ages.filter((age) => age < days).length;
  return { days, games: hosted ? Math.min(within, missing) : within };
}

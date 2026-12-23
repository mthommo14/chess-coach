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
 * `games` are the newest ones, newest first. Null when none of them is left to analyse.
 */
export function moreToAnalyse(games: readonly Pick<GameSummary, 'ended_at' | 'analysed'>[], analysed: number, needed: number, now: number): More | null {
  const wanted = analysed < needed ? needed - analysed : needed;
  const ages = games.filter((game) => !game.analysed).map((game) => (now - Date.parse(game.ended_at)) / DAY_MS);
  const last = ages.filter((age) => age < MAX_DAYS).slice(0, wanted).at(-1);
  if (last === undefined) return null;
  const days = Math.max(1, Math.floor(last) + 1);
  return { days, games: ages.filter((age) => age < days).length };
}

/** At about a minute and a half a game, as measured on two cores: "about 15 minutes", "about 2 hours". */
export function analysisTime(games: number): string {
  const minutes = games * 1.5;
  if (minutes < 5) return `about ${Math.ceil(minutes)} minutes`;
  if (minutes < 90) return `about ${Math.round(minutes / 5) * 5} minutes`;
  return `about ${Math.round(minutes / 60)} hours`;
}

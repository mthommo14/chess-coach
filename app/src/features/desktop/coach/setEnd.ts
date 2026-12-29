// What is said once every puzzle of a set was on the board. Pure.
import type { PuzzleSession } from '@/features/puzzle/session';
import { formatDay } from '@/lib/time';

import { countWord, upperFirst } from '../format';

const DAY_MS = 86_400_000;
/** A day begins at four in the morning, as for the server: one evening is not two days for who plays past midnight. */
const NIGHT_MS = DAY_MS / 6;
/** The day it is for the player at a time, as the midnight in UTC that it begins with. */
const dayOf = (ms: number) => Date.parse(formatDay(new Date(ms - NIGHT_MS).toISOString()));
export const isSameDay = (one: number, other: number): boolean => dayOf(one) === dayOf(other);

/** "come back on Friday". A puzzle that was finished before that was noted comes back another day. */
function backWords(one: boolean, last: number, afterDays: number | null, now: number): string {
  const comes = one ? 'comes back' : 'come back';
  if (afterDays === null || Number.isNaN(last)) return `${comes} another day`;
  const due = last + afterDays * DAY_MS;
  const days = Math.round((dayOf(due) - dayOf(now)) / DAY_MS);
  if (days <= 0) return `${one ? 'is' : 'are'} ready to be tried again`;
  return days === 1 ? `${comes} tomorrow` : `${comes} on ${new Date(dayOf(due)).toLocaleDateString('en', { weekday: 'long', timeZone: 'UTC' })}`;
}

interface Counts {
  readonly right: number;
  /** Right or wrong. A good move is neither, and nor is one that was skipped. */
  readonly judged: number;
  readonly good: number;
  readonly skipped: number;
  /** Nothing is said after this of those that went wrong. */
  readonly alone: boolean;
}

/**
 * "7 of 10 the first time, and two skipped." With a good move among them the first number would be of fewer than the set has, so
 * there each kind is counted by itself: "Two right the first time, and a good move in one more."
 */
function countWords({ right, judged, good, skipped, alone }: Counts): string {
  const wrong = judged - right;
  const judgedWords = good === 0 ? [`${right} of ${judged} the first time`] : [`${right > 0 ? countWord(right) : 'none'} right the first time`, ...(alone && right > 0 && wrong > 0 ? [`${countWord(wrong)} not`] : [])];
  const all = [
    ...(judged > 0 ? judgedWords : []),
    ...(good > 0 ? [`a good move in ${countWord(good)}${right > 0 ? ' more' : ''}`] : []),
    ...(skipped > 0 ? [`${countWord(skipped)} skipped`] : []),
  ];
  const last = all.pop() ?? '';
  return `${upperFirst(all.length > 0 ? `${all.join(', ')}, and ${last}` : last)}.`;
}

/** "7 of 10 the first time. The three that got away come back on Friday." Null while the set goes on. */
export function scoreWords({ set, index, progress }: Pick<PuzzleSession, 'set' | 'index' | 'progress'>, afterDays: number | null, now: number): string | null {
  const all = set.puzzles.length;
  if (all === 0 || set.endless || index < all) return null;
  const results = set.puzzles.flatMap(({ id }) => progress.results[id] ?? []);
  const tried = results.filter(({ result }) => result !== 'skipped');
  // On another computer only the server knows how it went.
  const elsewhere = results.length === 0;
  if (!elsewhere && tried.length === 0) return 'You went past all of them. They are still here when you like.';
  // Not the answer, and no mistake: such a puzzle does not come back.
  const good = elsewhere ? (set.good ?? 0) : tried.filter(({ result }) => result === 'good').length;
  if (good === all) return `A good move in ${all === 1 ? 'it' : `all ${countWord(all)}`}, and a better one to find.`;
  if (elsewhere) return countWords({ right: set.solved_first_try, judged: all - good, good, skipped: 0, alone: true });
  const missed = tried.filter(({ firstTry, result }) => !firstTry && result !== 'good');
  const skipped = results.length - tried.length;
  const judged = tried.length - good;
  const right = judged - missed.length;
  const score = right === all ? `All ${countWord(all)} the first time.` : countWords({ right, judged, good, skipped, alone: false });
  if (missed.length === 0) return score;
  const one = missed.length === 1;
  return `${score} The ${one ? 'one' : countWord(missed.length)} that got away ${backWords(one, Math.max(...missed.map(({ at }) => at ?? NaN)), afterDays, now)}.`;
}

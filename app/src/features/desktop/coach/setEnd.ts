// What is said once every puzzle of a set was on the board. Pure.
import type { PuzzleSession } from '@/features/puzzle/session';
import { formatDay } from '@/lib/time';

import { countWord } from '../format';

const DAY_MS = 86_400_000;
/** The day it is for the player at a time, as the midnight in UTC that it begins with. */
const dayOf = (ms: number) => Date.parse(formatDay(new Date(ms).toISOString()));

/** "come back on Friday". A puzzle that was finished before that was noted comes back another day. */
function backWords(one: boolean, last: number, afterDays: number | null, now: number): string {
  const comes = one ? 'comes back' : 'come back';
  if (afterDays === null || Number.isNaN(last)) return `${comes} another day`;
  const due = last + afterDays * DAY_MS;
  const days = Math.round((dayOf(due) - dayOf(now)) / DAY_MS);
  if (days <= 0) return `${one ? 'is' : 'are'} ready to be tried again`;
  return days === 1 ? `${comes} tomorrow` : `${comes} on ${new Date(dayOf(due)).toLocaleDateString('en', { weekday: 'long', timeZone: 'UTC' })}`;
}

/** "7 of 10 the first time. The three that got away come back on Friday." Null while the set goes on. */
export function scoreWords({ set, index, progress }: Pick<PuzzleSession, 'set' | 'index' | 'progress'>, afterDays: number | null, now: number): string | null {
  const all = set.puzzles.length;
  if (all === 0 || set.endless || index < all) return null;
  const results = set.puzzles.flatMap(({ id }) => progress.results[id] ?? []);
  const tried = results.filter(({ result }) => result !== 'skipped');
  // On another computer only the server knows how it went.
  if (results.length === 0) return `${set.solved_first_try} of ${all} the first time.`;
  if (tried.length === 0) return 'You went past all of them. They are still here when you like.';
  const missed = tried.filter(({ firstTry }) => !firstTry);
  const skipped = results.length - tried.length;
  const right = tried.length - missed.length;
  const passed = skipped > 0 ? `, and ${countWord(skipped)} skipped` : '';
  const score = missed.length === 0 && skipped === 0 && right === all ? `All ${countWord(all)} the first time.` : `${right} of ${tried.length} the first time${passed}.`;
  if (missed.length === 0) return score;
  const one = missed.length === 1;
  return `${score} The ${one ? 'one' : countWord(missed.length)} that got away ${backWords(one, Math.max(...missed.map(({ at }) => at ?? NaN)), afterDays, now)}.`;
}

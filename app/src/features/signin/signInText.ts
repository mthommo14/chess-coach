// The small text work behind the sign-in screen, and behind signing out. Pure.
import { plural } from '@/features/desktop/format';

/** A code as it was meant: people paste it with spaces in it. */
export const cleanCode = (typed: string): string => typed.replace(/\s/g, '');

/** The server sends no second email within this time, so asking sooner brings nothing. */
export const AGAIN_SECONDS = 60;

export const sendAgainText = (left: number): string => (left > 0 ? `Send it again in ${left} s` : 'Send it again');

/** Under "The code is on its way to you". No reply says whether an email went out, so this says what to do when none comes. */
export const onItsWayText = (email: string): string =>
  `It can take a minute, so look in spam too. If none has come after a few minutes, send it again. It only comes when ${email} is the address you use here.`;

/** What is in this browser alone and cannot go to the server, of everybody who has used it. */
export interface Left {
  /** The names of threads. */
  readonly threads: readonly string[];
  /** How many results of puzzles, and of the lines of a lesson that were played from memory. */
  readonly results: number;
}

/** The question before somebody signs out of a browser that has the only copy of something. */
export function leavingWords({ threads, results }: Left): string {
  const parts = [
    ...(threads.length === 0 ? [] : [`part of ${threads.length === 1 ? `"${threads[0]!}"` : plural(threads.length, 'thread')}`]),
    ...(results === 0 ? [] : [plural(results, 'result of a puzzle or a lesson', 'results of puzzles and lessons')]),
  ];
  return `Signing out loses ${parts.join(' and ')}. ${results > 1 || parts.length > 1 ? 'They' : 'It'} could not be saved.`;
}

/** The secret of an invite link, `/join#<secret>`. What follows the # never leaves the browser until the page sends it. */
export const inviteSecret = (path: string, hash: string): string | null =>
  /^\/join\/?$/.test(path) ? hash.replace(/^#/, '').trim() : null;

// The small text work behind the sign-in screen, and behind signing out. Pure.
import { plural } from '@/features/desktop/format';

import { laterText } from './clockWords';

// ---------- the code ----------

/** So many digits a code has. */
export const CODE_LENGTH = 8;

/**
 * The code in what was typed or pasted, which can be a whole line of the email: eight digits together, or in two fours, and
 * else whatever digits there are.
 */
export function cleanCode(typed: string): string {
  const [whole] = /(?<!\d)\d{4}[\s-]?\d{4}(?!\d)/.exec(typed) ?? [typed];
  return whole.replace(/\D/g, '').slice(0, CODE_LENGTH);
}

/** The server has the last word on what an address is. This only finds what was left out. */
export const isAddress = (typed: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@.]+$/.test(typed);

/** The button for another email. Once it could have come, it asks what to do when it did not. */
export const againText = (now: number, againAt: number): string => (againAt > now ? `Send it again in ${Math.ceil((againAt - now) / 1000)} s` : 'Nothing came?');

/** "14 min", and in the last one "52 s". */
const leftText = (ms: number): string => (ms >= 60_000 ? `${Math.ceil(ms / 60_000)} min` : `${Math.ceil(ms / 1000)} s`);
export const newCodeText = (now: number, from: number): string => (from > now ? `Send a new code in ${leftText(from - now)}` : 'Send a new code');

// ---------- what stands in the way ----------

/** A request that failed: the server's code and words, the status if there was an answer, and from when on it is worth another try. */
export interface Refusal {
  readonly code: string;
  readonly message: string;
  readonly status: number | null;
  readonly retryAt: number | null;
}

/** Why no code was sent. */
export function notSentText({ code, message, status, retryAt }: Refusal, online: boolean, now: number): string {
  if (!online) return 'You are offline. The code can only be sent with a connection.';
  if (code === 'bad_request') return NO_ADDRESS;
  if (code === 'unavailable' && status === 503) return 'The email could not be sent just now. Try again in a minute.';
  return laterText(message, retryAt, now);
}
export const NO_ADDRESS = 'That does not look like an email address. Is something missing?';

/** Why the code did not open the door, where the step stays as it is. */
export function notInText({ code, message, retryAt }: Refusal, online: boolean, now: number): string {
  if (!online) return 'You are offline. Press Come in when you have a connection again.';
  if (code === 'bad_request') return 'That code is not right. Look again, or take the newest email if there are two.';
  return laterText(message, retryAt, now);
}

/** The code was right, and the browser did not keep the cookie. */
export const NO_COOKIE = 'The code was right, but this browser does not keep cookies, so I cannot let you in here. Open the page in another browser.';

// ---------- signing out ----------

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

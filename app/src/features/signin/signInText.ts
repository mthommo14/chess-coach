// The small text work behind the sign-in screen. Pure.

/** A code as it was meant: people paste it with spaces in it. */
export const cleanCode = (typed: string): string => typed.replace(/\s/g, '');

/** The server sends no second email within this time, so asking sooner brings nothing. */
export const AGAIN_SECONDS = 60;

export const sendAgainText = (left: number): string => (left > 0 ? `Send it again in ${left} s` : 'Send it again');

/** The secret of an invite link, `/join#<secret>`. What follows the # never leaves the browser until the page sends it. */
export const inviteSecret = (path: string, hash: string): string | null =>
  /^\/join\/?$/.test(path) ? hash.replace(/^#/, '').trim() : null;

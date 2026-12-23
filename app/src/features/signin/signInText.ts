// The small text work behind the sign-in screen. Pure.

/** A code as it was meant: people paste it with spaces in it. */
export const cleanCode = (typed: string): string => typed.replace(/\s/g, '');

/** The server sends no second email within this time, so asking sooner brings nothing. */
export const AGAIN_SECONDS = 60;

export const sendAgainText = (left: number): string => (left > 0 ? `Send again in ${left} s` : 'Send again');

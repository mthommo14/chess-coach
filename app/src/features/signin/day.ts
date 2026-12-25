const DAY_MS = 24 * 60 * 60 * 1000;

/** The number of the day where the player is, which goes up by one at their midnight. */
export const dayOf = (now: Date): number => Math.floor((now.getTime() - now.getTimezoneOffset() * 60_000) / DAY_MS);

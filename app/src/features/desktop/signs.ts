// When something that loads says so. For QUIET_MS there is no sign of it, because most answers are here by then. A sign that
// did come up stands for SEEN_MS at least, so that it never only flashes.

/** The same as the delay of `.skeleton` in styles/parts.css. */
export const QUIET_MS = 200;
export const SEEN_MS = 400;

/** The signs on the page now, and since when they have been there. */
const up = new Set<{ readonly since: number }>();

/** A sign is on the page from here on. Returns how to say that it is gone. */
export function signUp(): () => void {
  const sign = { since: performance.now() };
  up.add(sign);
  return () => {
    up.delete(sign);
  };
}

/** For how many more milliseconds the signs that can be seen have to stand. */
export function signsStand(): number {
  const now = performance.now();
  return Math.max(0, ...[...up].map(({ since }) => now - since - QUIET_MS).map((seen) => (seen >= 0 && seen < SEEN_MS ? SEEN_MS - seen : 0)));
}

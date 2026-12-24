// How long a thing takes to its place, and when it is there at once. In milliseconds, as docs/desktop-ux.md has them.
import { reducedMotion } from '../../motion';

/** A thing that finds another place, one that goes over the edge, and one that a hand puts down. */
export const LAY_MS = 280;
export const AWAY_MS = 220;
export const DOWN_MS = 220;
/** A board that comes forward from where it hangs, and the one before it that goes back there. */
export const FORWARD_MS = 320;
export const BACK_MS = 260;

/** Things that travel, and things that answer. */
export const DRAWER = 'cubic-bezier(0.32, 0.72, 0, 1)';
export const QUICK = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

let still = false;

/** What follows from this very moment is in its place at once: it was done with a key. */
export function atOnce() {
  if (still) return;
  still = true;
  requestAnimationFrame(() => (still = false));
}

export const isStill = (): boolean => still || reducedMotion();

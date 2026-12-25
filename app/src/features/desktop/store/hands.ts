// Whether a hand is at the page, and when it last was. What another device has changed waits for the hands to rest, and
// what changes here without one is never newer than what somebody did on the phone in the meantime.

/** So long after the last press, key or turn of a wheel nobody is in the middle of anything. */
const REST_MS = 2000;
/** Who has been away for so long may have been at another device. */
const AWAY_MS = 60_000;

/** The last press, key or turn of a wheel. */
let last = 0;
/** The last sign of anybody at all: a mouse that only moves is one too. */
let seen = Date.now();
/** A piece can be held in the air for as long as it takes. */
let down = false;
const waiting = new Set<() => void>();

function sign(event?: Event) {
  const now = Date.now();
  const away = now - seen > AWAY_MS;
  seen = now;
  if (event) last = now;
  if (away) for (const run of waiting) run();
}

export const lastHand = (): number => last;

export const atRest = (): boolean => !down && Date.now() - last >= REST_MS;

/** Runs when there is a sign of somebody again after a while without any. */
export function onReturn(run: () => void): () => void {
  waiting.add(run);
  return () => {
    waiting.delete(run);
  };
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  const on = (name: string, listener: (event: Event) => void) => window.addEventListener(name, listener, { capture: true, passive: true });
  for (const name of ['keydown', 'wheel', 'touchmove']) on(name, sign);
  on('pointerdown', (event) => {
    down = true;
    sign(event);
  });
  for (const name of ['pointerup', 'pointercancel']) {
    on(name, (event) => {
      down = false;
      sign(event);
    });
  }
  on('pointermove', (event) => {
    // Let go outside of the window, where nobody was told.
    if ((event as PointerEvent).buttons === 0) down = false;
    sign();
  });
}

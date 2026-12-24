// Which of the hanging boards is down. One comes down under a pointer that rests on it, and under a finger that stays on it;
// from the second one on it is down at once, because whoever goes along them is looking for something.
import { useEffect, useRef, useState, type PointerEvent } from 'react';

import { HANG_WAIT_MS, HOLD_MS, STILL_LOOKING_MS } from '../table/pace';

/** A finger that stays is never quite still. */
const STILL = 10;

export function useComesDown() {
  const [down, setDown] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** The one that a pointer rests on, or that it has brought down. */
  const meant = useRef<string | null>(null);
  const left = useRef(-Infinity);
  /** Where the pointer was as something was pressed: what hangs under it since then was not looked for. */
  const pressed = useRef('');
  /** A finger is on one, where it came down, and has stayed there for so long that the board came. */
  const finger = useRef<{ readonly x: number; readonly y: number; stays: boolean } | null>(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const bring = (id: string) => {
    meant.current = id;
    setDown(id);
  };
  const up = () => {
    clearTimeout(timer.current);
    meant.current = null;
    finger.current = null;
    if (down === null) return;
    left.current = performance.now();
    setDown(null);
  };
  const placeOf = ({ clientX, clientY }: PointerEvent) => `${clientX} ${clientY}`;
  const rest = (id: string, event: PointerEvent) => {
    if (event.buttons !== 0 || meant.current === id || placeOf(event) === pressed.current) return;
    clearTimeout(timer.current);
    meant.current = id;
    if (performance.now() - left.current < STILL_LOOKING_MS) setDown(id);
    else timer.current = setTimeout(() => setDown(id), HANG_WAIT_MS);
  };
  return {
    down,
    up,
    /** A finger is lifted. True when it had stayed. */
    lift: (): boolean => {
      const from = finger.current;
      finger.current = null;
      if (from) clearTimeout(timer.current);
      return from?.stays === true;
    },
    /** The handlers of one of them. */
    on: (id: string) => ({
      onPointerEnter: (event: PointerEvent<HTMLElement>) => {
        if (event.pointerType !== 'touch') rest(id, event);
      },
      onPointerLeave: (event: PointerEvent<HTMLElement>) => {
        if (event.pointerType !== 'touch') up();
      },
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        pressed.current = placeOf(event);
        clearTimeout(timer.current);
        if (event.pointerType !== 'touch') return;
        const here = { x: event.clientX, y: event.clientY, stays: false };
        finger.current = here;
        timer.current = setTimeout(() => {
          if (finger.current !== here) return;
          here.stays = true;
          bring(id);
        }, HOLD_MS);
      },
      onPointerMove: (event: PointerEvent<HTMLElement>) => {
        if (event.pointerType !== 'touch') return rest(id, event);
        const from = finger.current;
        if (from && Math.hypot(event.clientX - from.x, event.clientY - from.y) > STILL) up();
      },
      onPointerCancel: up,
    }),
  };
}

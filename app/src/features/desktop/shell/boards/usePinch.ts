// Two fingers on the table. As they come together the board becomes smaller between them, and let go there it goes to its place
// among all the boards. Over all the boards, two that go apart bring forward the one between them.
import { useEffect, useEffectEvent } from 'react';

import { isPen } from '../../board/pen';
import type { Rect, Thing } from '../../geometry';
import { menu } from '../fold/menu';
import { table } from '../table/things';
import { back } from './back';

/** Let go this much smaller, a board goes back. */
const CLOSER = 0.85;
/** This much further apart, two fingers mean the board between them. */
const APART = 1.2;
/** The board follows no further than this. */
const LEAST = 0.45;
const MOST = 1.04;

const LIE: readonly Thing[] = ['board', 'beside'];

interface Fingers {
  readonly gap: number;
  readonly x: number;
  readonly y: number;
}

interface Pinch {
  /** `share` is how far apart the fingers are, of what they were. */
  readonly to: (fingers: Fingers, share: number) => void;
  readonly end: (share: number) => void;
}

/** Fingers that have nothing between them any more. */
const NOTHING: Pinch = { to: () => undefined, end: () => undefined };

const fingersOf = ([a, b]: readonly Touch[]): Fingers => ({
  gap: Math.max(1, Math.hypot(a!.clientX - b!.clientX, a!.clientY - b!.clientY)),
  x: (a!.clientX + b!.clientX) / 2,
  y: (a!.clientY + b!.clientY) / 2,
});

/** A pen that draws and the hand that rests beside it are no two fingers. On a sheet two fingers make the page larger, as everywhere, and on a page that is larger already they are the browser's too. */
const isOurs = (touches: readonly Touch[]) =>
  (window.visualViewport?.scale ?? 1) < 1.01 &&
  menu.now() === null &&
  !touches.some(isPen) &&
  touches.every(({ target }) => target instanceof Element && target.closest('.app') !== null && (target.closest<HTMLElement>('[data-ground]')?.dataset.ground ?? 'table') === 'table');

function closer(from: Fingers, onBack: () => void): Pinch {
  const seen = LIE.flatMap((name) => {
    const rect = table.mover(name)?.seen();
    return rect ? [[name, rect] as const] : [];
  });
  table.take();
  return {
    to({ x, y }, share) {
      const s = Math.min(MOST, Math.max(LEAST, share));
      const place = (rect: Rect): Rect => ({ x: x + (rect.x - from.x) * s, y: y + (rect.y - from.y) * s, w: rect.w * s, h: rect.h * s });
      table.put(Object.fromEntries(seen.map(([name, rect]) => [name, place(rect)])));
    },
    end: (share) => table.release(() => (share < CLOSER ? onBack() : undefined)),
  };
}

function apart(): Pinch {
  let done = false;
  return {
    to({ x, y }, share) {
      if (done || share < APART) return;
      done = true;
      const under = document.elementFromPoint(x, y)?.closest('.spot')?.querySelector<HTMLElement>('[data-spot]');
      if (under) under.click();
      else back.leave();
    },
    end: () => undefined,
  };
}

/** `onBack` steps back from the table. */
export function usePinch(onBack: () => void) {
  const stepBack = useEffectEvent(onBack);
  useEffect(() => {
    /** What each finger came down on. */
    const held = new Map<number, EventTarget | null>();
    let pinch: (Pinch & { readonly from: Fingers; share: number }) | null = null;

    const onDown = ({ pointerId, pointerType, target }: PointerEvent) => {
      if (pointerType === 'touch') held.set(pointerId, target);
    };
    const onUp = ({ pointerId }: PointerEvent) => held.delete(pointerId);
    const end = () => {
      const last = pinch;
      pinch = null;
      last?.end(last.share);
    };
    /** The browser or Escape takes it from them, and it goes back. Until they are lifted they are still not the browser's. */
    const drop = () => {
      if (!pinch) return;
      pinch.end(1);
      pinch = { ...pinch, ...NOTHING };
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !pinch) return;
      event.preventDefault();
      event.stopPropagation();
      drop();
    };
    const onCancel = () => {
      drop();
      end();
    };
    const onStart = (event: TouchEvent) => {
      end();
      const touches = [...event.touches];
      if (touches.length !== 2 || !isOurs(touches)) return;
      // The first finger lets go of the piece, or of what else it had.
      for (const [pointerId, target] of [...held]) target?.dispatchEvent(new PointerEvent('pointercancel', { pointerId, pointerType: 'touch', bubbles: true }));
      const from = fingersOf(touches);
      pinch = { ...(back.now() ? apart() : closer(from, stepBack)), from, share: 1 };
    };
    const onMove = (event: TouchEvent) => {
      if (!pinch) return;
      if (event.cancelable) event.preventDefault();
      const fingers = fingersOf([...event.touches]);
      pinch.share = fingers.gap / pinch.from.gap;
      pinch.to(fingers, pinch.share);
    };

    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('pointerup', onUp, true);
    document.addEventListener('pointercancel', onUp, true);
    document.addEventListener('touchstart', onStart, { passive: true });
    // The browser would make the whole page larger or smaller.
    document.addEventListener('touchmove', onMove, { passive: false });
    document.addEventListener('touchend', end);
    document.addEventListener('touchcancel', onCancel);
    document.addEventListener('keydown', onKey, true);
    return () => {
      end();
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('pointerup', onUp, true);
      document.removeEventListener('pointercancel', onUp, true);
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchmove', onMove);
      document.removeEventListener('touchend', end);
      document.removeEventListener('touchcancel', onCancel);
      document.removeEventListener('keydown', onKey, true);
    };
  }, []);
}

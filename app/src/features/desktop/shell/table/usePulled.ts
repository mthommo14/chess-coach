// A pointer that takes something and pulls it: how far it has gone, once a frame at most, and how it ended.
import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';

import { table } from './things';

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** What one pull does, from the moment it begins. */
export interface Pull {
  /** So far from where it began. False ends the pull there and then, as done. */
  readonly to: (by: Point, at: Point) => boolean;
  /** `done` is false when the browser or Escape took it out of the hand. `speed` is in pixels a millisecond. */
  readonly end: (done: boolean, at: Point, speed: Point) => void;
  readonly cursor?: string;
}

/** Takes it, or gives null where there is nothing to pull. `by` is how far the pointer has gone from `target` by then. */
type Begin = (by: Point, target: Element) => Pull | null;

/** The last stretch says how fast it goes, and a pointer that has rested since then does not go at all. */
const RESTED_MS = 60;

/** Follows one pointer from where it came down, and gives what ends it early. */
function follow(down: PointerEvent, node: HTMLElement, after: number, begin: Begin, over: () => void) {
  const from: Point = { x: down.clientX, y: down.clientY };
  let pull: Pull | null = null;
  let at = from;
  let time = down.timeStamp;
  let speed: Point = { x: 0, y: 0 };
  let frame = 0;
  const by = (): Point => ({ x: at.x - from.x, y: at.y - from.y });

  const finish = (done: boolean, now = time) => {
    cancelAnimationFrame(frame);
    for (const [type, listener] of heard) document.removeEventListener(type, listener as EventListener, true);
    over();
    if (!pull) return;
    // The last step may still be waiting for its frame.
    if (done && frame) pull.to(by(), at);
    delete node.dataset.held;
    document.documentElement.style.removeProperty('cursor');
    pull.end(done, at, now - time > RESTED_MS ? { x: 0, y: 0 } : speed);
  };
  const step = () => {
    frame = 0;
    if (pull && !pull.to(by(), at)) finish(true);
  };
  const isOther = (event: PointerEvent) => event.pointerId !== down.pointerId;

  // The page hears it all, because a quick hand is out of a low head before its first move is told.
  const heard = [
    ['pointermove', (event: PointerEvent) => {
      if (isOther(event)) return;
      const next: Point = { x: event.clientX, y: event.clientY };
      if (!pull) {
        if (Math.hypot(next.x - from.x, next.y - from.y) <= after) return;
        pull = begin({ x: next.x - from.x, y: next.y - from.y }, down.target as Element);
        if (!pull) return finish(false);
        node.setPointerCapture(event.pointerId);
        node.dataset.held = '';
        if (pull.cursor) document.documentElement.style.setProperty('cursor', pull.cursor);
        table.take();
      }
      const passed = Math.max(1, event.timeStamp - time);
      speed = { x: (next.x - at.x) / passed, y: (next.y - at.y) / passed };
      at = next;
      time = event.timeStamp;
      frame ||= requestAnimationFrame(step);
    }],
    ['pointerup', (event: PointerEvent) => {
      if (!isOther(event)) finish(true, event.timeStamp);
    }],
    ['pointercancel', (event: PointerEvent) => {
      if (!isOther(event)) finish(false);
    }],
    ['keydown', (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !pull) return;
      event.preventDefault();
      event.stopPropagation();
      finish(false);
    }],
    // No text is chosen on the way, and one that was chosen before is not carried off in place of the thing itself. A finger
    // that has not pulled yet marks words by staying where it is.
    ['selectstart', (event: Event) => (pull || down.pointerType !== 'touch') && event.preventDefault()],
    ['dragstart', (event: Event) => event.preventDefault()],
  ] as const;
  for (const [type, listener] of heard) document.addEventListener(type, listener as EventListener, true);
  return () => finish(false);
}

/**
 * The handler for what is taken. `begin` is asked once the pointer has gone `after` pixels, so that a press stays a press, and
 * gives null where there is nothing to pull. While it goes on the table is the hand's, and React hears of it at the end.
 */
export function usePulled(begin: Begin, { after = 0, on }: { readonly after?: number; /** Whether a press here is one on the thing itself, and not on a button in it. */ readonly on?: (target: Element) => boolean } = {}) {
  const letGo = useRef<(() => void) | null>(null);
  useEffect(() => () => letGo.current?.(), []);
  return {
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0 || letGo.current || (on && !on(event.target as Element))) return;
      letGo.current = follow(event.nativeEvent, event.currentTarget, after, begin, () => (letGo.current = null));
    },
  };
}

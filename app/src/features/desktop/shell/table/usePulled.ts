// A pointer that takes something and pulls it: how far it has gone, once a frame at most, and how it ended.
import { useEffect, useRef, type PointerEvent } from 'react';

import { table } from './things';

/** What one pull does, from the moment it begins. */
export interface Pull {
  /** So far from where it began. False ends the pull there and then, as done. */
  readonly to: (by: { readonly x: number; readonly y: number }, at: { readonly x: number; readonly y: number }) => boolean;
  /** `done` is false when the browser or Escape took it out of the hand. `speed` is in pixels a millisecond. */
  readonly end: (done: boolean, at: { readonly x: number; readonly y: number }, speed: { readonly x: number; readonly y: number }) => void;
  readonly cursor?: string;
}

interface Hand {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly node: HTMLElement;
  pull: Pull | null;
  at: { x: number; y: number };
  time: number;
  speed: { x: number; y: number };
  frame: number;
}

/**
 * Handlers for what is taken. `begin` is asked once the pointer has gone `after` pixels, so that a press stays a press, and
 * gives null where there is nothing to pull. While it goes on the table is the hand's, and React hears of it at the end.
 */
export function usePulled(begin: (from: { readonly x: number; readonly y: number }, node: HTMLElement) => Pull | null, { after = 0, on }: { readonly after?: number; /** Whether a press here is one on the thing itself, and not on a button in it. */ readonly on?: (target: Element) => boolean } = {}) {
  const hand = useRef<Hand | null>(null);

  const finish = (done: boolean) => {
    const now = hand.current;
    if (!now) return;
    hand.current = null;
    cancelAnimationFrame(now.frame);
    if (!now.pull) return;
    // The last step may still be waiting for its frame.
    if (done) now.pull.to({ x: now.at.x - now.x, y: now.at.y - now.y }, now.at);
    delete now.node.dataset.held;
    document.documentElement.style.removeProperty('cursor');
    now.pull.end(done, now.at, now.speed);
  };
  const step = () => {
    const now = hand.current;
    if (!now?.pull) return;
    now.frame = 0;
    if (!now.pull.to({ x: now.at.x - now.x, y: now.at.y - now.y }, now.at)) finish(true);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !hand.current?.pull) return;
      event.preventDefault();
      event.stopPropagation();
      finish(false);
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      finish(false);
    };
    // Both read the hand as it is when they are called.
  }, []);

  return {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (event.button !== 0 || hand.current || (on && !on(event.target as Element))) return;
      const at = { x: event.clientX, y: event.clientY };
      hand.current = { id: event.pointerId, ...at, node: event.currentTarget, pull: null, at, time: event.timeStamp, speed: { x: 0, y: 0 }, frame: 0 };
      if (after === 0) event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      const now = hand.current;
      if (!now || now.id !== event.pointerId) return;
      const at = { x: event.clientX, y: event.clientY };
      if (!now.pull) {
        if (Math.hypot(at.x - now.x, at.y - now.y) <= after) return;
        now.pull = begin({ x: now.x, y: now.y }, now.node);
        if (!now.pull) {
          hand.current = null;
          return;
        }
        now.node.setPointerCapture(event.pointerId);
        now.node.dataset.held = '';
        if (now.pull.cursor) document.documentElement.style.setProperty('cursor', now.pull.cursor);
        table.take();
      }
      const passed = Math.max(1, event.timeStamp - now.time);
      now.speed = { x: (at.x - now.at.x) / passed, y: (at.y - now.at.y) / passed };
      now.at = at;
      now.time = event.timeStamp;
      if (!now.frame) now.frame = requestAnimationFrame(step);
    },
    onPointerUp: (event: PointerEvent<HTMLElement>) => {
      if (hand.current?.id !== event.pointerId) return;
      hand.current.at = { x: event.clientX, y: event.clientY };
      finish(true);
    },
    onPointerCancel: (event: PointerEvent<HTMLElement>) => {
      if (hand.current?.id === event.pointerId) finish(false);
    },
  };
}

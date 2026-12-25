// A pointer that takes something and pulls it: how far it has gone, once a frame at most, and how it ended. What has been
// pulled was not pressed, whichever way that ended.
import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';

import { table } from './things';

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** What one pull does, from the moment it begins. */
export interface Pull {
  /** So far from where it began. False ends the pull there and then, as done: there was nothing to pull, and the press goes on as one. */
  readonly to: (by: Point, at: Point) => boolean;
  /** `done` is false when the browser or Escape took it out of the hand. `speed` is in pixels a millisecond. */
  readonly end: (done: boolean, at: Point, speed: Point) => void;
  readonly cursor?: string;
}

/** Takes it, or gives null where there is nothing to pull. `by` is how far the pointer has gone from `target` by then. */
type Begin = (by: Point, target: Element) => Pull | null;

/** The last stretch says how fast it goes, and a pointer that has rested since then does not go at all. */
const RESTED_MS = 60;

type Heard = readonly (readonly [type: string, listener: (event: never) => void])[];

/** The page hears it all, before anything on it does. Gives back what ends that. */
function hear(heard: Heard): () => void {
  for (const [type, listener] of heard) document.addEventListener(type, listener as EventListener, true);
  return () => {
    for (const [type, listener] of heard) document.removeEventListener(type, listener as EventListener, true);
  };
}

/**
 * The pull is over, and to the browser it is a press like any other: it marks text until the pointer is `up`, and takes the
 * whole for a click then. Nobody has meant that, however long before Escape has ended the pull. The next press is one again.
 */
function forget(node: HTMLElement, pointerId: number, up: boolean) {
  const quit = hear([
    ['selectstart', (event: Event) => up || event.preventDefault()],
    ['dragstart', (event: Event) => up || event.preventDefault()],
    ['pointerup', (event: PointerEvent) => (up ||= event.pointerId === pointerId)],
    ['pointercancel', (event: PointerEvent) => event.pointerId === pointerId && quit()],
    ['pointerdown', (event: PointerEvent) => (up || event.pointerId === pointerId) && quit()],
    // Enter on a button is a click as well.
    ['keydown', () => up && quit()],
    ['click', (event: MouseEvent) => {
      if (!up || !node.contains(event.target as Node)) return;
      event.preventDefault();
      event.stopPropagation();
      quit();
    }],
  ]);
}

/** Follows one pointer from where it came down, and gives what ends it early. */
function follow(down: PointerEvent, node: HTMLElement, after: number, begin: Begin, over: () => void) {
  const from: Point = { x: down.clientX, y: down.clientY };
  let pull: Pull | null = null;
  let at = from;
  let time = down.timeStamp;
  let speed: Point = { x: 0, y: 0 };
  let frame = 0;
  const by = (): Point => ({ x: at.x - from.x, y: at.y - from.y });

  /** Says whether something was pulled. */
  const finish = (done: boolean, now = time): boolean => {
    cancelAnimationFrame(frame);
    quit();
    over();
    if (!pull) return false;
    // The last step may still be waiting for its frame.
    const pulled = done && frame ? pull.to(by(), at) : true;
    delete node.dataset.held;
    document.documentElement.style.removeProperty('cursor');
    pull.end(done, at, now - time > RESTED_MS ? { x: 0, y: 0 } : speed);
    return pulled;
  };
  const step = () => {
    frame = 0;
    if (pull && !pull.to(by(), at)) finish(true);
  };
  const drop = () => {
    if (finish(false)) forget(node, down.pointerId, false);
  };
  const isOther = (event: PointerEvent) => event.pointerId !== down.pointerId;

  // By the page, because a quick hand is out of a low head before its first move is told.
  const quit = hear([
    ['pointermove', (event: PointerEvent) => {
      if (isOther(event)) return;
      const next: Point = { x: event.clientX, y: event.clientY };
      if (!pull) {
        if (Math.hypot(next.x - from.x, next.y - from.y) <= after) return;
        pull = begin({ x: next.x - from.x, y: next.y - from.y }, down.target as Element);
        if (!pull) return void finish(false);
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
      if (!isOther(event) && finish(true, event.timeStamp)) forget(node, down.pointerId, true);
    }],
    ['pointercancel', (event: PointerEvent) => {
      if (!isOther(event)) finish(false);
    }],
    ['keydown', (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !pull) return;
      event.preventDefault();
      event.stopPropagation();
      drop();
    }],
    // No text is chosen on the way, and one that was chosen before is not carried off in place of the thing itself. A finger
    // that has not pulled yet marks words by staying where it is.
    ['selectstart', (event: Event) => (pull || down.pointerType !== 'touch') && event.preventDefault()],
    ['dragstart', (event: Event) => event.preventDefault()],
  ]);
  return drop;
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

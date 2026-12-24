// The things that lie on the table now, by their names. React says with `useTable` where everything belongs, and a hand can
// lay the same things by a draft of its own while it pulls, without React.
import { useLayoutEffect, type RefCallback } from 'react';
import { flushSync } from 'react-dom';

import { planOf, type Frame, type Lying, type Moved, type Plan, type Rect, type Thing } from '../../geometry';
import { makeMover, type How, type Mover } from './mover';
import { DRAWER, FORWARD_MS, isStill } from './pace';

/** These are drawn larger or smaller on their way. The others have text on them. */
const SCALES: readonly Thing[] = ['board', 'beside'];

const movers = new Map<Thing, Mover>();
/** The plan that the things lie by now, and the last one that React has drawn. */
let plan: Plan | null = null;
let last: { readonly plan: Plan; readonly lying: Lying; readonly moved: Moved } | null = null;
/** A hand has the table, and what React says of it waits until it lets go. */
let taken = false;

const isSameFrame = (a: Frame, b: Frame) => a.width === b.width && a.height === b.height;

/** Where a thing comes from when it is laid next, because something else is on it now that was seen there. */
const starts = new Map<Thing, Rect>();

function lay(next: Plan, how: How, fresh: boolean) {
  // A window that is made larger or smaller takes everything along.
  const still = plan === null || !isSameFrame(plan.frame, next.frame) || isStill();
  plan = next;
  for (const [name, mover] of movers) {
    const place = next.things[name];
    if (!place) continue;
    const start = still ? undefined : starts.get(name);
    // One step back a board is only seen smaller, and still drawn as it was on the table.
    mover.lay(place, still || start ? 'now' : how, fresh && (!SCALES.includes(name) || place.w === next.size));
    if (start) mover.come(start, FORWARD_MS, DRAWER);
  }
  starts.clear();
}

const refs = new Map<Thing, RefCallback<HTMLElement>>();

/** Makes an element this thing of the table: `ref={thing('talk')}`. It has its place before it is first seen. */
export function thing(name: Thing): RefCallback<HTMLElement> {
  const known = refs.get(name);
  if (known) return known;
  const ref: RefCallback<HTMLElement> = (node) => {
    if (!node) return undefined;
    const mover = makeMover(node, SCALES.includes(name), name === 'pill');
    movers.set(name, mover);
    const place = plan?.things[name];
    if (place) mover.lay(place, 'now', true);
    return () => {
      mover.end();
      if (movers.get(name) === mover) movers.delete(name);
    };
  };
  refs.set(name, ref);
  return ref;
}

/** Takes everything to where this plan has it. For the one part of the page that all the things are in. */
export function useTable(next: Plan, lying: Lying, moved: Moved) {
  useLayoutEffect(() => {
    last = { plan: next, lying, moved };
    if (!taken) lay(next, 'travel', true);
  });
}

// ---------- for a hand ----------

export const table = {
  /** Where everything is, or is on its way to. */
  plan: (): Plan | null => plan,
  /** What React says lies there. */
  lying: (): Lying | null => last?.lying ?? null,
  /** The plan as it would be with something else moved, or with something else lying there. For who has a plan already. */
  draft(moved: Moved | null, lying: Partial<Lying> = {}): Plan {
    if (!last) throw new Error('Nothing lies on the table yet');
    return planOf(last.plan.frame, { ...last.lying, ...lying }, moved ?? last.moved);
  },
  mover: (name: Thing): Mover | null => movers.get(name) ?? null,
  /** The board that is on show, where two lie beside each other. */
  meant: (): 'board' | 'beside' => (last?.lying.two === 'r' ? 'beside' : 'board'),
  /** When it is laid next it comes from here: another board is on it, and was seen here until now. */
  from(name: Thing, seen: Rect) {
    starts.set(name, seen);
  },
  take() {
    taken = true;
  },
  isTaken: (): boolean => taken,
  /** Lays everything as in a draft: along with a pull, and on its way when something makes room for another. */
  lay: (draft: Plan, how: 'travel' | 'along') => lay(draft, how, false),
  /** Lays only some things, somewhere between two plans, as while a finger pulls. */
  put(places: Partial<Record<Thing, Rect>>) {
    for (const [name, place] of Object.entries(places) as [Thing, Rect][]) movers.get(name)?.lay(place, 'now', false);
  },
  /** `commit` tells React what has become of it. Where nothing has, everything goes back to where React has it. */
  release(commit: () => void) {
    taken = false;
    const before = last;
    flushSync(commit);
    if (last && last === before) lay(last.plan, 'travel', true);
  },
};

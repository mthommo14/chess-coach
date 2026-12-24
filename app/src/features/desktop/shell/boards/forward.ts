// A board comes forward from where it hangs, and the one before it goes back there. The boards on the table are things of
// it (table/things.ts); the small ones say here where they hang, at the far edge or one step back among all of them, so that
// each way begins where the board is seen.
import { useLayoutEffect, useRef, type RefCallback } from 'react';

import type { Rect } from '../../geometry';
import { workspace } from '../../store/workspace';
import { BACK_MS, DOWN_MS, DRAWER, isStill, LAY_MS } from '../table/pace';
import { table } from '../table/things';
import { drawn } from '../table/way';

type OnTable = 'board' | 'beside';
const TABLE: readonly OnTable[] = ['board', 'beside'];
type Places = ReadonlyMap<string, Rect>;
const NOWHERE: Places = new Map();
/** A board that goes back is under the one that comes, and over the sheets. `page.css` has the others. */
const UNDER = 19;
/** From this many times its size its name would be as high as a hand. */
const LARGE = 1.6;

/** The small boards on the page by the ids of theirs, and where the edge has them. */
const nodes = new Map<string, HTMLElement>();
let hanging: Places = NOWHERE;
/** How far a finger has pulled the edge along. */
let scrolled = () => 0;
/** Where boards were seen as a hand pressed one or let it go, or as all of them went: nearer the truth than where they hang. */
let seen: Places = NOWHERE;
/** Those that are on their way to another place at the edge. */
const going = new Map<string, Animation>();

const refs = new Map<string, RefCallback<HTMLElement>>();

export const rectOf = (node: Element): Rect => {
  const { x, y, width, height } = node.getBoundingClientRect();
  return { x, y, w: width, h: height };
};

/** Where an element is drawn at this moment, on its way or not. */
const drawnAt = (node: Element) => {
  const { m41: x, m42: y } = new DOMMatrixReadOnly(getComputedStyle(node).transform);
  return { x, y };
};

function slide(id: string, node: HTMLElement, from: { readonly x: number; readonly y: number }, to: Rect, ms: number) {
  if (!node.animate || isStill()) return;
  const animation = node.animate([{ transform: drawn({ ...from, s: 1 }) }, { transform: drawn({ x: to.x, y: to.y, s: 1 }) }], { duration: ms, easing: DRAWER });
  going.set(id, animation);
  animation.onfinish = () => {
    if (going.get(id) === animation) going.delete(id);
  };
}

/** From the window to the edge, which a finger can have pulled along. */
const alongside = ({ x, y }: Rect) => ({ x: x + scrolled(), y });

/** For what is drawn next. Where something had lain there already nobody asks, so it is forgotten after that. */
function remember(places: Places) {
  seen = places;
  setTimeout(() => {
    if (seen === places) seen = NOWHERE;
  });
}

export const cards = {
  /** `ref={cards.ref(id)}` makes an element the small board of this one. */
  ref(id: string): RefCallback<HTMLElement> {
    const known = refs.get(id);
    if (known) return known;
    const ref: RefCallback<HTMLElement> = (node) => {
      if (!node) return undefined;
      nodes.set(id, node);
      return () => {
        if (nodes.get(id) === node) nodes.delete(id);
      };
    };
    refs.set(id, ref);
    return ref;
  },
  node: (id: string): HTMLElement | null => nodes.get(id) ?? null,
  /**
   * The edge has laid them out. Those that hang somewhere else now go there, a new one comes down over the edge of the
   * window, and those that were seen somewhere else until now come from there. `lies` are on the table, and only their names
   * are left here; the one in the hand is left alone. `along` is how far the edge is pulled along, and `by` how much of that
   * is new.
   */
  hang(places: Places, { lies, held, along, by }: { readonly lies: readonly (string | null)[]; readonly held: string | null; readonly along: () => number; readonly by: number }) {
    const before = hanging;
    hanging = places;
    scrolled = along;
    if (before.size === 0) return;
    // More than the one that a hand let go: all of them come back to the edge.
    const all = seen.size > 1;
    for (const [id, to] of places) {
      const node = nodes.get(id);
      if (!node || id === held) continue;
      const from = all && !lies.includes(id) ? seen.get(id) : undefined;
      if (from) {
        cards.back(id, from);
        continue;
      }
      const was = before.get(id);
      if (was && was.x + by === to.x) continue;
      const { x, y } = going.has(id) ? drawnAt(node) : (was ?? { x: to.x - by, y: to.y - to.h });
      slide(id, node, { x: x + by, y }, to, LAY_MS);
    }
  },
  /** Where one hangs, in the window. */
  placeOf(id: string): Rect | null {
    const place = hanging.get(id);
    return place ? { ...place, x: place.x - scrolled() } : null;
  },
  /** It hangs at the edge, where more or less of it is seen. */
  hangs: (id: string): boolean => hanging.has(id),
  /** The board that is on show now was seen here as it was pressed, and comes forward from there. */
  comesFrom: (place: Rect) => remember(new Map([...seen, [workspace.onShow().id, place]])),
  /** All of them go somewhere else next, and each from where it is seen at this moment. */
  leave: () => remember(new Map([...nodes].map(([id, node]) => [id, rectOf(node)]))),
  /** Where this one was seen until now, if it has just left there. */
  seenAt: (id: string): Rect | null => seen.get(id) ?? null,
  /**
   * One step back this one goes from where it was seen to its place among all of them. `down` is how far these are scrolled.
   * False when nobody saw it.
   */
  spread(id: string, to: Pick<Rect, 'x' | 'y' | 'w'>, down: number): boolean {
    const from = seen.get(id);
    if (!from) return false;
    if (!isStill()) nodes.get(id)?.animate?.([{ transform: drawn({ x: from.x, y: from.y + down, s: from.w / to.w }) }, { transform: drawn({ ...to, s: 1 }) }], { duration: LAY_MS, easing: DRAWER });
    return true;
  },
  /** One is let go here, and goes back to the edge. */
  drop(id: string, from: Rect) {
    const node = nodes.get(id);
    const to = hanging.get(id);
    if (node && to) slide(id, node, alongside(from), to, DOWN_MS);
  },
  /** One is let go here and lies on the table from now on. What is left of it at the edge comes in over that, and not from the hand. */
  stays(id: string) {
    const node = nodes.get(id);
    const to = hanging.get(id);
    if (node && to) slide(id, node, { x: to.x, y: to.y - to.h }, to, DOWN_MS);
  },
  /** The board that lay here goes back to its place at the edge. */
  back(id: string, from: Rect) {
    const node = nodes.get(id);
    const to = hanging.get(id);
    if (!node?.animate || !to || isStill()) return;
    const times = from.w / to.w;
    node.animate([{ transform: drawn({ ...alongside(from), s: times }), zIndex: UNDER }, { transform: drawn({ x: to.x, y: to.y, s: 1 }), zIndex: UNDER }], { duration: BACK_MS, easing: DRAWER });
    if (times < LARGE) return;
    for (const name of node.querySelectorAll('.lip, .whole-name')) name.animate([{ opacity: 0 }, { opacity: 0, offset: 0.6 }, { opacity: 1 }], { duration: BACK_MS, easing: 'linear' });
  },
};

type Lies = Readonly<Record<OnTable, string | null>>;
/** What lay there, whether everything was one step back, and where the boards hung. */
interface Before {
  readonly lies: Lies;
  readonly stepped: boolean;
  readonly hung: Places;
  readonly page: string | null;
}

/** The page of the library that is open, down to what is open in it. */
function pageNow(): string | null {
  const { library, at } = workspace.get();
  return library === null ? null : `${library} ${at ?? ''}`;
}
const isOfPage = (id: string): boolean => workspace.get().look?.boards.some((board) => board.id === id) ?? false;

/** What has come to the table comes from where it was seen, and what is gone from it goes back to its place. */
function forward({ lies: was, stepped, hung }: Before, now: Lies, steps: boolean) {
  // One step back the boards on the table only go where they are laid.
  if (steps) return;
  const lay = (name: OnTable): Rect | null => table.mover(name)?.seen() ?? table.plan()?.things[name] ?? null;
  const places = { board: lay('board'), beside: lay('beside') };
  for (const name of TABLE) {
    const id = now[name];
    if (id === null || (was[name] === id && !stepped)) continue;
    const other = stepped ? undefined : TABLE.find((one) => was[one] === id);
    const from = other ? places[other] : (cards.seenAt(id) ?? hung.get(id) ?? cards.placeOf(id));
    if (from) table.from(name, from);
  }
  if (stepped) return;
  for (const name of TABLE) {
    const id = was[name];
    const place = places[name];
    if (id !== null && place && !TABLE.some((one) => now[one] === id)) cards.back(id, place);
  }
}

const hungNow = (): Places => new Map([...hanging.keys()].map((id) => [id, cards.placeOf(id)!]));

/**
 * `board` and `beside` are the ids of what lies on the table, and `steps` whether that is seen from one step back. To be
 * used before `useTable`, which takes them there. Null is a board on which nobody sees anything: a page of a phone has no
 * room for it, so that of the thread goes back to the edge as the page comes.
 */
export function useForward(board: string | null, beside: string | null, steps: boolean) {
  const before = useRef<Before | null>(null);
  useLayoutEffect(() => {
    const last = before.current;
    const page = pageNow();
    // From one place of the library to the next the board stays where it is, and only shows something else.
    const turned = last !== null && last.page !== null && page !== null && page !== last.page;
    if (last && !turned) forward(last, { board, beside }, steps);
    // Until the next place has its own board, that of the thread is there, which nobody has called.
    const waits = turned && board !== null && !isOfPage(board);
    // Asked once more as it is left, when the edge has not been laid out for the next ones yet.
    return () => {
      before.current = waits ? last : { lies: { board, beside }, stepped: steps, hung: hungNow(), page };
    };
  }, [board, beside, steps]);
}

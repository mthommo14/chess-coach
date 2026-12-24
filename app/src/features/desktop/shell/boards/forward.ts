// A board comes forward from where it hangs, and the one before it goes back there. The boards on the table are things of
// it (table/things.ts); the small ones say here where they hang, so that each way begins where the board is seen.
import { useLayoutEffect, useRef, type RefCallback } from 'react';

import type { Rect } from '../../geometry';
import { workspace } from '../../store/workspace';
import { BACK_MS, DOWN_MS, DRAWER, isStill, LAY_MS } from '../table/pace';
import { table } from '../table/things';
import { drawn } from '../table/way';

type OnTable = 'board' | 'beside';
const TABLE: readonly OnTable[] = ['board', 'beside'];
/** A board that goes back is under the one that comes, and over the sheets. `page.css` has the others. */
const UNDER = 19;

/** The small boards on the page by the ids of theirs, and where the edge has them. */
const nodes = new Map<string, HTMLElement>();
let hanging: ReadonlyMap<string, Rect> = new Map();
/** How far a finger has pulled the edge along. */
let scrolled = () => 0;
/** Where a board was seen as a hand pressed it or let it go: nearer the truth than where it hangs. */
let seen: { readonly id: string; readonly place: Rect } | null = null;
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
   * The edge has laid them out. Those that hang somewhere else now go there, and a new one comes down over the edge of the
   * window. The one in the hand is left alone. `along` is how far the edge is pulled along, and `by` how much of that is new.
   */
  hang(places: ReadonlyMap<string, Rect>, held: string | null, along: () => number, by = 0) {
    const before = hanging;
    hanging = places;
    scrolled = along;
    if (before.size === 0) return;
    for (const [id, to] of places) {
      const was = before.get(id);
      const node = nodes.get(id);
      if (!node || id === held || (was && was.x + by === to.x)) continue;
      const { x, y } = going.has(id) ? drawnAt(node) : (was ?? { x: to.x - by, y: to.y - to.h });
      slide(id, node, { x: x + by, y }, to, LAY_MS);
    }
  },
  /** Where one hangs, in the window. */
  placeOf(id: string): Rect | null {
    const place = hanging.get(id);
    return place ? { ...place, x: place.x - scrolled() } : null;
  },
  /** The board that is on show now was seen here as it was pressed, and comes forward from there. */
  comesFrom(place: Rect) {
    const mine = { id: workspace.onShow().id, place };
    seen = mine;
    // React draws it before that, and where it had lain there already nobody has asked.
    setTimeout(() => {
      if (seen === mine) seen = null;
    });
  },
  /** One is let go here, and goes back to the edge. */
  drop(id: string, from: Rect) {
    const node = nodes.get(id);
    const to = hanging.get(id);
    if (node && to) slide(id, node, alongside(from), to, DOWN_MS);
  },
  /** The board that lay on the table here goes back to its place at the edge. */
  back(id: string, from: Rect) {
    const node = nodes.get(id);
    const to = hanging.get(id);
    if (!node?.animate || !to || isStill()) return;
    node.animate([{ transform: drawn({ ...alongside(from), s: from.w / to.w }), zIndex: UNDER }, { transform: drawn({ x: to.x, y: to.y, s: 1 }), zIndex: UNDER }], { duration: BACK_MS, easing: DRAWER });
    // Its name would be as high as a hand while the board is still large.
    for (const name of node.querySelectorAll('.lip, .whole-name')) name.animate([{ opacity: 0 }, { opacity: 0, offset: 0.6 }, { opacity: 1 }], { duration: BACK_MS, easing: 'linear' });
  },
};

/** `board` and `beside` are the ids of what lies on the table. To be used before `useTable`, which takes them there. */
export function useForward(board: string, beside: string | null) {
  const before = useRef<Readonly<Record<OnTable, string | null>> | null>(null);
  /** Where the two hung before this change. */
  const hung = useRef<Readonly<Record<string, Rect | null>>>({});
  useLayoutEffect(() => {
    const now = { board, beside };
    const was = before.current;
    before.current = now;
    const pressed = seen;
    seen = null;
    if (was) {
      const lies = (name: OnTable): Rect | null => table.mover(name)?.seen() ?? table.plan()?.things[name] ?? null;
      const places = { board: lies('board'), beside: lies('beside') };
      for (const name of TABLE) {
        const id = now[name];
        if (id === null || was[name] === id) continue;
        const other = TABLE.find((one) => was[one] === id);
        const from = other ? places[other] : pressed?.id === id ? pressed.place : (hung.current[id] ?? cards.placeOf(id));
        if (from) table.from(name, from);
      }
      for (const name of TABLE) {
        const id = was[name];
        const place = places[name];
        if (id !== null && place && id !== board && id !== beside) cards.back(id, place);
      }
    }
    // Asked once more as it is left, when the edge has not been laid out for the next ones yet.
    return () => {
      hung.current = Object.fromEntries([...hanging.keys()].map((id) => [id, cards.placeOf(id)]));
    };
  }, [board, beside]);
}

// A row that is used moves up to its new place in the list instead of jumping there.
import { useLayoutEffect, useRef, type RefObject } from 'react';

const TIMING = { duration: 150, easing: 'ease-out' };
/** However far a row really goes, it is seen to come only this far. */
const MOST_TRAVEL = 40;

export interface Slide {
  readonly id: string;
  /** Pixels from where it is now to where it seems to come from; null for a row that was not there before. */
  readonly from: number | null;
}

/** Which rows move when the list changes from one set of places to another. */
export function slidesOf(before: ReadonlyMap<string, number>, after: ReadonlyMap<string, number>): Slide[] {
  return [...after].flatMap(([id, top]): Slide[] => {
    const last = before.get(id);
    if (last === undefined) return [{ id, from: null }];
    if (last === top) return [];
    return [{ id, from: Math.max(-MOST_TRAVEL, Math.min(MOST_TRAVEL, last - top)) }];
  });
}

/**
 * Give it the list. Its rows are its children with a `data-row`, and `order` changes when they do.
 * The compiler knows a ref that is handed over only by its name, so that has to end in "Ref".
 */
export function useRowMotion(listRef: RefObject<HTMLElement | null>, order: string) {
  const places = useRef<ReadonlyMap<string, number> | null>(null);
  useLayoutEffect(() => {
    const rows = new Map([...listRef.current!.children].filter((row): row is HTMLElement => row instanceof HTMLElement && row.dataset.row !== undefined).map((row) => [row.dataset.row!, row]));
    const before = places.current;
    const after = new Map([...rows].map(([id, row]) => [id, row.offsetTop]));
    places.current = after;
    // Not when the page opens, and not where nothing may move.
    if (!before || before.size === 0 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const { id, from } of slidesOf(before, after)) {
      rows.get(id)!.animate(from === null ? [{ opacity: 0 }, { opacity: 1 }] : [{ transform: `translateY(${from}px)` }, { transform: 'none' }], TIMING);
    }
  }, [listRef, order]);
}

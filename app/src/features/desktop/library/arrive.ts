// Going deeper into a page of the library and back: a new place begins at its top with the focus on its title, and the
// way back ends where one was, on what was pressed there. The browser's Back does the same from a board that was opened
// on a page, and any other way to a page begins at its top.
import { useLayoutEffect, useRef, type RefObject } from 'react';

import { wentBack } from '../shell/history';
import { workspace } from '../store/workspace';

/** The page itself, a part of it, or something in that part: "tactics/fork" is deeper than "tactics". */
export const depthOf = (at: string | null): number => (at === null ? 0 : at.split('/').length);

/** Where a place was left: how far down, and which of its buttons was pressed, with its words. */
interface Left {
  readonly top: number;
  readonly pressed: number;
  readonly words: string | null;
}
/** By page and by place. A page is not kept while something else is open. */
const left = new Map<string, Map<string | null, Left>>();
const leftOn = (): Map<string | null, Left> => {
  const view = workspace.get().library ?? '';
  const places = left.get(view) ?? new Map<string | null, Left>();
  left.set(view, places);
  return places;
};

const buttonsOf = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('button')];

/** The title of the page, as a place for the focus. */
export function titleIn(root: ParentNode): HTMLElement | null {
  const title = root.querySelector<HTMLElement>('h1');
  title?.setAttribute('tabindex', '-1');
  return title;
}

/**
 * Takes the focus to the title of a page. One that is still loading goes when the page is here, and would take the focus
 * with it, so until then the arrow keys have the page to scroll. Gives back what gives it up.
 */
export function toTitle(root: ParentNode & Node, scroll: HTMLElement | null): () => void {
  const isHere = () => {
    if (root.querySelector('.skeleton')) return false;
    (titleIn(root) ?? scroll)?.focus({ preventScroll: true });
    return true;
  };
  if (isHere()) return () => undefined;
  scroll?.focus({ preventScroll: true });
  const waits = new MutationObserver(() => {
    // Whoever has gone on meanwhile stays there.
    if (document.activeElement !== scroll || isHere()) waits.disconnect();
  });
  waits.observe(root, { childList: true, subtree: true });
  return () => waits.disconnect();
}

/** Goes to where a place was left, once what belongs there is here. Gives back what gives it up. */
function goBackTo({ top, pressed, words }: Left, root: HTMLElement, scroll: HTMLElement | null): () => void {
  const isHere = () => {
    if (root.querySelector('.skeleton')) return false;
    scroll?.scrollTo({ top });
    const button = buttonsOf(root)[pressed];
    // Another one can stand in its place by now.
    (button?.textContent === words ? button : scroll)?.focus({ preventScroll: true });
    return true;
  };
  if (isHere()) {
    // A page that has just been opened is given its size in the same turn, but after this.
    queueMicrotask(() => scroll?.scrollTo({ top }));
    return () => undefined;
  }
  // Until then the arrow keys have the page to scroll.
  scroll?.focus({ preventScroll: true });
  const waits = new MutationObserver(() => {
    if (isHere()) waits.disconnect();
  });
  waits.observe(root, { childList: true, subtree: true });
  return () => waits.disconnect();
}

/** `at` is the place that is open. */
export function useArrival(at: string | null, placeRef: RefObject<HTMLDivElement | null>) {
  /** Nothing yet while the page itself is being opened. */
  const last = useRef<string | null | undefined>(undefined);
  useLayoutEffect(() => {
    const from = last.current;
    last.current = at;
    const root = placeRef.current;
    if (from === at || !root) return undefined;
    if (from === undefined && !wentBack()) {
      leftOn().clear();
      return undefined;
    }
    const scroll = root.closest<HTMLElement>('.scroll');
    const place = from === undefined || depthOf(at) < depthOf(from) ? leftOn().get(at) : undefined;
    if (place) return goBackTo(place, root, scroll);
    if (from === undefined) return undefined;
    scroll?.scrollTo({ top: 0 });
    // In a hand the title stands beside the board, and not in the page.
    return toTitle(root.closest('.leaf') ?? root, scroll);
  }, [at, placeRef]);
  /** Goes around the page, before anything in it acts on the press. */
  return {
    onClickCapture: ({ target, currentTarget }: { readonly target: EventTarget; readonly currentTarget: HTMLElement }) => {
      const button = (target as Element).closest<HTMLElement>('button');
      if (button) leftOn().set(at, { top: currentTarget.closest('.scroll')?.scrollTop ?? 0, pressed: buttonsOf(currentTarget).indexOf(button), words: button.textContent });
    },
  };
}

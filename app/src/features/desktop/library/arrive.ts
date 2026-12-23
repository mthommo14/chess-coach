// Going deeper into a page of the library and back: a new place begins at its top with the focus on its title, and the
// way back ends where one was, on what was pressed there.
import { useLayoutEffect, useRef, type RefObject } from 'react';

/** The page itself, a part of it, or something in that part: "tactics/fork" is deeper than "tactics". */
export const depthOf = (at: string | null): number => (at === null ? 0 : at.split('/').length);

const buttonsOf = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('button')];

/** `at` is the place that is open. When the page is opened from beside it, the focus stays where it is. */
export function useArrival(at: string | null, placeRef: RefObject<HTMLDivElement | null>) {
  const last = useRef(at);
  /** Where each place was left: how far down, and which of its buttons was pressed. */
  const left = useRef(new Map<string | null, { readonly top: number; readonly pressed: number }>());
  useLayoutEffect(() => {
    const from = last.current;
    last.current = at;
    const root = placeRef.current;
    if (from === at || !root) return;
    const place = depthOf(at) < depthOf(from) ? left.current.get(at) : undefined;
    const scroll = root.closest<HTMLElement>('.scroll');
    scroll?.scrollTo({ top: place?.top ?? 0 });
    const title = root.querySelector<HTMLElement>('h1');
    title?.setAttribute('tabindex', '-1');
    // A title that is still loading goes when the page is here, and would take the focus with it.
    const target = place ? buttonsOf(root)[place.pressed] : root.querySelector('.skeleton') ? scroll : title;
    (target ?? scroll)?.focus({ preventScroll: true });
  }, [at, placeRef]);
  /** Goes around the page, before anything in it acts on the press. */
  return {
    onClickCapture: ({ target, currentTarget }: { readonly target: EventTarget; readonly currentTarget: HTMLElement }) => {
      const button = (target as Element).closest<HTMLElement>('button');
      if (button) left.current.set(at, { top: currentTarget.closest('.scroll')?.scrollTop ?? 0, pressed: buttonsOf(currentTarget).indexOf(button) });
    },
  };
}

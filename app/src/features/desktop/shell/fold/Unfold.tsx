// The three layers of the one shape that grows out of the pill: the shadow of a page, the ebony ground of the menu, and the
// words on it. They are always there, so that nothing has to be made when it opens, and fold.ts moves them.
import { useEffect, useEffectEvent, useState, type ReactNode } from 'react';

import type { Plan } from '../../geometry';
import { isComposing } from '../keymap';
import { isSame } from '../table/way';
import { ebonyRef, shadowRef, wordsRef } from './fold';
import { isLow, menuBox } from './measure';
import { menu, useDrawnMenu, useMenu, type MenuNow } from './menu';
import { usePulledMenu } from './pull';

/** The bar with the button that opens it, what has grown out of it, and the small menu that a row of that has opened. */
const isInside = (target: EventTarget | null) => target instanceof Element && target.closest('.pill, .unfold, .menu:popover-open') !== null;
const field = () => document.querySelector<HTMLInputElement>('.unfold input');

/** `children` draws what is in the menu, and is asked for as long as anything of it is seen. */
export function Unfold({ plan, children }: { readonly plan: Plan; readonly children: (now: MenuNow) => ReactNode }) {
  const now = useMenu();
  const drawn = useDrawnMenu();
  const open = now && menuBox(plan, now);
  // The pill has another place on a page, and the words of the menu do not go there with it: they fade where they are.
  const [last, setLast] = useState(open);
  if (open && !(last && isSame(open, last))) setLast(open);
  const box = drawn && (open ?? last);
  const pulled = usePulledMenu();
  return (
    <>
      <i ref={shadowRef} className="page-shadow" aria-hidden />
      <i ref={ebonyRef} className="ebony" data-open={now ? '' : undefined} aria-hidden />
      <div ref={wordsRef} className="unfold" data-ground="ebony" inert={!now}>
        {box ? (
          <div className="panel" role="dialog" aria-label={drawn.what === 'keys' ? 'All keys' : 'Menu and search'} data-hold={plan.hold} data-low={isLow(plan, drawn.what, box) ? '' : undefined} style={{ left: box.x, top: box.y, width: box.w, height: box.h }} {...pulled}>
            {children(drawn)}
          </div>
        ) : null}
      </div>
      {now && !now.held ? <Leaving what={now.what} /> : null}
    </>
  );
}

/** What closes it without anything being chosen: Escape, a press beside it, and the focus going somewhere else. */
function Leaving({ what }: { readonly what: MenuNow['what'] }) {
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || isComposing(event) || event.ctrlKey || event.metaKey || event.altKey) return;
    // A small menu lies over it, and the keys are for that.
    if (document.querySelector(':popover-open')) return;
    if (event.key === 'Escape' || (event.key === '?' && what === 'keys')) {
      event.preventDefault();
      menu.leave();
      return;
    }
    // Whoever begins to type means the field, wherever the focus is. It is there before the letter is.
    if (event.key.length === 1 && event.key !== ' ' && !(event.target instanceof Element && event.target.matches('input, textarea'))) field()?.focus({ preventScroll: true });
  });
  useEffect(() => {
    const quit = new AbortController();
    const { signal } = quit;
    document.addEventListener('keydown', (event) => onKeyDown(event), { signal });
    // The press goes through to what it was on, and is not lost.
    document.addEventListener('pointerdown', ({ target }) => isInside(target) || menu.close(), { capture: true, signal });
    document.addEventListener('focusin', ({ target }) => isInside(target) || menu.close(), { signal });
    return () => quit.abort();
  }, []);
  return null;
}

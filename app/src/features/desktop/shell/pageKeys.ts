// Listens to the keys of the whole page. What each means is in shell/keymap.ts, and what it does comes from outside.
import { useEffect, useEffectEvent } from 'react';

import { actOf, type KeyAct } from './keymap';

/** Everything but what only the page itself can do. */
export type KeyActs = Readonly<Record<Exclude<KeyAct, 'press' | 'blur'>, () => void>>;

/** The button that goes on: "Next puzzle", "Go on", "Let me try". There is one at most beside the board. */
const theInkButton = () => document.querySelector<HTMLButtonElement>('#board .btn.ink:not(:disabled, [aria-disabled="true"])');

export function usePageKeys(acts: KeyActs, plays: () => boolean) {
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing) return;
    const at = event.target instanceof Element ? event.target : document.body;
    const act = actOf(event, {
      over: document.querySelector(':popover-open, dialog[open]') !== null,
      typing: at.matches('input:not([type=checkbox], [type=range]), textarea, select'),
      onButton: at.closest('button, a, input, summary, [role=slider], [role=gridcell]') !== null,
      onNothing: at === document.body || at === document.documentElement || at.matches('main, section'),
      plays: plays(),
    });
    if (act === null) return;
    if (act === 'press') {
      const button = theInkButton();
      if (!button) return;
      button.click();
    } else if (act === 'blur') (at as HTMLElement).blur();
    else acts[act]();
    event.preventDefault();
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onKeyDown(event);
    document.addEventListener('keydown', listen);
    return () => document.removeEventListener('keydown', listen);
  }, []);
}

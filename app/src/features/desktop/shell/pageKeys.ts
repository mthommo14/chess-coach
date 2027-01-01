// Listens to the keys of the whole page. What each means is in shell/keymap.ts, and what it does comes from outside.
import { useEffect, useEffectEvent } from 'react';

import { rubOut } from '../drive/actions';
import { canUndo, pressToast, toastNow } from '../toast';
import { back } from './boards/back';
import { menu } from './fold/menu';
import { actOf, isComposing, type KeyAct } from './keymap';

/** Everything but what only the page itself can do. */
export type KeyActs = Readonly<Record<Exclude<KeyAct, 'press' | 'pause' | 'blur' | 'undo' | 'write'>, () => void>>;

const usable = (button: string) => document.querySelector<HTMLButtonElement>(`.pill ${button}:not(:disabled, [aria-disabled="true"])`);
/** The button that goes on: "Next puzzle", "Back to the game", "Play again". There is one at most in the pill. */
const theInkButton = () => usable('.btn.ink:not(.to-ask, .to-board)');
/** The round one that plays and pauses, so that the key does what the button says. */
const theRoundButton = () => usable('.ib.main');

/** Takes back what was done last, while the page says so, or what was drawn last. False when there is neither. */
function undo(): boolean {
  if (!canUndo(toastNow())) return rubOut();
  pressToast();
  return true;
}

export const FIELDS = 'input:not([type=checkbox], [type=range]), textarea, select';

export function usePageKeys(acts: KeyActs) {
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || isComposing(event)) return;
    const at = event.target instanceof Element ? event.target : document.body;
    // A press on the move that is on the board does nothing, so the key means there what it means on the board.
    const there = at.matches('.ply[aria-current]');
    const act = actOf(event, {
      // One step back a letter looks for a board (boards/AllBoards.tsx), and only a new thread or the next one is still meant.
      over: menu.now() !== null || (back.now() !== null && !event.altKey) || document.querySelector(':popover-open, dialog[open]') !== null,
      typing: at.matches(FIELDS),
      empty: at.matches('textarea') && (at as HTMLTextAreaElement).value === '',
      onButton: !there && at.closest('button, a, input, summary, [role=slider]') !== null,
      onNothing: there || at === document.body || at === document.documentElement || at.matches('main, section, [role=gridcell], [role=img]'),
      plays: theRoundButton() !== null,
    });
    if (act === null || (act === 'undo' && !undo())) return;
    // The browser writes the letter where the cursor is after this.
    if (act === 'write') return acts.type();
    // A lesson that waits has only the round one to go on with, and a new thread the one on its page, unless another page lies over it.
    if (act === 'press') (theInkButton() ?? theRoundButton() ?? document.querySelector<HTMLElement>('[data-goes-on]:not(:disabled, [inert] *)'))?.click();
    else if (act === 'pause') theRoundButton()?.click();
    else if (act === 'blur') (at as HTMLElement).blur();
    else if (act !== 'undo') acts[act]();
    event.preventDefault();
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onKeyDown(event);
    document.addEventListener('keydown', listen);
    return () => document.removeEventListener('keydown', listen);
  }, []);
}

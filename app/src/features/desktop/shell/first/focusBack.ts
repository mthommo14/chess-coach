// A button that is busy cannot hold the keyboard. When what it did has failed, the keyboard is on nothing, and somebody
// would have to begin again at the top of the page. It goes to the field that has to be put right, with what is in it
// chosen, or else back to the button.
import { useEffect, useRef, type RefObject } from 'react';

import type { Trouble } from './visit';

/** On a phone the keyboard would come up over what is to be read. */
export const hasKeys = () => window.matchMedia('(hover: hover)').matches;

/** Gives what is to be called when something is pressed. */
export function useFocusBack(trouble: Trouble | null, field: RefObject<HTMLInputElement | null>): () => void {
  const pressed = useRef<Element | null>(null);
  useEffect(() => {
    const from = pressed.current;
    if (!trouble || !from) return;
    // Only once for each press: the page tries again by itself while the server is away.
    pressed.current = null;
    if (document.activeElement !== document.body || !hasKeys()) return;
    if (field.current) {
      field.current.focus();
      field.current.select();
    } else if (from instanceof HTMLElement) from.focus();
  }, [trouble, field]);
  return () => {
    pressed.current = document.activeElement;
  };
}

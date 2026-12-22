// Where the keyboard goes next when what had the focus is gone.
import { useLayoutEffect, type RefObject } from 'react';

/** Whether the last press came from a key or a screen reader; a mouse needs no focus moved for it. */
let byKey = false;
if (typeof document !== 'undefined') document.addEventListener('click', (event) => (byKey = event.detail === 0), true);

/** Puts the cursor in the chat's text box once the Coach screen is showing. */
export function focusComposer() {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const field = document.querySelector<HTMLTextAreaElement>('[data-testid="composer-input"]');
      field?.focus({ preventScroll: true });
      field?.setSelectionRange(field.value.length, field.value.length);
    }),
  );
}

/** The kind of thing that had the focus and is being replaced by another of its kind, as when a screen has loaded. */
let handedOn: string | null = null;

/** Passes the focus on from one element to the next that takes its place. */
export function useHandedOn(ref: RefObject<HTMLElement | null>, kind: string) {
  useLayoutEffect(() => {
    const element = ref.current;
    if (handedOn === kind) element?.focus({ preventScroll: true });
    return () => {
      if (element === null || document.activeElement !== element) return;
      handedOn = kind;
      queueMicrotask(() => (handedOn = null));
    };
  }, [ref, kind]);
}

/** The square of the board on show that takes the focus. */
export const boardSquare = () => document.querySelector<HTMLElement>('.screen:not([inert]) .board-grid [tabindex="0"]');

/** After a button that is about to be disabled or replaced: on to the board. */
export function focusBoard() {
  if (byKey) requestAnimationFrame(() => boardSquare()?.focus({ preventScroll: true }));
}

// The first two stops of the Tab key: past the threads, to where something is done. They show when they are reached.
import { useLayoutEffect, useRef, type MouseEvent } from 'react';

/** What somebody used last was a key, and not a mouse or a finger. */
let byKey = false;
if (typeof document !== 'undefined') {
  document.addEventListener('keydown', () => (byKey = true), { capture: true, passive: true });
  document.addEventListener('pointerdown', () => (byKey = false), { capture: true, passive: true });
}

export const lastWasKey = () => byKey;

/** The board is one stop: the square that was used last. */
const toSquare = () => document.querySelector<HTMLElement>('#board [data-square][tabindex="0"]');

/**
 * Where the focus goes when what had it is gone: to a square, for who plays with the keyboard, and to the whole board for
 * everybody else. There the arrow keys go along the moves, and there is no ring that would look like a mark.
 */
export function toBoard(): HTMLElement | null {
  if (byKey) return toSquare();
  const board = document.getElementById('board');
  board?.setAttribute('tabindex', '-1');
  return board;
}

/** Whoever was at a board, or at what is around it, is at the one that takes its place. */
export function useFocusKept(board: string) {
  const inside = useRef(false);
  useLayoutEffect(() => {
    if (inside.current && document.activeElement === document.body) toBoard()?.focus({ preventScroll: true });
  }, [board]);
  return { onFocus: () => void (inside.current = true), onBlur: () => void (inside.current = false) };
}

/** `onText` goes to the text box, and brings it first where its sheet was put away. */
export function Skips({ onText }: { readonly onText: () => void }) {
  const go = (there: () => void) => (event: MouseEvent) => {
    event.preventDefault();
    there();
  };
  return (
    <nav className="skips" aria-label="Skip">
      <a href="#text" onClick={go(onText)}>To the text box</a>
      <a href="#board" onClick={go(() => toSquare()?.focus())}>To the board</a>
    </nav>
  );
}

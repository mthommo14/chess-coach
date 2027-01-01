// The first two stops of the Tab key: past the threads, to where something is done. They show when they are reached.
import { useLayoutEffect, useRef, type MouseEvent } from 'react';

/** What somebody used last was a key, and not a mouse or a finger. */
let byKey = false;
/** They have gone from one thing to the next with Tab since then. Who has only pressed a letter was nowhere with it. */
let byTab = false;
if (typeof document !== 'undefined') {
  document.addEventListener('keydown', ({ key }) => {
    byKey = true;
    byTab ||= key === 'Tab';
  }, { capture: true, passive: true });
  document.addEventListener('pointerdown', () => (byKey = byTab = false), { capture: true, passive: true });
}

export const lastWasKey = () => byKey;

/** The board is one stop: the square that was used last. */
const toSquare = () => document.querySelector<HTMLElement>('#board [data-square][tabindex="0"]');

/** The whole board. There the arrow keys go along the moves, and there is no ring that would look like a mark. */
function toTable(): HTMLElement | null {
  const board = document.getElementById('board');
  board?.setAttribute('tabindex', '-1');
  return board;
}

/** Where the focus goes when what had it is gone: to a square, for who goes with Tab, and to the whole board for everybody else. */
export const toBoard = () => (byTab ? toSquare() : toTable());

/** The moves on the scoresheet, the tabs and the text box are made anew after a page, and are the same to who comes back. */
const nameOf = (one: Element) => one.getAttribute('aria-label') ?? one.textContent;

/**
 * Takes the focus back to what had it before. Whoever was nowhere is nowhere again, and that is at the whole board. After
 * a press nothing is looked for that is gone: the text box would bring the keyboard of a phone up.
 */
export function backTo(from: Element | null) {
  if (from === null || from === document.body) return toTable()?.focus({ preventScroll: true });
  const there = [from, ...(from.isConnected || !byKey ? [] : document.getElementsByTagName(from.tagName))].find(
    // A square that was pressed with the mouse had no ring, and a key would give it one.
    (one) => one.isConnected && nameOf(one) === nameOf(from) && !one.closest('[inert]') && (byTab || !one.closest('[data-square]')),
  );
  ((there as HTMLElement | undefined) ?? toBoard())?.focus({ preventScroll: true });
}

/** Whoever was at a board, or at what is around it, is at the one that takes its place. */
export function useFocusKept(board: string) {
  const inside = useRef(false);
  useLayoutEffect(() => {
    if (inside.current && document.activeElement === document.body) toBoard()?.focus({ preventScroll: true });
  }, [board]);
  return { onFocus: () => void (inside.current = true), onBlur: () => void (inside.current = false) };
}

/** `onText` goes to the text box, and brings it first where its sheet was put away. `board` is false while something lies over that. */
export function Skips({ onText, board }: { readonly onText: () => void; readonly board: boolean }) {
  const go = (there: () => void) => (event: MouseEvent) => {
    event.preventDefault();
    there();
  };
  return (
    <nav className="skips" aria-label="Skip">
      <a href="#text" onClick={go(onText)}>To the text box</a>
      {board ? <a href="#board" onClick={go(() => toSquare()?.focus())}>To the board</a> : null}
    </nav>
  );
}

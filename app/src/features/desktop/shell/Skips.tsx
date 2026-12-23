// The first two stops of the Tab key: past the threads, to where something is done. They show when they are reached.
import type { MouseEvent } from 'react';

const toText = () => document.querySelector<HTMLElement>('.type textarea');
/** The board is one stop: the square that was used last. */
const toSquare = () => document.querySelector<HTMLElement>('#board [data-square][tabindex="0"]');

/** Where the focus goes when what had it is gone. A finger has no use for a square of its own, and the ring around it would look like a mark. */
export function toBoard(): HTMLElement | null {
  if (!window.matchMedia('(pointer: coarse)').matches) return toSquare();
  const board = document.getElementById('board');
  board?.setAttribute('tabindex', '-1');
  return board;
}

export function Skips() {
  const go = (to: () => HTMLElement | null) => (event: MouseEvent) => {
    event.preventDefault();
    to()?.focus();
  };
  return (
    <nav className="skips" aria-label="Skip">
      <a href="#text" onClick={go(toText)}>To the text box</a>
      <a href="#board" onClick={go(toSquare)}>To the board</a>
    </nav>
  );
}

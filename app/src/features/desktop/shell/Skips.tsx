// The first two stops of the Tab key: past the threads, to where something is done. They show when they are reached.
import type { MouseEvent } from 'react';

const toText = () => document.querySelector<HTMLElement>('.type textarea');
/** The board is one stop: the square that was used last. */
export const toBoard = () => document.querySelector<HTMLElement>('#board [data-square][tabindex="0"]');

export function Skips() {
  const go = (to: () => HTMLElement | null) => (event: MouseEvent) => {
    event.preventDefault();
    to()?.focus();
  };
  return (
    <nav className="skips" aria-label="Skip">
      <a href="#text" onClick={go(toText)}>To the text box</a>
      <a href="#board" onClick={go(toBoard)}>To the board</a>
    </nav>
  );
}

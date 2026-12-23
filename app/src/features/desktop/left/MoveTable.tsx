import { useLayoutEffect, useRef, type KeyboardEvent } from 'react';

import type { Grade } from '../reviewModel';
import { GRADE_SYMBOL } from '../reviewModel';
import { turnOf } from '../store/model';

export interface TableMove {
  readonly san: string;
  readonly current?: boolean;
  /** Not played yet. */
  readonly muted?: boolean;
  readonly grade?: Grade | null;
  readonly onPick: () => void;
}

/** Brings the move on the board into view, where the pane scrolls by itself. On a short phone that would push the board away. */
export function showCurrentMove(pane: HTMLElement) {
  if (pane.scrollHeight > pane.clientHeight) pane.querySelector('.movelist [aria-current]')?.scrollIntoView({ block: 'nearest' });
}

/** Moves in numbered rows, White's and then Black's. Each is a way to its position. */
export function MoveTable({ start, moves }: { /** The position before the first move: it says whose that is and its number. */ readonly start: string; readonly moves: readonly TableMove[] }) {
  const offset = turnOf(start) === 'black' ? 1 : 0;
  const number = Number(start.split(' ')[5]) || 1;
  const list = useRef<HTMLDivElement>(null);
  const at = moves.findIndex((move) => move.current);
  useLayoutEffect(() => {
    const pane = list.current?.closest('section');
    if (pane) showCurrentMove(pane);
  }, [at]);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const buttons = [...list.current!.querySelectorAll('button')];
    const from = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const to = { ArrowLeft: from - 1, ArrowRight: from + 1, ArrowUp: from - 2, ArrowDown: from + 2, Home: 0, End: buttons.length - 1 }[event.key];
    if (from === -1 || to === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    buttons[to]?.focus();
    buttons[to]?.click();
  };
  const cell = (index: number) => {
    const move = moves[index];
    if (!move) return <span />;
    const symbol = move.grade ? GRADE_SYMBOL[move.grade] : null;
    return (
      <button type="button" className={move.muted ? 'muted' : undefined} aria-current={move.current ? 'step' : undefined} tabIndex={move.current || (at === -1 && index === 0) ? 0 : -1} onClick={move.onPick}>
        {move.san}
        {symbol && move.grade ? <em className={move.grade}>{symbol}</em> : null}
      </button>
    );
  };
  return (
    <div ref={list} className="movelist" role="list" aria-label="Moves" onKeyDown={onKeyDown}>
      {Array.from({ length: Math.ceil((moves.length + offset) / 2) }, (_, row) => (
        <div key={row} role="listitem">
          <small>{number + row}.</small>
          {row === 0 && offset ? <span className="muted">…</span> : cell(row * 2 - offset)}
          {cell(row * 2 + 1 - offset)}
        </div>
      ))}
    </div>
  );
}

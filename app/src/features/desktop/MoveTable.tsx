import { useLayoutEffect, useRef, type KeyboardEvent } from 'react';

import { plyName } from './format';
import { GradeMark } from './GradeMark';
import { gradeName, type Grade } from './reviewModel';

export interface ListedMove {
  readonly ply: number;
  readonly san: string;
  /** How good it was, when that is known. */
  readonly grade: Grade | null;
  /** Worth its mark in the list. */
  readonly marked: boolean;
  /** The time it took, as it is written. */
  readonly spent: string | null;
}

/** Every move of a game in numbered rows, the one on the board in view. */
export function GameMoves({ moves, ply, onSeek, children }: {
  readonly moves: readonly ListedMove[];
  readonly ply: number;
  readonly onSeek: (ply: number) => void;
  /** Goes in the row over the list. */
  readonly children?: React.ReactNode;
}) {
  const list = useRef<HTMLDivElement>(null);
  // Centred when it would be out of sight, left alone otherwise. The focus goes with it while it is in the list.
  useLayoutEffect(() => {
    const box = list.current;
    if (!box) return;
    const on = box.querySelector<HTMLElement>('[aria-current]');
    if (!on) {
      box.scrollTop = 0;
      return;
    }
    const unit = on.offsetHeight;
    const shown = Math.max(1, Math.round(box.clientHeight / unit));
    const row = Math.ceil(ply / 2) - 1;
    const first = Math.round(box.scrollTop / unit);
    if (row < first || row >= first + shown) box.scrollTop = (row - Math.floor(shown / 2)) * unit;
    if (box.contains(document.activeElement)) on.focus({ preventScroll: true });
  }, [ply]);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const to = { ArrowLeft: ply - 1, ArrowRight: ply + 1, ArrowUp: ply - 2, ArrowDown: ply + 2, Home: 1, End: moves.length }[event.key];
    if (to === undefined || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    event.stopPropagation();
    if (to >= 1 && to <= moves.length) onSeek(to);
  };
  const rows = Math.ceil(moves.length / 2);
  return (
    <>
      <div className="list-head between">
        <small>Moves</small>
        <span className="row">
          <small>{`${Math.ceil(ply / 2)} of ${rows}`}</small>
          {children}
        </span>
      </div>
      <div className="moves-room">
        <div className="moves" ref={list} aria-label="Moves" role="list" onKeyDown={onKeyDown}>
          {Array.from({ length: rows }, (_, row) => (
            <div key={row} className="pair" role="listitem">
              <small>{row + 1}.</small>
              {[0, 1].map((half) => {
                const move = moves[row * 2 + half];
                if (!move) return <span key={half} />;
                const on = move.ply === ply;
                return (
                  <button
                    key={half}
                    type="button"
                    className={move.grade && move.marked ? move.grade : undefined}
                    aria-label={`${plyName(move.ply, move.san)}${move.grade ? `, ${gradeName(move.grade).toLowerCase()}` : ''}`}
                    aria-current={on ? 'step' : undefined}
                    // One stop for the Tab key; the arrow keys move inside the list.
                    tabIndex={on || (ply === 0 && move.ply === 1) ? 0 : -1}
                    onClick={() => onSeek(move.ply)}
                  >
                    {move.san}
                    {move.grade && move.marked ? <GradeMark grade={move.grade} /> : null}
                    {move.spent === null ? null : <small>{move.spent}</small>}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

/** The moves of a line played out here, in numbered rows. Each one is a way back to its position. */
export function MoveTable(props: {
  /** The position before the first move: it says whose move that is and its number. */
  readonly start: string;
  readonly sans: readonly string[];
  readonly shown: number;
  readonly onPick: (index: number) => void;
}) {
  const { sans, shown } = props;
  const [, turn, , , , number] = props.start.split(' ');
  const offset = turn === 'b' ? 1 : 0;
  const first = Number(number) || 1;
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    list.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
  }, [shown, sans.length]);
  const cell = (index: number) =>
    sans[index] === undefined ? (
      <span />
    ) : (
      <button type="button" aria-current={shown === index + 1 ? 'step' : undefined} onClick={() => props.onPick(index + 1)}>
        {sans[index]}
      </button>
    );
  return (
    <div ref={list} className="moves-list" role="list" aria-label="Moves">
      {Array.from({ length: Math.ceil((sans.length + offset) / 2) }, (_, row) => (
        <div key={row} className="pair" role="listitem">
          <small>{first + row}.</small>
          {row === 0 && offset ? <span className="muted">…</span> : cell(row * 2 - offset)}
          {cell(row * 2 + 1 - offset)}
        </div>
      ))}
    </div>
  );
}

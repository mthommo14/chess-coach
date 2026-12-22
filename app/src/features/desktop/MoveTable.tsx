import { useEffect, useRef } from 'react';

/** The moves of a line in numbered rows. With `onPick` each one is a way back to its position. */
export function MoveTable(props: {
  /** The position before the first move: it says whose move that is and its number. */
  readonly start: string;
  readonly sans: readonly string[];
  readonly shown?: number;
  /** How many moves there will be: the ones still to come are empty places. */
  readonly places?: number;
  /** Moves to mark, by their place in the line. */
  readonly marked?: ReadonlySet<number>;
  readonly onPick?: (index: number) => void;
}) {
  const { sans, shown, onPick, places = props.sans.length } = props;
  const [, turn, , , , number] = props.start.split(' ');
  const offset = turn === 'b' ? 1 : 0;
  const first = Number(number) || 1;
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector('[aria-current], [data-last]')?.scrollIntoView({ block: 'nearest' });
  }, [shown, sans.length]);
  const cell = (index: number) => {
    const san = sans[index];
    if (san === undefined) return index < places ? <span className="move-cell"><i className={`move-place${index === sans.length ? ' move-place-now' : ''}`} /></span> : <span />;
    if (!onPick) return <b className={`move-cell${props.marked?.has(index) ? ' move-marked' : ''}`} data-last={index === sans.length - 1 || undefined}>{san}</b>;
    return (
      <button type="button" aria-current={shown === index + 1 ? 'step' : undefined} onClick={() => onPick(index + 1)}>
        <b>{san}</b>
      </button>
    );
  };
  return (
    <div ref={list} className="move-table" role="list" aria-label="Moves">
      {Array.from({ length: Math.ceil((places + offset) / 2) }, (_, row) => (
        <div key={row} className="move-row" role="listitem">
          <small>{first + row}.</small>
          {row === 0 && offset ? <span className="move-cell muted">…</span> : cell(row * 2 - offset)}
          {cell(row * 2 + 1 - offset)}
        </div>
      ))}
    </div>
  );
}

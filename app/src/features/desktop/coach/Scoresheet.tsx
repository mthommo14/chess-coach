// The whole game in two columns: in place of the talk, or beside it when the sheet is wide. It opens at the move on the
// board and stays with it.
import { useLayoutEffect, useRef, type ReactNode } from 'react';

import { GRADE_SYMBOL, type Grade } from '../reviewModel';
import type { Line } from '../store/model';
import { San, useStops } from '../ui';
import { rowsOf, type Branch, type Cell } from './sheetRows';

export function Scoresheet({ line, at, branch, grades, onGo, onTried }: {
  readonly line: Pick<Line, 'start' | 'moves'>;
  /** How many moves of the line are on the board, or of the branch when there is one. */
  readonly at: number;
  readonly branch: Branch | null;
  /** What the review called the moves worth a sign, by their place. */
  readonly grades: Readonly<Record<number, Grade>>;
  readonly onGo: (ply: number) => void;
  readonly onTried: (ply: number) => void;
}) {
  const list = useRef<HTMLOListElement>(null);
  const opened = useRef(false);
  const rows = rowsOf(line, branch);
  const buttons = rows.flatMap((row) => (row.kind === 'pair' ? [row.white, row.black].flatMap((cell) => (cell ? [`${cell.ply}`] : [])) : row.moves.map((move) => `tried ${move.ply}`)));
  // At the start of a branch the board shows the move it left from.
  const shown = !branch ? `${at}` : at === 0 ? `${branch.from}` : `tried ${at}`;
  const { list: keys, stop } = useStops(buttons.length, buttons.indexOf(shown));
  useLayoutEffect(() => {
    list.current?.querySelector('[aria-current]')?.scrollIntoView({ block: opened.current ? 'nearest' : 'center' });
    opened.current = true;
  }, [shown]);
  const move = (cell: Cell | null, tried = false, number = ''): ReactNode => {
    if (!cell) return <span />;
    const grade = tried ? undefined : grades[cell.ply];
    const symbol = grade && GRADE_SYMBOL[grade];
    const name = tried ? `tried ${cell.ply}` : `${cell.ply}`;
    return (
      <San
        key={name}
        san={cell.san}
        number={number}
        className={`ply${name === shown ? ' on' : ''}`}
        current={name === shown}
        stop={stop(buttons.indexOf(name))}
        onPress={() => (tried ? onTried : onGo)(cell.ply)}
      >
        {symbol ? <em className={grade}>{symbol}</em> : null}
      </San>
    );
  };
  if (rows.length === 0) return <p className="moves aside">No moves yet.</p>;
  return (
    <ol ref={list} className="moves" aria-label="Moves" {...keys}>
      {rows.map((row) =>
        row.kind === 'pair' ? (
          <li key={row.number}>
            <span className="num">{row.number}</span>
            {move(row.white)}
            {move(row.black)}
          </li>
        ) : (
          <li key="tried" className="branch">
            {row.moves.map((one) => move(one, true, one.number))}
          </li>
        ),
      )}
    </ol>
  );
}

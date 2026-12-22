// The screens that offer something to open: a wide list beside a dock that makes a new one.
import type { ReactNode } from 'react';

import type { Color } from '@/api/types';
import { squareToCell } from '@/features/board/geometry';
import { placementFromFen } from '@/features/board/pieces';

import { DockHead, useDesk } from './ui';

export function Catalog(props: {
  readonly title: string;
  readonly detail?: ReactNode;
  readonly children: ReactNode;
  readonly dockTitle: string;
  readonly dock: ReactNode;
}) {
  const at = useDesk();
  return (
    <div className="work" style={{ height: at.height }}>
      <section className="page" aria-label={props.title}>
        <div className="catalog">
          <header className="header">
            <h1 tabIndex={-1}>{props.title}</h1>
            {props.detail ? <small className="push">{props.detail}</small> : null}
          </header>
          {props.children}
        </div>
      </section>
      <section className="dock" aria-label={props.dockTitle} tabIndex={-1}>
        <DockHead title={props.dockTitle} level={2} />
        {props.dock}
      </section>
    </div>
  );
}

/** The 32 dark squares of a board 8 wide, one move-to and square each. */
const DARK_SQUARES = Array.from({ length: 32 }, (_, index) => {
  const row = Math.floor(index / 4);
  return `M${(index % 4) * 2 + (row % 2 === 0 ? 1 : 0)} ${row}h1v1h-1z`;
}).join('');

/** A small still board, as wide as its place. Without a position it is an empty board of the same size. */
export function Diagram(props: {
  readonly fen?: string | null;
  readonly orientation?: Color | null;
  readonly lastMove?: { readonly from: string; readonly to: string } | null;
}) {
  const orientation = props.orientation ?? 'white';
  const place = (square: string) => {
    const { col, row } = squareToCell(square, orientation);
    return { x: col, y: row };
  };
  return (
    <svg className="diagram" viewBox="0 0 8 8" aria-hidden>
      <path d={DARK_SQUARES} />
      {props.lastMove ? [props.lastMove.from, props.lastMove.to].map((square) => <rect key={square} {...place(square)} width={1} height={1} />) : null}
      <g>
        {props.fen
          ? placementFromFen(props.fen).map(({ code, square }) => {
              const { x, y } = place(square);
              return <use key={square} href={`#cc-${code}`} x={x + 0.02} y={y + 0.02} width={0.96} height={0.96} />;
            })
          : null}
      </g>
    </svg>
  );
}

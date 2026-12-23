// The still parts of the board: its letters and numbers, the arrows over it, and the squares as a screen reader has them.
import type { BoardArrow, Color } from '@/api/types';
import { cellToSquare, FILES, isLightSquare } from '@/features/board/geometry';
import type { PieceCode } from '@/features/board/pieceSvgs';

import { ARROW_WIDTH, arrowShape } from './arrows';
import { pieceName } from './pieces';

const INDEXES = [0, 1, 2, 3, 4, 5, 6, 7];
const TONES = { good: 'var(--arrow-good)', bad: 'var(--arrow-bad)', neutral: 'var(--arrow)' } as const;

export function Coordinates({ orientation }: { readonly orientation: Color }) {
  return INDEXES.map((index) => {
    const rank = cellToSquare(0, index, orientation)!;
    const file = cellToSquare(index, 7, orientation)!;
    return (
      <span key={index}>
        <b className={isLightSquare(rank) ? 'on-light' : 'on-dark'} style={{ top: `${index * 12.5}%`, left: 0 }}>
          {rank[1]}
        </b>
        <b className={`file ${isLightSquare(file) ? 'on-light' : 'on-dark'}`} style={{ bottom: 0, right: `${(7 - index) * 12.5}%` }}>
          {FILES[file.charCodeAt(0) - 97]}
        </b>
      </span>
    );
  });
}

export function Arrows({ arrows, orientation, cell }: { readonly arrows: readonly BoardArrow[]; readonly orientation: Color; readonly cell: number }) {
  if (arrows.length === 0) return null;
  return (
    <svg className="board-arrows" viewBox="0 0 8 8" aria-hidden>
      {arrows.map((arrow) => {
        const shape = arrowShape(arrow.from, arrow.to, orientation);
        if (!shape) return null;
        const colour = TONES[arrow.tone];
        return (
          <g key={`${arrow.from}${arrow.to}${arrow.tone}`} strokeLinejoin="round" strokeLinecap="round">
            {/* A thin light edge keeps two that cross, or one over a dark piece, apart. */}
            <g stroke="#fff" fill="none">
              <path d={shape.shaft} strokeWidth={ARROW_WIDTH + 2 / cell} />
              <path d={shape.head} strokeWidth={2 / cell} />
            </g>
            <path d={shape.shaft} stroke={colour} strokeWidth={ARROW_WIDTH} fill="none" />
            <path d={shape.head} fill={colour} />
          </g>
        );
      })}
    </svg>
  );
}

export function SquareGrid(props: {
  readonly orientation: Color;
  readonly label: string;
  readonly readOnly: boolean;
  readonly pieces: ReadonlyMap<string, PieceCode>;
  readonly selected: string | null;
  readonly targets: readonly string[];
  readonly check: string | null;
  /** The one square the Tab key stops at. */
  readonly stop: string;
}) {
  return (
    <div className="board-grid" role="grid" aria-label={props.label} aria-readonly={props.readOnly}>
      {INDEXES.map((row) => (
        <div key={row} role="row">
          {INDEXES.map((col) => {
            const square = cellToSquare(col, row, props.orientation)!;
            const code = props.pieces.get(square);
            const selected = square === props.selected;
            const name = [square, code ? pieceName(code) : 'empty', selected && 'selected', props.targets.includes(square) && 'legal move', square === props.check && 'in check'];
            return <div key={square} role="gridcell" data-square={square} tabIndex={square === props.stop ? 0 : -1} aria-label={name.filter(Boolean).join(', ')} aria-selected={selected} />;
          })}
        </div>
      ))}
    </div>
  );
}

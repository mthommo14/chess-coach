// The still parts of the board: its letters and numbers, the arrows over it, and the squares as a screen reader has them.
import type { Color } from '@/api/types';
import { cellToSquare, isLightSquare } from '@/features/board/geometry';
import type { PieceCode } from '@/features/board/pieceSvgs';

import { arrowShape } from './arrows';
import type { Stroke } from './hand';
import type { Pointed } from './overlay';
import { pieceName } from './pieces';

const INDEXES = [0, 1, 2, 3, 4, 5, 6, 7];
const shade = (square: string) => (isLightSquare(square) ? 'on-l' : 'on-d');

export function Coordinates({ orientation, held }: { readonly orientation: Color; /** The square of a piece that is picked up: it is dark, whatever it was. */ readonly held?: string | null }) {
  const on = (square: string) => (square === held ? 'on-d' : shade(square));
  return INDEXES.map((index) => {
    const rank = cellToSquare(0, index, orientation)!;
    const file = cellToSquare(index, 7, orientation)!;
    return (
      <span key={index}>
        <b className={`rank ${on(rank)}`} style={{ top: `${index * 12.5}%` }}>
          {rank[1]}
        </b>
        <b className={`file ${on(file)}`} style={{ left: `${index * 12.5}%` }}>
          {file[0]}
        </b>
      </span>
    );
  });
}

/** The coach's arrows: solid, with a filled head, and grown from the piece. One that warns is dashed, so it differs by shape as well. */
export function Arrows({ arrows, orientation }: { readonly arrows: readonly Pointed[]; readonly orientation: Color }) {
  if (arrows.length === 0) return null;
  return (
    <svg className="over" viewBox="0 0 8 8" aria-hidden>
      {arrows.map(({ from, to, tone, quiet }) => {
        const shape = arrowShape(from, to, orientation);
        return shape ? (
          <g key={`${from}${to}${tone}`} className={`arrow ${tone}${quiet ? ' at-once' : ''}`} style={{ transformOrigin: `${shape.tail.x}px ${shape.tail.y}px` }}>
            {/* A light edge keeps it apart from dark squares, from pieces and from an arrow it crosses. */}
            <path className="case" d={shape.shaft} />
            <path className="case tip" d={shape.head} />
            <path className="shaft" d={shape.shaft} />
            <path className="head" d={shape.head} />
          </g>
        ) : null;
      })}
    </svg>
  );
}

/** What the player draws: a thinner line with an open head, as from a pen, and a ring on a square. */
export function Strokes({ strokes, live, orientation }: { readonly strokes: readonly Stroke[]; /** The one that is being drawn. */ readonly live: Stroke | null; readonly orientation: Color }) {
  if (strokes.length === 0 && !live) return null;
  const one = ({ from, to, tone }: Stroke, className = '') => {
    const shape = arrowShape(from, to, orientation);
    const col = orientation === 'white' ? from.charCodeAt(0) - 97 : 104 - from.charCodeAt(0);
    const row = orientation === 'white' ? 8 - Number(from[1]) : Number(from[1]) - 1;
    const lines = shape ? [shape.line, shape.barbs] : [];
    return (
      <g key={`${from}${to}${className}`} className={`stroke ${tone}${className}`}>
        {shape ? null : <circle className="case" cx={col + 0.5} cy={row + 0.5} r={0.43} />}
        {lines.map((line) => (
          <path key={line} className="case" d={line} />
        ))}
        {shape ? null : <circle cx={col + 0.5} cy={row + 0.5} r={0.43} />}
        {lines.map((line) => (
          <path key={line} d={line} />
        ))}
      </g>
    );
  };
  return (
    <svg className="over" viewBox="0 0 8 8" aria-hidden>
      {strokes.filter((stroke) => stroke.from !== live?.from || stroke.to !== live.to).map((stroke) => one(stroke))}
      {live ? one(live, ' live') : null}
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
  /** What else can be done on it. */
  readonly about?: string;
}) {
  return (
    <div className="grid" role="grid" aria-label={props.label} aria-readonly={props.readOnly} aria-description={props.about}>
      {INDEXES.map((row) => (
        <div key={row} role="row">
          {INDEXES.map((col) => {
            const square = cellToSquare(col, row, props.orientation)!;
            const code = props.pieces.get(square);
            const selected = square === props.selected;
            const name = [square, code ? pieceName(code) : 'empty', selected && 'picked up', props.targets.includes(square) && 'can go here', square === props.check && 'in check'];
            // By its place, so that the focus stays on the board when it is turned.
            return <div key={col} role="gridcell" data-square={square} tabIndex={square === props.stop ? 0 : -1} aria-label={name.filter(Boolean).join(', ')} aria-selected={selected} />;
          })}
        </div>
      ))}
    </div>
  );
}

// A position as a chess book prints it: dark squares hatched in the ink of the thread's boards, and the player's own pieces.
// It stands in the coach's words, and a press lets it fly to the board, where it turns into it (fly.ts).
import { memo } from 'react';

import { squareToCell } from '@/features/board/geometry';

import { useAppearance } from '../appearance';
import { arrowShape } from '../board/arrows';
import { pieceUrl } from '../board/pieces';
import { piecesOf } from '../Mini';
import { HATCHED, type Printed } from './printed';

/** A whole square, filled under the hatching, so that it can be told on light and on dark ones. */
const box = (square: string, flip: boolean) => {
  const { col, row } = squareToCell(square, flip ? 'black' : 'white');
  return `M${col} ${row}h1v1h-1z`;
};

function isDark(square: string): boolean {
  const { col, row } = squareToCell(square, 'white');
  return (col + row) % 2 === 1;
}

export const Diagram = memo(function Diagram({ of: { fen, flip, last, arrows, squares } }: { readonly of: Printed }) {
  const { pieces } = useAppearance();
  const turn = (at: number) => (flip ? 7 - at : at);
  return (
    <svg className="diagram" viewBox="0 0 8 8" aria-hidden>
      <g className="print">
        <path className="print-paper" d="M0 0h8v8H0z" />
        {squares.length > 0 ? <path className="print-mark" d={squares.map((square) => box(square, flip)).join('')} /> : null}
        {last ? [last.from, last.to].map((square) => <path key={square} className={isDark(square) ? 'print-mark last on-dark' : 'print-mark last'} d={box(square, flip)} />) : null}
        <path className="print-ink" d={HATCHED} />
      </g>
      <g className="men">
        {piecesOf(fen).map((one) => (
          <image key={`${one.file}${one.row}`} href={pieceUrl(pieces, one.code)} x={turn(one.file)} y={turn(one.row)} width="1" height="1" />
        ))}
        {arrows.map(({ from, to, tone }) => {
          const shape = arrowShape(from, to, flip ? 'black' : 'white');
          return shape ? (
            <g key={`${from}${to}`} className={`print-arrow ${tone}`}>
              <path d={shape.shaft} />
              <path className="arrow-tip" d={shape.head} />
            </g>
          ) : null;
        })}
      </g>
    </svg>
  );
});

// The front edge of the board, with its letters, and the numbers of the ranks at its left.
import type { Color } from '@/api/types';
import { cellToSquare } from '@/features/board/geometry';

const INDEXES = [0, 1, 2, 3, 4, 5, 6, 7];

export const Edge = ({ orientation }: { readonly orientation: Color }) => (
  <div className="edge" aria-hidden>
    <span className="files">
      {INDEXES.map((index) => (
        <i key={index}>{cellToSquare(index, 7, orientation)![0]}</i>
      ))}
    </span>
  </div>
);

export const Ranks = ({ orientation }: { readonly orientation: Color }) => (
  <span className="ranks" aria-hidden>
    {INDEXES.map((index) => (
      <i key={index}>{cellToSquare(0, index, orientation)![1]}</i>
    ))}
  </span>
);

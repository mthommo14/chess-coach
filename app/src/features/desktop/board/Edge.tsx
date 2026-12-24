// The front edge of the board, with its letters, and laid into it how the two sides stand: as much of it is white as White
// has of the position, always from the left, with a red mark in the middle. What it means is said in words to whoever rests
// on it or comes to it with the keyboard.
import { useState } from 'react';

import type { Color } from '@/api/types';
import { cellToSquare } from '@/features/board/geometry';

import { barPercent, evaluationNumber, evaluationWords } from '../format';

const INDEXES = [0, 1, 2, 3, 4, 5, 6, 7];

export function Edge({ cp, orientation, hidden, numbers }: {
  /** White's evaluation; null until there is one. */
  readonly cp: number | null;
  readonly orientation: Color;
  /** It is kept from the player, or not wanted. */
  readonly hidden: boolean;
  /** Whether this player reads numbers. */
  readonly numbers: boolean;
}) {
  // While Stockfish looks at a new position the bar stays where it was.
  const [last, setLast] = useState(cp);
  if (cp !== null && cp !== last) setLast(cp);
  const known = cp ?? last;
  const says = cp === null ? 'Stockfish is looking' : `Stockfish: ${evaluationWords(cp)}${numbers ? `, ${evaluationNumber(cp)}` : ''}`;
  return (
    <div className={`edge${hidden ? '' : ' weighed'}`} role={hidden ? undefined : 'img'} tabIndex={hidden ? undefined : 0} aria-label={hidden ? undefined : says} data-tip={hidden ? undefined : says}>
      <span className="weigh" aria-hidden>
        <i style={{ transform: `scaleX(${(known === null ? 50 : barPercent(known)) / 100})` }} />
      </span>
      <span className="files" aria-hidden>
        {INDEXES.map((index) => (
          <i key={index}>{cellToSquare(index, 7, orientation)![0]}</i>
        ))}
      </span>
    </div>
  );
}

/** The numbers of the ranks, at the left of the board. */
export const Ranks = ({ orientation }: { readonly orientation: Color }) => (
  <span className="ranks" aria-hidden>
    {INDEXES.map((index) => (
      <i key={index}>{cellToSquare(0, index, orientation)![1]}</i>
    ))}
  </span>
);

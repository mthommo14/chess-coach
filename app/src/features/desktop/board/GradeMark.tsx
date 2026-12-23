import type { ReactNode } from 'react';

import { Icon } from '../Icon';
import type { Grade } from '../reviewModel';

/** A king: standing when it got away with it, lying down when it is the player's own. */
const KING = (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden>
    <path fill="currentColor" d="M11 2h2v2h3v2h-3v3q9-1 5 8v4H6v-4Q2 8 11 9V6H8V4h3z" />
  </svg>
);

const SYMBOL: Record<Grade, ReactNode> = {
  brilliant: '!!',
  best: <Icon name="check-check" />,
  excellent: '!',
  good: <Icon name="check" />,
  book: <Icon name="book-open" />,
  inaccuracy: '?!',
  mistake: '?',
  blunder: '??',
  missed_mate: KING,
  allowed_mate: KING,
};

/** A grade's symbol on a disc of its colour. The grade is always named in words or a label beside it. */
export function GradeMark({ grade }: { readonly grade: Grade }) {
  return (
    <span className={`grade ${grade}`} aria-hidden>
      {SYMBOL[grade]}
    </span>
  );
}

import type { ReactNode } from 'react';

import type { Grade } from './reviewModel';

const EXCLAMATION = 'M10.25 4H13.75L13.25 14H10.75ZM10.25 18A1.75 1.75 0 1 1 13.75 18A1.75 1.75 0 1 1 10.25 18Z';
const QUESTION =
  'M7.5 8.5C7.5 5.5 9.5 4 12.25 4C15 4 16.75 5.6 16.75 8.1C16.75 11.7 13.4 11.3 13.4 14H10.6C10.6 10.1 13.8 10.3 13.8 8.2Q13.8 6.6 12.1 6.6Q10.4 6.6 10.4 8.5ZM10.25 18A1.75 1.75 0 1 1 13.75 18A1.75 1.75 0 1 1 10.25 18Z';

const sign = (d: string, x = 0) => <path fill="currentColor" fillRule="evenodd" transform={`translate(${x} 0)`} d={d} />;
const line = (d: string) => <path fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" strokeLinejoin="round" d={d} />;

/** A king: standing when it got away with it, lying down when it is the player's own. */
const KING = 'M10.75 2H13.25V4H15.5V6.5H13.25V9.2C16.5 9.3 20 10.6 20 13.6C20 15.6 18.6 17 17.5 18.2V21.5H6.5V18.2C5.4 17 4 15.6 4 13.6C4 10.6 7.5 9.3 10.75 9.2V6.5H8.5V4H10.75Z';

const SYMBOL: Record<Grade, ReactNode> = {
  brilliant: <>{sign(EXCLAMATION, -3.5)}{sign(EXCLAMATION, 3.5)}</>,
  best: line('M2.5 12L7 16.5L16 6.5M12 15L14 17L22 8'),
  excellent: sign(EXCLAMATION),
  good: line('M4 12L10 18L20 6'),
  book: line('M3 5Q8 4 12 7Q16 4 21 5V18Q16 17 12 20Q8 17 3 18ZM12 7V20'),
  inaccuracy: <>{sign(QUESTION, -3)}{sign(EXCLAMATION, 5)}</>,
  mistake: sign(QUESTION),
  blunder: <>{sign(QUESTION, -5.5)}{sign(QUESTION, 5.5)}</>,
  missed_mate: sign(KING),
  allowed_mate: <g transform="rotate(90 12 12)">{sign(KING)}</g>,
};

/** A grade's symbol on a disc of its colour. The grade is always named in words or a label beside it. */
export function GradeMark({ grade }: { readonly grade: Grade }) {
  return (
    <span className={`grade grade-${grade}`} aria-hidden>
      <svg viewBox="0 0 24 24">{SYMBOL[grade]}</svg>
    </span>
  );
}

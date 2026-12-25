import type { Grade } from '../reviewModel';

type Badge = 'brilliant' | 'good' | 'book' | 'inaccuracy' | 'mistake' | 'blunder' | 'not-it';

/** What a move on the board is marked with: its grade, or that it is not the answer and nobody can say what it does. */
export type Marked = Grade | 'not-it';

/** The ten grades as six badges: the finer words are in the talk. */
export const BADGE: Record<Marked, Badge> = {
  brilliant: 'brilliant',
  best: 'good',
  excellent: 'good',
  good: 'good',
  book: 'book',
  inaccuracy: 'inaccuracy',
  mistake: 'mistake',
  blunder: 'blunder',
  missed_mate: 'mistake',
  allowed_mate: 'blunder',
  'not-it': 'not-it',
};
/** What stands on each, 20 wide and high: a sign, or lines where there is none for it. */
export const ON_BADGE: Record<Badge, { readonly sign: string } | { readonly lines: string }> = {
  brilliant: { sign: '!!' },
  good: { lines: 'M5.5 10.5l3 3 6-6.5' },
  book: { lines: 'M10 6.7v7.8M10 6.7Q7.6 5.3 4.8 5.5v7.6q3-.1 5.2 1.4 2.2-1.5 5.2-1.4V5.5Q12.4 5.3 10 6.7Z' },
  inaccuracy: { sign: '?!' },
  mistake: { sign: '?' },
  blunder: { sign: '??' },
  'not-it': { lines: 'M6.5 6.5l7 7M13.5 6.5l-7 7' },
};

/** A grade as a round badge: a sign on its colour, so it is told by shape as well. It is always named in words beside it. */
export const GradeMark = ({ grade }: { readonly grade: Marked }) => <Mark badge={BADGE[grade]} />;

/** On a move that was not the answer, until its piece has gone back. */
export const WrongMark = () => <Mark badge="not-it" />;

function Mark({ badge }: { readonly badge: Badge }) {
  const on = ON_BADGE[badge];
  return (
    <span className={`badge ${badge}`} aria-hidden>
      <svg viewBox="0 0 20 20">
        {'lines' in on ? (
          <path d={on.lines} />
        ) : (
          <text x="10" y="14" textAnchor="middle">
            {on.sign}
          </text>
        )}
      </svg>
    </span>
  );
}

import type { Grade } from '../reviewModel';

type Badge = 'brilliant' | 'good' | 'book' | 'inaccuracy' | 'mistake' | 'blunder' | 'not-it';

/** The ten grades as six badges: the finer words are in the talk. */
const BADGE: Record<Grade, Badge> = {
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
};
const SIGN = { brilliant: '!!', inaccuracy: '?!', mistake: '?', blunder: '??' } as const;

/** A grade as a round badge: a sign on its colour, so it is told by shape as well. It is always named in words beside it. */
export const GradeMark = ({ grade }: { readonly grade: Grade }) => <Mark badge={BADGE[grade]} />;

/** On a move that was not the answer, until its piece has gone back. */
export const WrongMark = () => <Mark badge="not-it" />;

function Mark({ badge }: { readonly badge: Badge }) {
  return (
    <span className={`badge ${badge}`} aria-hidden>
      <svg viewBox="0 0 20 20">
        {badge === 'good' ? (
          <path d="M5.5 10.5l3 3 6-6.5" />
        ) : badge === 'not-it' ? (
          <path d="M6.5 6.5l7 7M13.5 6.5l-7 7" />
        ) : badge === 'book' ? (
          <path d="M10 6.7v7.8M10 6.7Q7.6 5.3 4.8 5.5v7.6q3-.1 5.2 1.4 2.2-1.5 5.2-1.4V5.5Q12.4 5.3 10 6.7Z" />
        ) : (
          <text x="10" y="14" textAnchor="middle">
            {SIGN[badge]}
          </text>
        )}
      </svg>
    </span>
  );
}

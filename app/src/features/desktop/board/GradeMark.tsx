import type { Grade } from '../reviewModel';

type Badge = 'brilliant' | 'great' | 'good' | 'good-move' | 'book' | 'inaccuracy' | 'mistake' | 'miss' | 'blunder' | 'not-it';

/**
 * What a move on the board is marked with: its grade, or what it is in a puzzle. There it can be a good move that is not the
 * answer, or not the answer with nobody to say what it does.
 */
export type Marked = Grade | 'good-move' | 'not-it';

/** The twelve grades as eight badges: the finer words are in the talk. The two of a puzzle have one each. */
export const BADGE: Record<Marked, Badge> = {
  brilliant: 'brilliant',
  great: 'great',
  best: 'good',
  excellent: 'good',
  good: 'good',
  book: 'book',
  inaccuracy: 'inaccuracy',
  mistake: 'mistake',
  miss: 'miss',
  blunder: 'blunder',
  missed_mate: 'mistake',
  allowed_mate: 'blunder',
  'good-move': 'good-move',
  'not-it': 'not-it',
};
/** What stands on each, 20 wide and high: a sign, or lines where there is none for it, and how wide those are drawn. */
export const ON_BADGE: Record<Badge, { readonly sign: string } | { readonly lines: string; readonly width: number }> = {
  brilliant: { sign: '!!' },
  great: { sign: '!' },
  good: { lines: 'M5.5 10.5l3 3 6-6.5', width: 2 },
  // A thumb and no tick: the tick is of the answer, and this one is not it. The same as `thumbs-up` of the icons.
  'good-move': { lines: 'M11.56 6.82 11.04 8.96h3.03a1.04 1.04 0 0 1 1 1.33l-1.21 4.16a1.04 1.04 0 0 1-1 .75H5.84a1.04 1.04 0 0 1-1.04-1.04V10a1.04 1.04 0 0 1 1.04-1.04h1.44a1.04 1.04 0 0 0 .93-.58L10 4.8a1.63 1.63 0 0 1 1.56 2.02ZM7.4 8.96v6.24', width: 1.4 },
  book: { lines: 'M10 6.7v7.8M10 6.7Q7.6 5.3 4.8 5.5v7.6q3-.1 5.2 1.4 2.2-1.5 5.2-1.4V5.5Q12.4 5.3 10 6.7Z', width: 1.4 },
  inaccuracy: { sign: '?!' },
  mistake: { sign: '?' },
  // An arrow that jumps over a point: the chance was there, and the move went past it. The cross is of a wrong answer.
  miss: { lines: 'M4.6 11.4C6.2 5.6 12.2 4.6 15 10.2M15.6 6.4v4.2h-4.2M9.4 13.4h.6v.6h-.6Z', width: 1.9 },
  blunder: { sign: '??' },
  'not-it': { lines: 'M6.5 6.5l7 7M13.5 6.5l-7 7', width: 2 },
};

/** A grade as a round badge: a sign on its colour, so it is told by shape as well. It is always named in words beside it. */
export const GradeMark = ({ grade }: { readonly grade: Marked }) => <Mark badge={BADGE[grade]} />;

/** The same sign in the ink of the words around it, for a move that is written down. */
export function GradeSign({ grade }: { readonly grade: Grade }) {
  const on = ON_BADGE[BADGE[grade]];
  return 'sign' in on ? on.sign : <svg className="drawn-sign" viewBox="3 3 14 14" aria-hidden><path d={on.lines} strokeWidth={on.width} /></svg>;
}

/** On a move that was not the answer, until its piece has gone back. */
export const WrongMark = () => <Mark badge="not-it" />;

function Mark({ badge }: { readonly badge: Badge }) {
  const on = ON_BADGE[badge];
  return (
    <span className={`badge ${badge}`} aria-hidden>
      <svg viewBox="0 0 20 20">
        {'lines' in on ? (
          <path d={on.lines} strokeWidth={on.width} />
        ) : (
          <text x="10" y="14" textAnchor="middle">
            {on.sign}
          </text>
        )}
      </svg>
    </span>
  );
}

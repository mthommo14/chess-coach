// Stockfish's numbers in the coach's words, "+2.9" or "-0.8". They are White's, in pawns, as everywhere (docs/api.md). Each
// can say in words what it means, and has the colour of good or bad news for the player. Pure.
import type { Color } from '@/api/types';

import { barPercent, evaluationWords } from '../format';
import type { Grade } from '../reviewModel';

export interface Score {
  /** As it is printed, with a real minus sign. */
  readonly text: string;
  /** "White is a little better". */
  readonly says: string;
  /** Null while it is about level. */
  readonly news: 'good' | 'bad' | null;
}

const SCORE = /(?<![\w.,])[+\u2212-]\d{1,2}\.\d{1,2}(?![\d%]|\.\d)/g;
/** As far from the middle the two sides are still level: the same as in `evaluationWords`. */
const LEVEL = 5;

function scoreOf(written: string, side: Color): Score {
  const cp = Math.round(Number(written.slice(1)) * 100) * (written[0] === '+' ? 1 : -1);
  const lead = barPercent(cp) - 50;
  return {
    text: written.replace('-', '\u2212'),
    says: evaluationWords(cp),
    news: Math.abs(lead) <= LEVEL ? null : lead > 0 === (side === 'white') ? 'good' : 'bad',
  };
}

/** The words, and the numbers of Stockfish between them. */
export function scoresIn(text: string, side: Color): readonly (string | Score)[] {
  const found: (string | Score)[] = [];
  let from = 0;
  for (const match of text.matchAll(SCORE)) {
    if (match.index > from) found.push(text.slice(from, match.index));
    found.push(scoreOf(match[0], side));
    from = match.index + match[0].length;
  }
  if (from < text.length) found.push(text.slice(from));
  return found;
}

const GRADES: Readonly<Record<string, Grade>> = {
  brilliant: 'brilliant', best: 'best', excellent: 'excellent', good: 'good', inaccuracy: 'inaccuracy', mistake: 'mistake', blunder: 'blunder',
};

/** What a cell of a table says of a move when it says nothing else: "Mistake", "Best move". */
export const gradeIn = (cell: string): Grade | null => GRADES[/^(?:an? )?(\w+)(?: move)?\.?$/i.exec(cell.trim())?.[1]?.toLowerCase() ?? ''] ?? null;

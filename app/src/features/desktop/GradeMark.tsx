import type { Grade } from './reviewModel';
import { Glyph } from './ui';

const TEXT: Partial<Record<Grade, string>> = { brilliant: '!!', inaccuracy: '?!', mistake: '?', blunder: '??' };
const GLYPH = { best: 'star', excellent: 'thumb', good: 'check', book: 'openings' } as const;

/** What is written inside a grade's disc. The disc itself is `.grade`, so it can be any size. */
export function GradeMark({ grade }: { readonly grade: Grade }) {
  const text = TEXT[grade];
  return text ? <b aria-hidden>{text}</b> : <Glyph name={GLYPH[grade as keyof typeof GLYPH]} size={14} fill={grade === 'best'} />;
}

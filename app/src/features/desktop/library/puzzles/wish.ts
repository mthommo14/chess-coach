// What was picked for a set, and what the server is asked for. Pure.
import type { BrilliantKind, LevelName, PuzzleStart, PuzzleStarts, TrainingSetRequest, TrainingSource } from '@/api/types';

/** In place of a number: one puzzle after another. */
export const NO_END = 0;

export interface Wish {
  readonly source: TrainingSource;
  /** Nothing for anything, or "theme:fork", "brilliant:queen", "pattern:missed_mate". */
  readonly about: string;
  /** Nothing for the player's own. */
  readonly level: LevelName | '';
  readonly count: number;
}

/**
 * The puzzle such a set begins with, so that it lies on the board before there is a set. None where only the server can
 * say: of the player's own games, and of puzzles one after another.
 */
export function firstOf({ source, about, count }: Wish, { themes, kinds }: PuzzleStarts): PuzzleStart | null {
  const [kind, name = ''] = about.split(':');
  if (source === 'mine' || count === NO_END || kind === 'pattern') return null;
  const starts: Readonly<Record<string, PuzzleStart>> = kind === 'brilliant' ? kinds : themes;
  return (name === '' || name === 'any' ? Object.values(starts)[0] : starts[name]) ?? null;
}

/** `first` is the puzzle on the board. */
export function requestOf({ source, about, level, count }: Wish, first: PuzzleStart | null = null): TrainingSetRequest {
  const [kind, name = ''] = about.split(':');
  return {
    count: count === NO_END ? 1 : count,
    source,
    ...(count === NO_END ? { endless: true } : {}),
    ...(kind === 'theme' ? { theme: name } : kind === 'pattern' ? { pattern: name } : kind === 'brilliant' ? { brilliant: name as BrilliantKind | 'any' } : {}),
    // A puzzle from a game of the player's own has no rating, so a level would leave them all in or out.
    ...(level !== '' && source !== 'mine' ? { level } : {}),
    ...(first ? { first: first.puzzle_id } : {}),
  };
}

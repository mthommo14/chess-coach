// What was picked for a set, and what the server is asked for. Pure.
import type { BrilliantKind, LevelName, TrainingSetRequest, TrainingSource } from '@/api/types';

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

export function requestOf({ source, about, level, count }: Wish): TrainingSetRequest {
  const [kind, name = ''] = about.split(':');
  return {
    count: count === NO_END ? 1 : count,
    source,
    ...(count === NO_END ? { endless: true } : {}),
    ...(kind === 'theme' ? { theme: name } : kind === 'pattern' ? { pattern: name } : kind === 'brilliant' ? { brilliant: name as BrilliantKind | 'any' } : {}),
    // A puzzle from a game of the player's own has no rating, so a level would leave them all in or out.
    ...(level !== '' && source !== 'mine' ? { level } : {}),
  };
}

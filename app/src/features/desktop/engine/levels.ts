// Stockfish's eight steps of strength as an opponent. The same table as `play.LEVELS` in the engine, whose
// `levels.json` says how much win chance each step gives away a move.
import type { Strength } from '@/api/types';

import type { Opponent } from '../store/model';

export type Level = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export const LEVELS: Readonly<Record<Level, { readonly skill: number; readonly depth: number }>> = {
  1: { skill: 0, depth: 1 },
  2: { skill: 0, depth: 3 },
  3: { skill: 2, depth: 5 },
  4: { skill: 5, depth: 6 },
  5: { skill: 8, depth: 8 },
  6: { skill: 12, depth: 10 },
  7: { skill: 16, depth: 13 },
  8: { skill: 20, depth: 16 },
};

export const OPPONENTS: readonly { readonly value: Opponent; readonly label: string }[] = [
  { value: 'near', label: 'Near my level' },
  { value: 1, label: 'Beginner' },
  { value: 3, label: 'Gentle' },
  { value: 5, label: 'Balanced' },
  { value: 8, label: 'Full' },
];

/** Where nothing has been measured. */
export const GENTLE: Level = 3;

export const opponentName = (opponent: Opponent): string => OPPONENTS.find((one) => one.value === opponent)!.label;

/** The step an opponent plays at. */
export function levelOf(opponent: Opponent, strength: Strength | null): Level {
  if (opponent !== 'near') return opponent;
  const level = strength?.level ?? GENTLE;
  return level in LEVELS ? (level as Level) : GENTLE;
}

/** A step by its name, or by the two it lies between. */
export function levelName(level: Level): string {
  const named = OPPONENTS.filter((one): one is { value: Level & Opponent; label: string } => one.value !== 'near');
  const exact = named.find((one) => one.value === level);
  if (exact) return exact.label;
  const above = named.findIndex((one) => one.value > level);
  return `${named[above - 1]!.label} to ${named[above]!.label.toLowerCase()}`;
}

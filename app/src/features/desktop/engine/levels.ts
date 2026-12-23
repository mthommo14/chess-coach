// Stockfish's eight steps of strength as an opponent. The same table as `play.LEVELS` in the engine, whose
// `levels.json` says how much win chance each step gives away a move.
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

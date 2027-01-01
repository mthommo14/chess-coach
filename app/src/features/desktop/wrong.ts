// What the player can say is wrong: the puzzle on the board, the label of the move on it, and a pattern on the page of
// progress. The server keeps their line with the position and the game it is about (`POST /api/said-wrong`).
import { useSyncExternalStore } from 'react';

import type { GameReview, WrongAbout } from '@/api/types';

import { gradeName, gradeOf } from './reviewModel';
import { nameAt } from './store/line';
import type { Board } from './store/model';

export interface Wrong {
  readonly about: WrongAbout;
  /** The move that it is about: "11.Qb4". */
  readonly move?: string;
  /** What the window calls it, after that move where there is one. */
  readonly name: string;
}

/** What there is on this board to say it of. It stays the same while something is shown or tried over it. */
export function wrongOn({ subject, line }: Board, review: GameReview | null): Wrong | null {
  if (subject.kind === 'puzzles') {
    const { session } = subject;
    return session?.puzzle ? { about: { kind: 'puzzle', set_id: session.set.id, puzzle_id: session.puzzle.puzzle.id }, name: 'The puzzle on the board' } : null;
  }
  const move = subject.kind === 'game' && review?.id === subject.id ? review.moves[line.cursor - 1] : undefined;
  if (!move) return null;
  return { about: { kind: 'label', game_id: review!.id, ply: move.ply }, move: nameAt(line, line.cursor)!, name: gradeName(gradeOf(move)) };
}

// ---------- the window that asks for the line ----------

let open: Wrong | null = null;
const listeners = new Set<() => void>();

/** Opens the window about it, or with null closes it. */
export function sayWrong(next: Wrong | null) {
  open = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const useWrong = (): Wrong | null => useSyncExternalStore(subscribe, () => open, () => null);

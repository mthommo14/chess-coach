// "Work on it": puzzles against one kind of mistake, or about one idea.
import type { ProgressMistake } from '@/api/types';

import { beginPuzzle } from '../../drive/actions';
import { useSetMaker } from '../practise';
import { ideaReady, readySight } from '../puzzles/sights';
import { mistakeSet } from '../puzzles/words';
import type { Sight } from '../sight';
import type { PuzzleIdea } from './words';

export function usePractice() {
  const { making, error, make } = useSetMaker();
  return {
    /** The pattern or the idea a set is being made for. */
    making,
    error,
    onMistake: ({ pattern }: Pick<ProgressMistake, 'pattern'>) => void make(pattern, mistakeSet(pattern)),
    /** The puzzle that was on the board is the first one. */
    onIdea: (idea: PuzzleIdea) => beginPuzzle(ideaReady(idea, idea.theme).board()),
  };
}
export type Practice = ReturnType<typeof usePractice>;

/** A puzzle of it that waits for a move. */
export const ideaSight = (idea: PuzzleIdea): Sight => readySight(ideaReady(idea, idea.theme));

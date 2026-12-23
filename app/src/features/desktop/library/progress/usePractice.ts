// "Work on it": puzzles against one kind of mistake, or about one idea.
import type { ProgressMistake } from '@/api/types';

import { beginPuzzle } from '../../drive/actions';
import { useSetMaker } from '../practise';
import { ideaReady, readySight, USUAL } from '../puzzles/sights';
import type { Sight } from '../sight';
import type { PuzzleIdea } from './words';

export function usePractice() {
  const { making, error, make } = useSetMaker();
  return {
    /** The pattern or the idea a set is being made for. */
    making,
    error,
    onMistake: ({ pattern }: Pick<ProgressMistake, 'pattern'>) => void make(pattern, { count: USUAL, pattern, source: 'mix' }),
    /** The puzzle that was on the board is the first one. */
    onIdea: (idea: PuzzleIdea) => (idea.start ? beginPuzzle(ideaReady({ ...idea, start: idea.start }, idea.theme).board()) : void make(idea.id, { count: USUAL, theme: idea.theme })),
  };
}
export type Practice = ReturnType<typeof usePractice>;

/** A puzzle of it that waits for a move. */
export const ideaSight = (idea: PuzzleIdea): Sight | null => idea.start && readySight(ideaReady({ ...idea, start: idea.start }, idea.theme));

// What the server knows about a board, for what is said and offered about it.
import { useAiGame, useLesson, useMiss, useNote, useReview, useStrength } from '../drive/data';
import type { Board } from '../store/model';
import type { Known } from './told';

/** Whether what there is to say about a board is still on its way. */
export function useWaits(board: Board): boolean {
  const { subject } = board;
  return [useReview(board), useLesson(board), useAiGame(board), useNote(subject.kind === 'note' ? subject.id : null)].some(({ data, loading }) => loading && data === null);
}

export function useKnown(board: Board): Known {
  const { subject } = board;
  return {
    review: useReview(board).data,
    lesson: useLesson(board).data,
    ai: useAiGame(board).data,
    note: useNote(subject.kind === 'note' ? subject.id : null).data,
    miss: useMiss(board).data,
    strength: useStrength().data,
  };
}

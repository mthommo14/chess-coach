// What the server knows about a board, for what is said and offered about it.
import { useAiGame, useLesson, useMiss, useNote, useReview, useStrength } from '../drive/data';
import type { Board } from '../store/model';
import type { Known } from './told';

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

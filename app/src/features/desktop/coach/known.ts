// What the server knows about a board, for what is said and offered about it.
import { useSite } from '@/api/site';

import { useLoss } from '../board/play/loss';
import { useAiGame, useGone, useLesson, useMiss, useNote, usePath, usePlayer, useReview, useSet, useStrength, useTraining, useWalk } from '../drive/data';
import { useJobs } from '../jobs';
import type { Board } from '../store/model';
import type { Known } from './told';

const NONE: Known['ideas'] = [];

/** Whether what there is to say about a board is still on its way. */
export function useWaits(board: Board): boolean {
  const { subject } = board;
  return [useReview(board), useLesson(board), useSet(board), useWalk(board), useAiGame(board), useNote(subject.kind === 'note' ? subject.id : null)].some(({ data, loading }) => loading && data === null);
}

export function useKnown(board: Board): Known {
  const training = useTraining().data;
  const { subject } = board;
  const game = subject.kind === 'game' ? subject.id : null;
  return {
    review: useReview(board).data,
    lesson: useLesson(board).data,
    ai: useAiGame(board).data,
    note: useNote(subject.kind === 'note' ? subject.id : null).data,
    gone: useGone(board),
    miss: useMiss(board).data,
    strength: useStrength().data,
    level: usePlayer().data?.level.name ?? null,
    job: useJobs().find((job) => game !== null && job.game_id === game) ?? null,
    // The hosted copy has no computer for it.
    analyses: !useSite().hosted,
    ideas: training?.patterns ?? NONE,
    backAfter: training?.again.after_days ?? null,
    path: usePath().data,
    lost: useLoss(board),
  };
}

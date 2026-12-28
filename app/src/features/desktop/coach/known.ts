// What the server knows about a board, for what is said and offered about it.

import { useLoss } from '../board/play/loss';
import { useAiGame, useCanFetch, useGone, useLesson, useMiss, useNote, usePath, usePlayer, useReview, useSet, useStrength, useTraining, useWalk } from '../drive/data';
import { useJobs } from '../jobs';
import type { Board } from '../store/model';
import { usePick } from '../store/pick';
import { activeThread } from '../store/threads';
import { afterSet, isThrough } from './offers';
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
  const miss = useMiss(board);
  const game = subject.kind === 'game' ? subject.id : null;
  return {
    review: useReview(board).data,
    lesson: useLesson(board).data,
    ai: useAiGame(board).data,
    note: useNote(subject.kind === 'note' ? subject.id : null).data,
    gone: useGone(board),
    miss: miss.data,
    noMiss: miss.later ? miss.error : null,
    strength: useStrength().data,
    level: usePlayer().data?.level.name ?? null,
    job: useJobs().find((job) => game !== null && job.game_id === game) ?? null,
    analyses: useCanFetch(),
    ideas: training?.patterns ?? NONE,
    again: training?.again ?? null,
    path: usePath().data,
    lost: useLoss(board),
  };
}

/** What the light button says once a set is over. Undefined while the server has not said what is due and what is next. */
export function useAfterSet(board: Board): string | null | undefined {
  const over = isThrough(board);
  const [training, path] = [useTraining(over), usePath(over)];
  const known = { again: training.data?.again ?? null, path: path.data };
  // Only what it says: the thread is another one with every word that the coach writes, and the bar would be drawn again with each.
  const label = usePick((space) => (over ? (afterSet(board, known, activeThread(space))?.label ?? null) : null));
  if (over && [training, path].some(({ data, loading }) => loading && data === null)) return undefined;
  return label;
}

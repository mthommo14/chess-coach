// What the server knows about a board, for what is said and offered about it.

import { useMemo, useSyncExternalStore } from 'react';

import { useAppearance } from '../appearance';
import { useLoss } from '../board/play/loss';
import { useAiGame, useCanFetch, useGone, useLesson, useMiss, useNote, usePath, usePlayer, useReview, useSet, useStrength, useTraining, useWalk } from '../drive/data';
import { scoresOf, startScore, wasPlayed } from '../drive/evaluation';
import { useComing } from '../drive/results';
import { engine } from '../engine/engine';
import { useJobs } from '../jobs';
import type { Board } from '../store/model';
import { usePick } from '../store/pick';
import { activeThread } from '../store/threads';
import { costsOf, type Cost } from './cost';
import { afterSet, isThrough } from './offers';
import type { Known } from './told';

const NONE: Known['ideas'] = [];

/** Whether what there is to say about a board is still on its way. */
export function useWaits(board: Board): boolean {
  const { subject } = board;
  return [useReview(board), useLesson(board), useSet(board), useWalk(board), useAiGame(board), useNote(subject.kind === 'note' ? subject.id : null)].some(({ data, loading }) => loading && data === null);
}

/** What the player's moves were worth in a game against Stockfish that is over, once this browser has looked at all of it. */
function useCosts(board: Board): readonly Cost[] | null {
  const { lines } = useAppearance();
  // As text, so that what Stockfish finds out about anything else draws nothing again.
  const read = () => {
    if (!wasPlayed(board)) return null;
    const costs = costsOf(board, scoresOf(board, engine.get(), lines), startScore(board, engine.get(), lines));
    return costs && JSON.stringify(costs);
  };
  const found = useSyncExternalStore(engine.subscribe, read, read);
  return useMemo(() => found === null ? null : (JSON.parse(found) as readonly Cost[]), [found]);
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
    coming: useComing(),
    lost: useLoss(board),
    costs: useCosts(board),
  };
}

/** What the light button says once a set is over. Undefined while that is not known. */
export function useAfterSet(board: Board): string | null | undefined {
  const over = isThrough(board);
  const known = { again: useTraining(over).data?.again ?? null, path: usePath(over).data, coming: useComing() };
  // Only what it says: the thread is another one with every word that the coach writes, and the bar would be drawn again with each.
  return usePick((space) => {
    const next = over ? afterSet(board, known, activeThread(space)) : null;
    return next && next.label;
  });
}

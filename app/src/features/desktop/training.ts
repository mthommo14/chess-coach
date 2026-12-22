// Making a puzzle set and going to it, from any screen.
import { useState } from 'react';

import { api, ApiError } from '@/api/client';
import type { PuzzleSetSummary, TrainingSetRequest } from '@/api/types';
import { usePractice } from '@/features/practice/PracticeProvider';

import { invalidate } from './resource';
import { navigate, type Route } from './route';
import { showToast } from './toast';

/** Makes a set and opens it, or only says it is ready when the player has gone somewhere else meanwhile. */
export async function trainOn(
  request: TrainingSetRequest,
  open: (setId: string) => void,
  from: Pick<Route, 'game' | 'ply'> = {},
): Promise<{ readonly set: PuzzleSetSummary; readonly opened: boolean }> {
  const asked = window.location.href;
  const set = await api.makeTrainingSet(request);
  invalidate('sets');
  const opened = window.location.href === asked;
  if (opened) {
    open(set.id);
    navigate({ view: 'solve', set: set.id, ...from });
  } else showToast(`${set.title} is ready in Puzzles`);
  return { set, opened };
}

/** Ten puzzles on one kind of mistake. `making` is the one being made. */
export function usePractise() {
  const { openSet } = usePractice();
  const [making, setMaking] = useState<string | null>(null);
  const practise = (pattern: string) => {
    setMaking(pattern);
    trainOn({ count: 10, pattern, source: 'mix' }, openSet).then(
      () => setMaking(null),
      (caught: unknown) => {
        setMaking(null);
        showToast(caught instanceof ApiError ? caught.message : 'The set could not be made.', 'error');
      },
    );
  };
  return { making, practise };
}

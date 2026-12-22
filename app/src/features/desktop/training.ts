// Making a puzzle set and going to it, from any screen.
import { api } from '@/api/client';
import type { PuzzleSetSummary, TrainingSetRequest } from '@/api/types';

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

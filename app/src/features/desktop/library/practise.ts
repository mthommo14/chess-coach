// Making a puzzle set by rule and going to it, from any library.
import { useState } from 'react';

import { api, ApiError } from '@/api/client';
import type { PuzzleSetSummary, TrainingSetRequest } from '@/api/types';

import { openSet } from '../drive/actions';
import { invalidate, provide } from '../resource';
import { workspace } from '../store/workspace';
import { showToast } from '../toast';

/** `making` names what is being made; `error` says why the last one was not. */
export function useSetMaker() {
  const [making, setMaking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** For a set that is made in a way of its own, such as today's brilliant move. */
  const open = async (name: string, load: () => Promise<PuzzleSetSummary>) => {
    const { active, library } = workspace.get();
    setMaking(name);
    setError(null);
    try {
      const set = await load();
      // Its puzzles are there before it opens, so that no empty board comes in between. Where they do not come, its thread says so.
      await api.puzzleSet(set.id).then((whole) => provide(`set:${set.id}`, whole), () => undefined);
      invalidate('sets');
      const now = workspace.get();
      // Somebody who has gone somewhere else in the meantime is not pulled back.
      if (now.active === active && now.library === library) openSet(set);
      else showToast(`${set.title} is ready`, { action: { label: 'Open', run: () => openSet(set) } });
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The set could not be made.');
    } finally {
      setMaking(null);
    }
  };
  const make = (name: string, request: TrainingSetRequest) => open(name, () => api.makeTrainingSet(request));
  return { making, error, make, open };
}

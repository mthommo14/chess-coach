// Making a puzzle set by rule and going to it, from any library.
import { useState } from 'react';

import { api, ApiError } from '@/api/client';
import type { PuzzleSetSummary, TrainingSetRequest } from '@/api/types';

import { openSet } from '../drive/actions';
import { openWhenMade } from '../drive/sets';

/** `making` names what is being made; `error` says why the last one was not. */
export function useSetMaker() {
  const [making, setMaking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** For a set that is made in a way of its own, such as today's brilliant move. */
  const open = async (name: string, load: () => Promise<PuzzleSetSummary>) => {
    setMaking(name);
    setError(null);
    try {
      await openWhenMade(load, openSet);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The set could not be made.');
    } finally {
      setMaking(null);
    }
  };
  const make = (name: string, request: TrainingSetRequest) => open(name, () => api.makeTrainingSet(request));
  return { making, error, make, open };
}

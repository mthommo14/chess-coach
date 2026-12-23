// Making a puzzle set by rule and going to it, from any library.
import { useState } from 'react';

import { api, ApiError } from '@/api/client';
import type { TrainingSetRequest } from '@/api/types';

import { openSet } from '../drive/actions';
import { invalidate } from '../resource';
import { workspace } from '../store/workspace';
import { showToast } from '../toast';

/** `making` names what is being made; `error` says why the last one was not. */
export function useSetMaker() {
  const [making, setMaking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const make = async (name: string, request: TrainingSetRequest) => {
    const { active, library } = workspace.get();
    setMaking(name);
    setError(null);
    try {
      const set = await api.makeTrainingSet(request);
      invalidate('sets');
      const now = workspace.get();
      // Somebody who has gone somewhere else in the meantime is not pulled back.
      if (now.active === active && now.library === library) openSet(set.id);
      else showToast(`${set.title} is ready`, { action: { label: 'Open', run: () => openSet(set.id) } });
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The set could not be made.');
    } finally {
      setMaking(null);
    }
  };
  return { making, error, make };
}

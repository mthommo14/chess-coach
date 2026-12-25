// One thing out of the workspace, for a part that is only drawn again when that has changed.
import { useState, useSyncExternalStore } from 'react';

import type { Workspace } from './model';
import { workspace } from './workspace';

/** `pick` gives something of the store's own, a word or a number: what is made new each time would never be the same. */
export function usePick<T>(pick: (space: Workspace) => T): T {
  const read = () => pick(workspace.get());
  return useSyncExternalStore(workspace.subscribe, read, read);
}

/** Gives the last value again for as long as a new one says the same. */
export function keeper<T>(): (value: T) => T {
  let last: { readonly value: T; readonly text: string } | null = null;
  return (value) => {
    const text = JSON.stringify(value);
    if (last?.text !== text) last = { value, text };
    return last.value;
  };
}

/** The same for something small that is put together each time: it is the last one until it says something else. */
export function usePickSame<T>(pick: (space: Workspace) => T): T {
  const [same] = useState(() => keeper<T>());
  const read = () => same(pick(workspace.get()));
  return useSyncExternalStore(workspace.subscribe, read, read);
}

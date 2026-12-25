// The way out of a place inside a page, one step at a time. What is entered says how it is left while it is there, and
// Escape takes the step that was added last. From the first place of a page the next step is the board.
import { useEffect, useEffectEvent } from 'react';

import type { LibraryView } from '../store/model';
import { workspace } from '../store/workspace';

const steps: { readonly view: LibraryView | null; readonly out: () => void }[] = [];

/** `out` is null while there is nothing to leave. */
export function useStepOut(out: (() => void) | null) {
  const go = useEffectEvent(() => out?.());
  const entered = out !== null;
  useEffect(() => {
    if (!entered) return;
    // A page that is folded away still has its own while the next one is open.
    const step = { view: workspace.get().library, out: () => go() };
    steps.push(step);
    return () => void steps.splice(steps.indexOf(step), 1);
  }, [entered]);
}

/** One step out of where the open page has led. False when it stands where it begins. */
export function stepOut(): boolean {
  const step = steps.findLast(({ view }) => view === workspace.get().library);
  step?.out();
  return step !== undefined;
}

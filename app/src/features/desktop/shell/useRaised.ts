// Whether the sheet of a phone is pulled up over the board. It comes down by itself when something is put on the board that
// is there to be seen; what counts as that is in coach/raised.ts.
import { useEffect, useRef, useState } from 'react';

import { sightOf, staysUp, type Sight } from '../coach/raised';
import { workspace } from '../store/workspace';

export function useRaised(): readonly [boolean, (up: boolean) => void] {
  const [up, setUp] = useState(false);
  /** What was on show when it was pulled up, or since. */
  const sight = useRef<Sight | null>(null);
  useEffect(() => {
    if (!up) return undefined;
    return workspace.subscribe(() => {
      const before = sight.current;
      const space = workspace.get();
      const now = sightOf(space);
      if (!before || (Object.keys(now) as (keyof Sight)[]).every((key) => now[key] === before[key])) return;
      if (staysUp(before, space)) sight.current = now;
      else setUp(false);
    });
  }, [up]);
  const raise = (yes: boolean) => {
    sight.current = yes ? sightOf(workspace.get()) : null;
    setUp(yes);
  };
  return [up, raise];
}

// The one place that asks for a server that is away, and for a coach that cannot answer yet.
import { useEffect } from 'react';

import { api } from '@/api/client';
import { useServer, type Server } from '@/api/server';

const AWAY_MS = 5000;
/** The server finds out some seconds after it starts. After that only somebody at the computer can change it. */
const COACH_MS: Readonly<Record<Server['coach'], number | null>> = { ready: null, unknown: 5000, unavailable: 30_000 };

/** How long until it is worth asking again. Null while there is nothing to wait for. */
export const askAgainAfter = ({ away, coach }: Pick<Server, 'away' | 'coach'>): number | null => (away ? AWAY_MS : COACH_MS[coach]);

/** Asks again and again while there is something to wait for and somebody looks at the page. */
export function useServerWatch() {
  const every = askAgainAfter(useServer());
  useEffect(() => {
    if (every === null) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let over = false;
    const later = () => {
      if (!over) timer = setTimeout(ask, every);
    };
    const ask = () => {
      // How it went is noted with the request itself.
      if (document.visibilityState === 'visible') void api.health().then(later, later);
      else later();
    };
    later();
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [every]);
}

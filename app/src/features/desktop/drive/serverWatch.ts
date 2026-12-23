// The one place that asks for a server that is away, and for a coach that cannot answer yet.
import { useEffect } from 'react';

import { api } from '@/api/client';
import { useServer, type Server } from '@/api/server';

/** It is often back at once: a network that has just come back can miss the first request. */
const SOON_MS = [500, 1000, 2000];
const AWAY_MS = 5000;
/** The server finds out some seconds after it starts. After that only somebody at the computer can change it. */
const COACH_MS: Readonly<Record<Server['coach'], number | null>> = { ready: null, unknown: 5000, unavailable: 30_000 };

/** Asks again and again, soon at first when it is away, while somebody looks at the page. Gives back how to stop. */
export function watchServer({ away, coach }: Pick<Server, 'away' | 'coach'>): () => void {
  const every = away ? AWAY_MS : COACH_MS[coach];
  if (every === null) return () => undefined;
  let soon = away ? SOON_MS : [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let over = false;
  const later = () => {
    if (over) return;
    const [next = every, ...rest] = soon;
    soon = rest;
    clearTimeout(timer);
    timer = setTimeout(ask, next);
  };
  const ask = () => {
    // How it went is noted with the request itself.
    if (document.visibilityState === 'visible') void api.health().then(later, later);
    else later();
  };
  const online = () => {
    soon = SOON_MS;
    later();
  };
  later();
  window.addEventListener('online', online);
  return () => {
    over = true;
    clearTimeout(timer);
    window.removeEventListener('online', online);
  };
}

export function useServerWatch() {
  const { away, coach } = useServer();
  useEffect(() => watchServer({ away, coach }), [away, coach]);
}

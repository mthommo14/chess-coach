// The search with what is typed in it. What the browser knows is found at once, and what the server finds comes after.
import { useEffect, useState } from 'react';

import type { EncyclopediaFound, GameSummary } from '@/api/types';

import { find, meaningOf, type Goal, type Known } from './find';
import { Finder } from './Finder';
import { latest, type Answer } from './latest';

export interface FromServer {
  readonly games: readonly GameSummary[];
  readonly found: EncyclopediaFound | null;
}

/** Mounted while it is open. `ask` is the server's search. */
export function SearchBox({ known, ask, onGo, onClose }: {
  readonly known: Omit<Known, 'games' | 'found'>;
  readonly ask: (words: string, signal: AbortSignal) => Promise<FromServer>;
  readonly onGo: (goal: Goal) => void;
  readonly onClose: () => void;
}) {
  const [typed, setTyped] = useState('');
  const [answer, setAnswer] = useState<Answer<FromServer> | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [asking] = useState(() =>
    latest(ask, (given) => {
      setAnswer(given);
      setWaiting(false);
    }),
  );
  useEffect(() => asking.stop, [asking]);

  const onType = (next: string) => {
    setTyped(next);
    // "Teach me the vienna" asks the server about the vienna.
    const about = meaningOf(next).about.trim();
    if (about !== meaningOf(typed).about.trim()) setWaiting(about !== '');
    asking.type(about);
  };
  // The answer before stays until the next is here, so that the list does not jump with each letter.
  const found = find(typed, { ...known, games: answer?.data.games ?? [], found: answer?.data.found ?? null });
  return <Finder typed={typed} found={found} searching={waiting} onType={onType} onGo={onGo} onClose={onClose} />;
}

// The search with what is typed in it. What the browser knows is found at once, and what the server finds comes after.
import { useEffect, useState } from 'react';

import type { EncyclopediaFound, GameSummary } from '@/api/types';

import { find, meaningOf, type Goal, type Known } from './find';
import { Finder } from './Finder';
import { latest, type Answer } from './latest';

/** The two searches of the server. Each is shown as soon as it answers: looking through years of games takes longer. */
export interface Searches {
  readonly games: (words: string, signal: AbortSignal) => Promise<readonly GameSummary[]>;
  readonly library: (words: string, signal: AbortSignal) => Promise<EncyclopediaFound>;
}

/** What one of them found for the words that are typed, or for those before until the next answer is here. */
function useFound<T>(ask: (words: string, signal: AbortSignal) => Promise<T>) {
  const [answer, setAnswer] = useState<Answer<T> | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [asking] = useState(() =>
    latest(ask, (given) => {
      setAnswer(given);
      setWaiting(false);
    }),
  );
  useEffect(() => asking.stop, [asking]);
  return { data: answer?.data ?? null, waiting, type: asking.type, wait: setWaiting };
}

/** Mounted while it is open. */
export function SearchBox({ known, searches, onGo, onClose }: {
  readonly known: Omit<Known, 'games' | 'found'>;
  readonly searches: Searches;
  readonly onGo: (goal: Goal) => void;
  readonly onClose: () => void;
}) {
  const [typed, setTyped] = useState('');
  const games = useFound(searches.games);
  const library = useFound(searches.library);

  const onType = (next: string) => {
    setTyped(next);
    // "Teach me the vienna" asks the server about the vienna.
    const about = meaningOf(next).about.trim();
    const other = about !== meaningOf(typed).about.trim();
    for (const one of [games, library]) {
      if (other) one.wait(about !== '');
      one.type(about);
    }
  };
  // The answer before stays until the next is here, so that the list does not jump with each letter.
  const found = find(typed, { ...known, games: games.data ?? [], found: library.data });
  return <Finder typed={typed} found={found} searching={games.waiting || library.waiting} onType={onType} onGo={onGo} onClose={onClose} />;
}

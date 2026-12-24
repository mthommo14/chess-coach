// The search with what is typed in it. What the browser knows is found at once, and what the server finds comes after.
import { useEffect, useState } from 'react';

import type { EncyclopediaFound, GameSummary } from '@/api/types';

import { askedAbout, find, type Found, type Goal, type Group, type Known } from './find';
import { Finder, type AtRest } from './Finder';
import { latest, type Answer } from './latest';
import { fieldWords } from './places';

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
  return { answer, waiting, type: asking.type, wait: setWaiting };
}

const NONE: ReadonlySet<Group> = new Set();

/** Mounted while it is open. */
export function SearchBox({ known, searches, typing, rest, onMean, onGo }: {
  readonly known: Omit<Known, 'games' | 'found'>;
  readonly searches: Searches;
  readonly typing?: boolean;
  readonly rest?: AtRest;
  readonly onMean?: (row: Found | null, byKey: boolean) => void;
  readonly onGo: (goal: Goal, byKey: boolean, at?: Element) => void;
}) {
  const [typed, setTyped] = useState('');
  /** The kinds of which everything is listed, for the words that are typed. */
  const [open, setOpen] = useState(NONE);
  const games = useFound(searches.games);
  const library = useFound(searches.library);

  const onType = (next: string) => {
    setTyped(next);
    if (next.trim() !== typed.trim()) setOpen(NONE);
    // "Teach me the vienna" asks the server about the vienna.
    const about = askedAbout(next);
    const other = about !== askedAbout(typed);
    for (const one of [games, library]) {
      if (other) one.wait(about !== '');
      one.type(about);
    }
  };
  // The answer before stays until the next is here, so that the list does not jump with each letter.
  const found = find(typed, { ...known, games: games.answer, found: library.answer }, { open });
  const onMore = (group: Group) => setOpen((now) => new Set([...now, group]));
  return <Finder typed={typed} words={fieldWords(known.touch ?? false)} found={found} searching={games.waiting || library.waiting} typing={typing} rest={rest} onType={onType} onMore={onMore} onMean={onMean} onGo={onGo} />;
}

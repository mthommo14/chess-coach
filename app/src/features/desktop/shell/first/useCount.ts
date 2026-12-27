// How many games there are since the chosen day, asked for while somebody looks at the choices.
import { useEffect, useState } from 'react';

import type { PlayerSite } from '@/api/types';

import { countedWords, countSince, UNCOUNTED } from './count';
import { shortOf } from './from';

/** Days are looked through with the arrow keys, and only the one they stay at is asked for. */
const STAYS_MS = 300;
/** Nobody waits longer than this for a number. */
const LONGEST_MS = 20_000;

/** The words for it. Lichess is not asked: it would send every one of the games. */
export function useCount({ site, username }: { readonly site: PlayerSite; readonly username: string }, day: string | null, today: string, zone?: string): string {
  const [counted, setCounted] = useState<{ readonly of: string; readonly says: string } | null>(null);
  const of = `${username} ${day}`;
  const asks = site === 'chess.com';
  useEffect(() => {
    if (!asks || day === null) return undefined;
    const asked = new AbortController();
    const say = (says: string) => {
      if (!asked.signal.aborted) setCounted({ of, says });
    };
    const soon = setTimeout(() => {
      countSince(username, day, asked.signal, zone).then(
        (result) => say(countedWords(result, shortOf(day, today))),
        () => say(UNCOUNTED),
      );
    }, STAYS_MS);
    const late = setTimeout(() => {
      say(UNCOUNTED);
      asked.abort();
    }, LONGEST_MS);
    return () => {
      clearTimeout(soon);
      clearTimeout(late);
      asked.abort();
    };
  }, [asks, of, username, day, today, zone]);
  if (!asks) return UNCOUNTED;
  if (day === null) return '';
  return counted?.of === of ? counted.says : `Counting your games since ${shortOf(day, today)}.`;
}

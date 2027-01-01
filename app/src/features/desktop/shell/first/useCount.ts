// How many games somebody has, asked for while they look at the choices.
import { useEffect, useState } from 'react';

import type { PlayerSite } from '@/api/types';

import { COUNTS, countNewest, type Counted } from './count';

/** Nobody waits longer than this for a number. */
const LONGEST_MS = 20_000;

/** What there is, `undefined` while it is counted, and null where nobody could. Lichess is not asked: it would send every one of the games. */
export function useCount({ site, username }: { readonly site: PlayerSite; readonly username: string }, asks: boolean): Counted | null | undefined {
  const [counted, setCounted] = useState<{ readonly of: string; readonly found: Counted | null } | null>(null);
  const can = asks && site === 'chess.com';
  useEffect(() => {
    if (!can) return undefined;
    const asked = new AbortController();
    const say = (found: Counted | null) => {
      if (!asked.signal.aborted) setCounted({ of: username, found });
    };
    countNewest(username, COUNTS.at(-1)!, asked.signal).then(say, () => say(null));
    const late = setTimeout(() => {
      say(null);
      asked.abort();
    }, LONGEST_MS);
    return () => {
      clearTimeout(late);
      asked.abort();
    };
  }, [can, username]);
  if (!can) return null;
  return counted?.of === username ? counted.found : undefined;
}

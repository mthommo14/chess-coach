// What the table of games is narrowed to, and its order. It is kept for this window, as the place in a talk is, so that a
// page that is loaded again has the list that was there.
import { keyFor } from '@/api/player';
import type { GameOutcome } from '@/api/types';
import { fields, flag, oneOf, text } from '@/lib/check';

import { EVERY, type Asked } from '../../games';
import { KINDS, ORDERS } from './table';

const key = () => keyFor('chess-coach.games.v1');

const OUTCOMES: readonly (GameOutcome | null)[] = ['won', 'lost', 'drew'];

/** What was asked for last in this window, or every game. */
export function askedLast(): Asked {
  try {
    const kept = fields(JSON.parse(window.sessionStorage.getItem(key()) ?? 'null'));
    return {
      outcome: OUTCOMES.find((outcome) => outcome === kept.outcome) ?? EVERY.outcome,
      kind: oneOf<Asked['kind']>(kept.kind, [...KINDS.map(({ value }) => value), 'others'], EVERY.kind),
      seen: flag(kept.seen),
      words: text(kept.words) ?? EVERY.words,
      sort: oneOf(kept.sort, ORDERS.map(({ sort }) => sort), EVERY.sort),
      rising: flag(kept.rising),
    };
  } catch {
    return EVERY; // unreadable, or no storage
  }
}

export function keepAsked(asked: Asked) {
  try {
    window.sessionStorage.setItem(key(), JSON.stringify(asked));
  } catch {
    // It holds for as long as the page is open.
  }
}

// What the page of puzzles knows of the brilliant move of the day as soon as it happens. The server says the same later.
import type { AttemptRequest, AttemptResult, BrilliantPage } from '@/api/types';

import { peek, provide } from '../resource';

type Today = NonNullable<BrilliantPage['today']>;

/** The first try is what counts. Null when it was at another puzzle, or not the first. */
export function resultToday({ set_id: set, result }: Pick<Today, 'set_id' | 'result'>, attempt: Pick<AttemptRequest, 'set_id' | 'result' | 'first_try'>): AttemptResult | null {
  if (set === null || attempt.set_id !== set || result !== null) return null;
  return attempt.result === 'solved' && !attempt.first_try ? 'failed' : attempt.result;
}

function change(next: (today: Today) => Partial<Today> | null) {
  const page = peek<BrilliantPage>('brilliant');
  const now = page?.today && next(page.today);
  if (now) provide('brilliant', { ...page, today: { ...page.today, ...now } });
}

export const todayBegun = (set_id: string) => change(() => ({ set_id }));

export const todayTried = (attempt: AttemptRequest) =>
  change((today) => {
    const result = resultToday(today, attempt);
    return result && { result };
  });

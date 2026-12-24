// A game that was pasted, before it is kept: what it says about itself, and what is still to be asked. Pure.
import type { Color, GameOutcome, GameResult, ReadGame } from '@/api/types';
import { formatDate } from '@/lib/time';

import { plural } from '../../format';

/** Who played, as well as the game says it. */
export const playersOf = ({ white, black }: Pick<ReadGame, 'white' | 'black'>): string => (white || black ? `${white ?? 'Somebody'} against ${black ?? 'somebody'}` : 'A game');

/** "20 Dec 2026" for "2026.12.20", and nothing for a day that is only half known. */
function dayOf(date: string | null): string | null {
  const day = /^(\d{4})\.(\d\d)\.(\d\d)$/.exec(date ?? '');
  // At noon, so that no time zone makes it another day.
  return day ? formatDate(`${day[1]}-${day[2]}-${day[3]}T12:00:00Z`) || null : null;
}

function endOf({ white, black, result }: Pick<ReadGame, 'white' | 'black' | 'result'>): string | null {
  if (result === null) return null;
  if (result === '1/2-1/2') return 'A draw';
  return `${result === '1-0' ? (white ?? 'White') : (black ?? 'Black')} won`;
}

/** Everything else it says, in one line. */
export const factsOf = (read: Pick<ReadGame, 'white' | 'black' | 'result' | 'moves' | 'event' | 'date'>): string =>
  [endOf(read), plural(Math.ceil(read.moves.length / 2), 'move'), read.event, dayOf(read.date)].filter(Boolean).join(', ');

export function outcomeOf(result: GameResult, side: Color): GameOutcome {
  if (result === '1/2-1/2') return 'drew';
  return (result === '1-0') === (side === 'white') ? 'won' : 'lost';
}

/** Which of the two the player was. */
export type Who = Color | 'neither';

/** What the player said about it so far. */
export interface Answers {
  readonly who: Who | null;
  /** Whose eyes to look with, when neither was the player. */
  readonly side: Color;
  readonly result: GameResult | null;
}

export const firstAnswers = ({ yours, result }: Pick<ReadGame, 'yours' | 'result'>): Answers => ({ who: yours, side: 'white', result });

/** The side the review is written for. */
export const sideOf = ({ who, side }: Pick<Answers, 'who' | 'side'>): Color => (who === null || who === 'neither' ? side : who);

/** All that has to be known. */
export type Answered = Answers & { readonly who: Who; readonly result: GameResult };
export const isAnswered = (answers: Answers): answers is Answered => answers.who !== null && answers.result !== null;

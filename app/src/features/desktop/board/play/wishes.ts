// What somebody wants of a new game, and the board it is played on. Pure.
import type { Color } from '@/api/types';

import { OPPONENTS } from '../../engine/steps';
import type { Board, Opponent } from '../../store/model';
import { gameForTwo, gameFrom } from '../../store/play';
import { clockFor, type ClockName } from './clock';

export type Against = Opponent | 'person';

export interface Wishes {
  readonly against: Against;
  readonly side: Color | 'either';
  /** Two people share the board: it turns to whoever is to move. */
  readonly turns: boolean;
  readonly clock: ClockName;
}

export const FIRST_WISHES: Wishes = { against: 'near', side: 'white', turns: false, clock: 'none' };

/** Who can be played against. `near` is the step that fits the player, once it is known. */
export const againstWhom = (near: number | null): readonly { readonly value: Against; readonly label: string; readonly detail: string }[] => [
  ...OPPONENTS.map(({ value, label }) => {
    const step = value === 'near' ? near : value;
    return { value, label, detail: step === null ? '' : `Step ${step}` };
  }),
  { value: 'person', label: 'A person here', detail: 'Same board' },
];

/** `fen` is the position it begins from, or null for the start of a game. `chance` is from 0 to 1. */
export function boardFor(id: string, { against, side, turns, clock }: Wishes, fen: string | null, chance: number): Board {
  const from = fen ?? undefined;
  const time = clockFor(clock);
  if (against === 'person') return gameForTwo(id, { fen: from, clock: time, turns });
  const color = side === 'either' ? (chance < 0.5 ? 'white' : 'black') : side;
  return { ...gameFrom(id, { fen: from, color, clock: time }), opponent: against };
}

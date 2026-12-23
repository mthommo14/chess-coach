// What somebody wants of a new game, and the board it is played on. Pure.
import type { Color } from '@/api/types';

import { OPPONENTS } from '../../engine/steps';
import { START_FEN, type Board, type Opponent } from '../../store/model';
import { gameForTwo, gameFrom, isAgainst, isPlaying, isTwo } from '../../store/play';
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

/** Whether somebody has put this position on the board to play it. A game that went on from it is over with, and the next begins at the start. */
export const isSetUp = (board: Board): boolean =>
  isPlaying(board) && !board.caption && !board.show && board.line.start !== START_FEN && (board.line.moves.length === 0 || !(isAgainst(board) || isTwo(board)));

/** `fen` is the position it begins from, or null for the start of a game. `chance` is from 0 to 1. */
export function boardFor(id: string, { against, side, turns, clock }: Wishes, fen: string | null, chance: number): Board {
  const from = fen ?? undefined;
  const time = clockFor(clock);
  if (against === 'person') return gameForTwo(id, { fen: from, clock: time, turns });
  const color = side === 'either' ? (chance < 0.5 ? 'white' : 'black') : side;
  return { ...gameFrom(id, { fen: from, color, clock: time }), opponent: against };
}

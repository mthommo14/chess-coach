// What somebody wants of a new game, the board it is played on, and the sentence that says it. Pure.
import type { Color, Strength } from '@/api/types';
import { fields } from '@/lib/check';

import { OPPONENTS } from '../../engine/steps';
import { START_FEN, type Board, type Opponent } from '../../store/model';
import { gameForTwo, gameFrom, isAgainst, isPlaying, isTwo } from '../../store/play';
import { CLOCKS, clockFor, type ClockName } from './clock';

export type Against = Opponent | 'person';
/** The position it begins from: that of every game, the one on the board, or one that was set up for it. */
export type From = 'start' | 'here' | 'own';

export interface Wishes {
  readonly against: Against;
  /** Two people share the board: it turns to whoever is to move. */
  readonly turns: boolean;
  readonly clock: ClockName;
}

export const FIRST_WISHES: Wishes = { against: 'near', turns: false, clock: 'none' };

/** What was wanted of the last game, as the browser kept it. One bad field falls back alone. */
export function readWishes(value: unknown): Wishes {
  const { against, turns, clock } = fields(value);
  return {
    against: against === 'person' ? against : (OPPONENTS.find((one) => one.value === against)?.value ?? FIRST_WISHES.against),
    turns: turns === true,
    clock: CLOCKS.find((one) => one.value === clock)?.value ?? FIRST_WISHES.clock,
  };
}

/**
 * How often each step gives away 20 points of win chance or more, from the table in engine/README.md: 25%, 13%, 3%, 1%
 * and none of its moves. The number of a step says nothing to somebody who has not seen the others, and no rating was measured.
 */
const PLAYS: Readonly<Record<number, string>> = {
  1: '1 blunder in 4 moves',
  3: '1 blunder in 8 moves',
  5: '1 blunder in 30 moves',
  7: '1 blunder in 100 moves',
  10: 'It gives nothing away',
};

/** "About as good as you" is only so once enough of the player's own games were looked at. */
const nearWords = (strength: Pick<Strength, 'confidence'> | null): string => (!strength ? '' : strength.confidence ? 'About as good as you' : 'My best guess for you');

/** Who can be played against. `strength` is what is known of the player's own. */
export const againstWhom = (strength: Pick<Strength, 'confidence'> | null): readonly { readonly value: Against; readonly label: string; readonly detail: string }[] => [
  ...OPPONENTS.map(({ value, label }) => ({ value, label, detail: value === 'near' ? nearWords(strength) : (PLAYS[value] ?? '') })),
  { value: 'person', label: 'A person here', detail: 'Two of you at one board' },
];

const WHO: Readonly<Record<Exclude<Against, 'person'>, string>> = {
  near: 'Stockfish near your level',
  1: 'Stockfish at its easiest',
  3: 'a gentle Stockfish',
  5: 'a balanced Stockfish',
  7: 'a strong Stockfish',
  10: 'Stockfish at full strength',
};
const FROM: Readonly<Record<From, string>> = { start: '', here: ', from the position on your board', own: ', from the position you set up' };

function clockWords(name: ClockName): string {
  const { minutes, seconds } = CLOCKS.find((one) => one.value === name)!;
  return minutes === 0 ? 'without a clock' : `with ${minutes} minutes each${seconds ? ` and ${seconds} seconds for every move` : ''}`;
}

/** The game that begins with the next press: "Against Stockfish near your level, without a clock." */
export const wishWords = ({ against, clock }: Wishes, from: From): string =>
  `${against === 'person' ? 'Two of you at one board' : `Against ${WHO[against] ?? 'Stockfish'}`}, ${clockWords(clock)}${FROM[from]}.`;

/** Whether somebody has put this position on the board to play it. A game that went on from it is over with, and the next begins at the start. */
export const isSetUp = (board: Board): boolean =>
  isPlaying(board) && !board.caption && !board.show && board.line.start !== START_FEN && (board.line.moves.length === 0 || !(isAgainst(board) || isTwo(board)));

/** `side` is the player's, and of two people the one who sits at the foot of the board. `fen` is null for the start of a game. */
export function boardFor(id: string, { against, turns, clock }: Wishes, side: Color, fen: string | null): Board {
  const from = fen ?? undefined;
  const time = clockFor(clock);
  if (against !== 'person') return { ...gameFrom(id, { fen: from, color: side, clock: time }), opponent: against };
  const board = gameForTwo(id, { fen: from, clock: time, turns });
  return turns ? board : { ...board, orientation: side };
}

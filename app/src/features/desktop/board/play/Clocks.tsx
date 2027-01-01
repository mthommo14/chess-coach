// The clock of a side, beside its name.
import { useSyncExternalStore } from 'react';

import type { Color } from '@/api/types';

import { colorName, turnOf, type Board, type Clock } from '../../store/model';
import { isGame, isTwo, playFen } from '../../store/play';
import { clockText, leftOf } from './clock';

const SHORT_MS = 20_000;

function often(tick: () => void) {
  const timer = setInterval(tick, 200);
  return () => clearInterval(timer);
}

/** What a side has left. `fen` is the position the game has reached: the time of the side to move runs. */
export function Time({ clock, side, fen }: { readonly clock: Clock; readonly side: Color; readonly fen: string }) {
  const turn = turnOf(fen);
  // Whole seconds, so that nothing is drawn between them.
  const seconds = () => Math.ceil(leftOf(clock, side, turn, Date.now()) / 1000);
  const left = useSyncExternalStore(often, seconds, seconds) * 1000;
  return (
    <span className={`clock${side === turn ? ' on' : ''}${left <= SHORT_MS ? ' short' : ''}`} role="timer" aria-label={`${colorName(side)} has ${clockText(left)} left`}>
      {clockText(left)}
    </span>
  );
}

/** Says once that the time gets short, which the clock shows by its colour. Of Stockfish's time only the clock speaks. */
export function ShortOfTime({ board }: { readonly board: Board }) {
  const clock = board.subject.kind === 'play' && isGame(board) ? board.subject.clock : null;
  const two = isTwo(board);
  const words = () => {
    if (!clock) return '';
    const turn = turnOf(playFen(board));
    const short = (['white', 'black'] as const).filter((side) => (two || side === board.side) && leftOf(clock, side, turn, Date.now()) <= SHORT_MS);
    return short.map((side) => `${two ? `${colorName(side)} has` : 'You have'} less than ${SHORT_MS / 1000} seconds left.`).join(' ');
  };
  return <span className="sr-only" role="status">{useSyncExternalStore(often, words, words)}</span>;
}

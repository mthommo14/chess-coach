// The two clocks of a game, over the board.
import { useSyncExternalStore } from 'react';

import type { Color } from '@/api/types';

import { colorName, turnOf, type Clock } from '../../store/model';
import { SideSquare } from '../../ui';
import { clockText, leftOf } from './clock';

const SHORT_MS = 20_000;

function often(tick: () => void) {
  const timer = setInterval(tick, 200);
  return () => clearInterval(timer);
}

/** `fen` is the position the game has reached: the time of the side to move runs. */
export function Clocks({ clock, fen }: { readonly clock: Clock; readonly fen: string }) {
  const turn = turnOf(fen);
  return (
    <span className="clocks">
      <Time clock={clock} side="white" turn={turn} />
      <Time clock={clock} side="black" turn={turn} />
    </span>
  );
}

function Time({ clock, side, turn }: { readonly clock: Clock; readonly side: Color; readonly turn: Color }) {
  // Whole seconds, so that nothing is drawn between them.
  const seconds = () => Math.ceil(leftOf(clock, side, turn, Date.now()) / 1000);
  const left = useSyncExternalStore(often, seconds, seconds) * 1000;
  return (
    <span className={`clock${side === turn ? ' on' : ''}${left <= SHORT_MS ? ' short' : ''}`} role="timer" aria-label={`${colorName(side)} has ${clockText(left)} left`}>
      <SideSquare color={side} />
      {clockText(left)}
    </span>
  );
}

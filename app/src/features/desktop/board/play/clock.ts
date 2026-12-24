// The clock of a game: what each side has left, when it runs, and what it says. Pure. What has been used is only written
// down when a move is made or the clock stops, so it is exact however seldom it is looked at.
import type { Color } from '@/api/types';

import type { Clock } from '../../store/model';

const MINUTE = 60_000;

/** The clocks to choose from, in minutes for each side, and the seconds that a move adds. */
export const CLOCKS = [
  { value: 'none', label: 'None', minutes: 0, seconds: 0 },
  { value: '5', label: '5', minutes: 5, seconds: 0 },
  { value: '10', label: '10', minutes: 10, seconds: 0 },
  { value: '15', label: '15 + 10 s', minutes: 15, seconds: 10 },
  { value: '30', label: '30', minutes: 30, seconds: 0 },
] as const;
export type ClockName = (typeof CLOCKS)[number]['value'];

export const clockOf = ({ minutes, seconds }: { readonly minutes: number; readonly seconds: number }): Clock => freshClock({ base: minutes * MINUTE, add: seconds * 1000 });

export function clockFor(name: ClockName): Clock | null {
  const time = CLOCKS.find((one) => one.value === name)!;
  return time.minutes === 0 ? null : clockOf(time);
}

/** The same clock at the start of a game. */
export const freshClock = ({ base, add }: Pick<Clock, 'base' | 'add'>): Clock => ({ base, add, white: base, black: base, since: null });

export const leftOf = (clock: Clock, side: Color, turn: Color, now: number): number =>
  Math.max(0, clock[side] - (side === turn && clock.since !== null ? Math.max(0, now - clock.since) : 0));

export const startClock = (clock: Clock, now: number): Clock => (clock.since === null ? { ...clock, since: now } : clock);

/** It stands, and what the side to move has used is taken off. */
export const stopClock = (clock: Clock, turn: Color, now: number): Clock => (clock.since === null ? clock : { ...clock, [turn]: leftOf(clock, turn, turn, now), since: null });

/** `mover` has made a move, so the other side's time runs. A move that was made while it stood has used nothing. */
export function pressClock(clock: Clock, mover: Color, now: number): Clock {
  if (clock.since === null) return clock;
  return { ...clock, [mover]: leftOf(clock, mover, mover, now) + clock.add, since: now };
}

/** The side that has no time left, or null. */
export const outOfTime = ({ white, black }: Clock): Color | null => (white <= 0 ? 'white' : black <= 0 ? 'black' : null);

/** "9:41". The last second is there until it is over. */
export function clockText(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

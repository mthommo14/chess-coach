// Where things stand in the chart of accuracy: a spot for each game, one after another, and the average that runs through
// them. All in percent of the picture, across and down from its top. Pure.
import type { ProgressGame } from '@/api/types';
import { formatDate } from '@/lib/time';

import { dayText, lowerFirst } from '../../format';

export interface Spot {
  readonly left: number;
  readonly top: number;
}

/** The accuracy at a height, for the lines across. */
export interface Level extends Spot {
  readonly value: number;
}

const HIGHEST = 100;
/** The least that the height stands for, so that a small difference does not look like a large one. */
const LEAST_SPAN = 20;
const MOST_LEVELS = 6;

/** Every game down to here has its true height. */
const ALL_FROM = 40;
/** One game in so many may be left under the picture, and one of fewer. */
const ONE_IN = 20;
/** Too few to leave one out. */
const FEW = 5;

/** The worst game that the picture makes room for. For a very bad one now and then it does not, or all the others would be pressed together at the top. */
function worstOf(games: readonly Pick<ProgressGame, 'accuracy'>[]): number {
  const rising = games.map(({ accuracy }) => accuracy).sort((a, b) => a - b);
  const [worst = HIGHEST] = rising;
  if (worst >= ALL_FROM || rising.length < FEW) return worst;
  return Math.min(ALL_FROM, rising[Math.max(1, Math.floor(rising.length / ONE_IN))]!);
}

/** The lowest accuracy that the picture shows, and the lines across it from there up to 100. */
export function levelsOf(games: readonly Pick<ProgressGame, 'accuracy'>[]): readonly Level[] {
  const worst = worstOf(games);
  const lowest = Math.max(0, Math.min(HIGHEST - LEAST_SPAN, Math.floor(worst / 10) * 10));
  const step = (HIGHEST - lowest) / 10 < MOST_LEVELS ? 10 : 20;
  const levels = [];
  for (let value = HIGHEST; value >= lowest; value -= step) levels.push(value);
  // Every line but the last has a whole step under it.
  if (levels.at(-1)! > lowest) levels.push(levels.at(-1)! - step);
  const bottom = levels.at(-1)!;
  return levels.map((value) => ({ value, left: 0, top: ((HIGHEST - value) / (HIGHEST - bottom)) * 100 }));
}

const heightIn = (levels: readonly Level[]) => {
  const bottom = levels.at(-1)!.value;
  return (accuracy: number) => ((HIGHEST - Math.max(bottom, Math.min(HIGHEST, accuracy))) / (HIGHEST - bottom)) * 100;
};
/** Games stand as far apart as each other: a week without one is no gap. */
const across = (index: number, count: number) => ((index + 0.5) / count) * 100;

export function spotsOf(games: readonly Pick<ProgressGame, 'accuracy'>[], levels: readonly Level[]): readonly Spot[] {
  const down = heightIn(levels);
  return games.map(({ accuracy }, index) => ({ left: across(index, games.length), top: down(accuracy) }));
}

/** The lowest line when a game lies under it, for what its arrow means. */
export function underOf(games: readonly Pick<ProgressGame, 'accuracy'>[]): number | null {
  const bottom = levelsOf(games).at(-1)!.value;
  return games.some(({ accuracy }) => accuracy < bottom) ? bottom : null;
}

// ---------- the average ----------

export interface Average extends Spot {
  readonly value: number;
  /** The edges of the range that the true average lies in, nineteen times in twenty. */
  readonly over: number;
  readonly under: number;
}

/** Student's t for the 95% range of an average of twenty, as in engine/src/chess_coach/progress.py. */
const T_OF_TWENTY = 2.093;

/** After each game the average of the last `each`. It begins where there are so many. */
export function averageOf(games: readonly Pick<ProgressGame, 'accuracy'>[], each: number, levels: readonly Level[]): readonly Average[] {
  const down = heightIn(levels);
  return games.slice(each - 1).map((_, index) => {
    const some = games.slice(index, index + each).map(({ accuracy }) => accuracy);
    const value = some.reduce((sum, one) => sum + one, 0) / each;
    const spread = some.reduce((sum, one) => sum + (one - value) ** 2, 0) / (each - 1);
    const margin = T_OF_TWENTY * Math.sqrt(spread / each);
    return { value, left: across(index + each - 1, games.length), top: down(value), over: down(value + margin), under: down(value - margin) };
  });
}

// ---------- the days under it ----------

interface Tick {
  readonly left: number;
  readonly label: string;
}

/** Two of the widest, such as "25 May", need so much of the width on the narrowest phone, and more with a year. */
const APART = 23;
const APART_YEARS = 32;
/** The last one stands so far from the end, or it would run into the number there. */
const FROM_END = 6;
const MONTH_MS = 30 * 24 * 60 * 60 * 1000;

/** The months where they begin, or a few days when there are not three of them. */
export function ticksOf(games: readonly Pick<ProgressGame, 'ended_at'>[]): readonly Tick[] {
  if (games.length === 0) return [];
  const parts = games.map(({ ended_at }) => formatDate(ended_at).split(' '));
  const years = new Set(parts.map(([, , year]) => year)).size > 1;
  const long = Date.parse(games.at(-1)!.ended_at) - Date.parse(games[0]!.ended_at) > 3 * MONTH_MS;
  const apart = long && years ? APART_YEARS : APART;
  const ticks: Tick[] = [];
  parts.forEach(([day, month, year], index) => {
    const before = parts[index - 1];
    const begins = long ? before !== undefined && before[1] !== month : before?.[0] !== day || before?.[1] !== month;
    const left = across(index, games.length);
    if (!begins || (ticks.length > 0 && left - ticks.at(-1)!.left < apart) || left > 100 - FROM_END) return;
    ticks.push({ left, label: long ? (years ? `${month} ${year}` : month!) : `${day} ${month}` });
  });
  return ticks;
}

// ---------- the one that is meant ----------

/** The game nearest to a place in a picture of `wide` by `high`: across counts for more, since games stand in that order. */
export function nearest(spots: readonly Spot[], left: number, top: number, wide: number, high: number): number {
  let best = 0;
  let least = Number.POSITIVE_INFINITY;
  spots.forEach((spot, index) => {
    const far = Math.hypot((spot.left - left) * wide, ((spot.top - top) * high) / 4);
    if (far >= least) return;
    least = far;
    best = index;
  });
  return best;
}

/** Where a key leads from a game; null when it is not for the chart. */
export function gameAfter(key: string, from: number, count: number): number | null {
  const to = { ArrowLeft: from - 1, ArrowRight: from + 1, ArrowDown: from - 1, ArrowUp: from + 1, PageDown: from - 10, PageUp: from + 10, Home: 0, End: count - 1 }[key];
  return to === undefined ? null : Math.max(0, Math.min(count - 1, to));
}

const RESULTS = { won: 'Won', lost: 'Lost', drew: 'Drawn' } as const;
/** "Won, 22 December" */
export const resultWords = ({ outcome, ended_at }: Pick<ProgressGame, 'outcome' | 'ended_at'>, now?: Date): string => `${RESULTS[outcome]}, ${lowerFirst(dayText(ended_at, now))}`;

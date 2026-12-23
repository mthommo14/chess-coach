// Openings to choose a lesson from: the ones the player meets most, then others that suit a club player. Pure.
import type { Color, GameSummary } from '@/api/types';

export interface Opening {
  readonly name: string;
  /** The side the player has. */
  readonly side: Color;
}

const IDEAS: readonly Opening[] = [
  { name: 'Italian Game', side: 'white' },
  { name: 'Scotch Game', side: 'white' },
  { name: 'London System', side: 'white' },
  { name: "Queen's Gambit", side: 'white' },
  { name: 'Vienna Gambit', side: 'white' },
  { name: 'Caro-Kann Defense', side: 'black' },
  { name: 'French Defense', side: 'black' },
  { name: "King's Indian Defense", side: 'black' },
];

/** Catch-all names, such as "King's Pawn Opening", are no subject for a lesson. */
const NO_SUBJECT = /\bPawn (?:Opening|Game)\b|^(?:Undefined|Unknown)|^(?:Uncommon|Irregular)/;
/** One game is no habit. */
const LEAST = 2;
const MOST = 12;

const familyOf = (opening: string) => opening.split(':')[0]!;

/** What to offer: the openings of these games, the most played first, then the ideas. Those with a lesson are left out. */
export function toLearn(games: readonly Pick<GameSummary, 'opening' | 'color'>[], taught: readonly Opening[]): readonly Opening[] {
  const counts = new Map<string, { readonly opening: Opening; games: number }>();
  for (const { opening, color } of games) {
    if (!opening || NO_SUBJECT.test(opening)) continue;
    const one = { name: familyOf(opening), side: color };
    const key = `${one.side} ${one.name}`;
    const entry = counts.get(key) ?? { opening: one, games: 0 };
    entry.games += 1;
    counts.set(key, entry);
  }
  const met = [...counts.values()].filter((one) => one.games >= LEAST).sort((a, b) => b.games - a.games);
  const known = new Set<string>(taught.map((one) => one.name));
  const names = new Set<string>();
  return [...met.map((one) => one.opening), ...IDEAS]
    .filter(({ name }) => !known.has(name) && !names.has(name) && names.add(name))
    .slice(0, MOST);
}

/** What the player asks the coach for. */
export const lessonRequest = ({ name, side }: Opening) => `Teach me the ${name} as ${side === 'white' ? 'White' : 'Black'}.`;

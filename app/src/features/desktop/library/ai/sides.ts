// "Opus 5.6 against Stockfish 8", typed on the page of AI games, as the two sides it names. Pure.
import type { Player, Sides } from './words';

interface Named {
  readonly id: string;
  readonly from: number;
  readonly to: number;
}

const ME = /\b(?:me|myself|i|you)\b/g;
const STOCKFISH = /\bstockfish(?:,?\s*(?:at\s+)?(?:step|level)?\s*(10|[1-9])(?![\d.]))?/g;

/** Everybody who is named, in the order of the words. A model without its number is the newest of that name. */
function named(words: string, players: readonly Player[]): Named[] {
  const all = (pattern: RegExp, id: (match: RegExpExecArray) => string): Named[] => [...words.matchAll(pattern)].map((match) => ({ id: id(match), from: match.index, to: match.index + match[0].length }));
  const models = players.filter(({ kind }) => kind === 'claude').map(({ id, name }) => ({ id, name: name.toLowerCase().split(' ') }));
  const families = [...new Set(models.map(({ name }) => name[0]!))];
  const found = families.flatMap((family) => {
    const own = models.filter(({ name }) => name[0] === family);
    return all(new RegExp(`\\b(?:claude[\\s-]+)?${family}(?:[\\s-]*(\\d+(?:[.-]\\d+)?))?`, 'g'), ([, version]) => (version ? (own.find(({ name }) => name[1] === version.replace('-', '.'))?.id ?? '') : own[0]!.id));
  });
  return [...found, ...all(STOCKFISH, ([, step]) => `stockfish-${step ?? 10}`), ...all(ME, () => 'you')].sort((a, b) => a.from - b.from);
}

/** A question about two of them is a question for the coach. */
const ASKS = /^(?:why|how|who|what|when|which|is|are|was|were|does|did|has|have)\b/;
const JOINS = /\b(?:v|vs|versus|against|and|plays?|playing|with|to)\b/;

/** The sides of the game somebody asks for, White first unless they say otherwise. Null when the words are about something else. */
export function sidesIn(typed: string, players: readonly Player[]): Sides | null {
  const words = typed.trim().toLowerCase();
  const all = named(words, players);
  // "Can you let Opus play Stockfish" is about those two.
  const [first, second, more] = all.length > 2 ? all.filter(({ id }) => id !== 'you') : all;
  if (ASKS.test(words) || !first || !second || more || !JOINS.test(words.slice(first.to, second.from))) return null;
  const known = (id: string) => players.some((player) => player.id === id);
  if (!known(first.id) || !known(second.id) || (first.id === 'you' && second.id === 'you')) return null;
  const turned = /\b(?:as|with|has) black\b/.test(words.slice(first.to, second.from)) || /\b(?:as|with|has) white\b/.test(words.slice(second.to));
  return turned ? { white: second.id, black: first.id } : { white: first.id, black: second.id };
}

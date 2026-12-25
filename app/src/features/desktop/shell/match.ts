// How well something is called what was typed: whole words before the starts of words, and those before what is only
// written about it. Pure.

/** Words that say nothing about what somebody looks for, as long as there are others. */
const EMPTY = new Set(['a', 'an', 'the', 'my', 'your', 'me']);

const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f'’]/g, '').toLowerCase();

/** British and American names of an opening are one. */
const spelt = (word: string) => word.replace(/^defens/, 'defenc');

/** What the same names were cut into, because all of them are looked through again with each letter. */
const cut = new Map<string, readonly string[]>();
const MOST_CUT = 5000;

/** "The King's Indian Défense" is kings, indian and defence. */
export function wordsOf(text: string): readonly string[] {
  const known = cut.get(text);
  if (known) return known;
  const all = plain(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(spelt);
  const telling = all.filter((word) => !EMPTY.has(word));
  const words = telling.length > 0 ? telling : all;
  if (cut.size >= MOST_CUT) cut.clear();
  cut.set(text, words);
  return words;
}

/** "Pins" is what "pin" asks for. */
const one = (word: string) => (word.length > 3 && word.endsWith('s') ? word.slice(0, -1) : word);
const same = (a: string, b: string) => a === b || one(a) === one(b);

/** How many letters may be wrong in a word of this length. */
const slips = (length: number) => (length < 5 ? 0 : length < 8 ? 1 : 2);

/** Whether one word is another with a slip or two in it: "sicillian". Hardly anybody slips at the first letter, and "ambit" is another word than "gambit". */
function isSlip(typed: string, word: string): boolean {
  const most = slips(typed.length);
  if (most === 0 || typed[0] !== word[0] || Math.abs(typed.length - word.length) > most) return false;
  let row = Array.from({ length: word.length + 1 }, (_, index) => index);
  for (let i = 1; i <= typed.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= word.length; j += 1) next.push(Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (typed[i - 1] === word[j - 1] ? 0 : 1)));
    row = next;
  }
  return row[word.length]! <= most;
}

/** From the best: it is its name, its name begins with it, it is in its name, the same with the start of a word, and it is only written about it. */
export const FIT = { name: 6, begins: 5, whole: 4, startBegins: 3, start: 2, about: 1, none: 0 } as const;

function fitOf(typed: readonly string[], name: string): number {
  const words = wordsOf(name);
  if (typed.every((word) => words.some((other) => same(word, other)))) {
    if (words.length === typed.length) return FIT.name;
    return same(typed[0]!, words[0]!) ? FIT.begins : FIT.whole;
  }
  if (typed.every((word) => words.some((other) => other.startsWith(word)))) return words[0]!.startsWith(typed[0]!) ? FIT.startBegins : FIT.start;
  return FIT.none;
}

/** How well what was typed fits something with these names. `about` is what else is written of it. */
export function fit(typed: string, names: readonly string[], ...about: readonly (string | null | undefined)[]): number {
  const words = wordsOf(typed);
  if (words.length === 0) return FIT.none;
  const best = Math.max(FIT.none, ...names.filter(Boolean).map((name) => fitOf(words, name)));
  if (best > FIT.none) return best;
  const all = [...names, ...about].flatMap((text) => (text ? wordsOf(text) : []));
  return words.every((word) => all.some((other) => other.startsWith(word) || isSlip(word, other))) ? FIT.about : FIT.none;
}

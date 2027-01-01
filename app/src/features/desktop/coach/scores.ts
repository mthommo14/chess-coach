// How good a position is, where the coach's words say it: as somebody's chance to win ("you have 62%", "38% for Black"),
// or in an older conversation as White's score in pawns ("+2.9", "-0.8"). Each can say in words what it means, and has the
// colour of good or bad news for the player. A percentage that is not surely a chance, or not surely whose, stays a word:
// most of the others are of games, of puzzles or an accuracy. Pure.
import type { Color } from '@/api/types';

import { barPercent, chanceOf, evaluationWords, standingWords } from '../format';
import type { Grade } from '../reviewModel';

export interface Score {
  /** Where it stands in the text. */
  readonly from: number;
  readonly to: number;
  /** As it is printed, with a real minus sign. */
  readonly text: string;
  /** "White is a little better". */
  readonly says: string;
  /** Null while it is about level, and where the player has fallen to a chance that is still a good one. */
  readonly news: 'good' | 'bad' | null;
}

const NUMBER = /(?<pawns>(?<![\w.,])[+\u2212-]\d{1,2}\.\d{1,2}(?![\d%]|\.\d))|(?<![\w.,+\u2212-])(?<percent>\d{1,3}(?:\.\d+)?)%/g;
/** As far from the middle a side is a little better: the same as in `standingWords`. */
const LEVEL = 5;

const SIDE = 'they|them|white|black|(?:your|the) opponent';
const PERCENT = String.raw`\d{1,3}(?:\.\d+)?%`;
/** What may stand between "you" and the number: "you would still have about", "takes you from 62% to". */
const BETWEEN =
  'have|has|had|would|will|still|now|then|only|just|about|around|roughly|nearly|almost|even|and|an?|at|from|with|to|on|is|are|was|were|be|go|goes|went|falls?|fell|drops?|dropped|down|up|stays?|stayed|keeps?|kept|gets?|got|stand|level';
const HAS = new RegExp(String.raw`\b(?<who>you|yours?|theirs?|${SIDE})(?:['\u2019](?:ve|d|re|s))?(?:[\s,:(]+(?:${BETWEEN}|${PERCENT}))*[\s:(]+$`, 'i');
/** "62% chance for White". */
const FOR = new RegExp(String.raw`^(?:\s(?:win(?:ning)?\s)?chances?)?(?:\s(?:to win|of winning))?\sfor\s(?<who>you|${SIDE})\b`, 'i');
/** "Your win chance", "the chance for Black", with the number further on in the sentence. */
const CHANCE = new RegExp(String.raw`\b(?<who>your|their|(?:white|black|(?:your|the) opponent)['\u2019]s)\s(?:win(?:ning)?\s)?chances?\b|\bchances?\s(?:for\s|\()(?<whose>you|${SIDE})\b`, 'gi');
/** What may follow the number after "you have": "you have 62% of the points" and "62% accuracy" are something else. */
const GOES_ON = /^(?:$|\s*[.,;:!?)\]/\u2013\u2014-]|\s(?:(?:win(?:ning)?\s)?chances?(?!\sof\s(?!winning))|to|and|but|now|here|there|after|before|instead|if|when|while|where|or|against|with(?!\s(?:white|black|the)\b))\b)/i;
/** A difference: "fell by 20%", "20% lower". */
const BY = /\bby\s(?:about\s|only\s|just\s|around\s)?$/i;
const THAN = /^\s(?:of|less|more|lower|higher|worse|better)\b/i;
const SOMETHING_ELSE = /\baccura|\bpuzzles\b|\bgames\b|\brates?\b|\bdraws\b/i;
/** The dot of "9. Bh6" ends none. */
const SENTENCE = /(?<!\d)[.!?]["'\u201d)\]]*\s|\n\n/;

/** What stands between the two numbers of a change: "from 78% to about 57%", "78% before it; now you have 57%". */
const TO = /^(?:\s[a-z]+){0,4}\sto(?:\s[a-z]+){0,4}\s$|\bbefore it; now\b/i;

/** Who has the chance that stands between `before` and `after`, or null. */
function whose(before: string, after: string, side: Color): Color | null {
  const sentence = before.split(SENTENCE).at(-1)!;
  if (SOMETHING_ELSE.test(sentence) || SOMETHING_ELSE.test(after.split(SENTENCE)[0]!)) return null;
  if (BY.test(sentence) || THAN.test(after)) return null;
  const { who = null, whose = null } =
    FOR.exec(after)?.groups ?? (GOES_ON.test(after) ? HAS.exec(sentence)?.groups : undefined) ?? [...sentence.matchAll(CHANCE)].at(-1)?.groups ?? {};
  const named = (who ?? whose)?.toLowerCase();
  if (named === undefined) return null;
  if (/^(?:white|black)/.test(named)) return named.startsWith('white') ? 'white' : 'black';
  return /^you(?:rs?)?$/.test(named) === (side === 'white') ? 'white' : 'black';
}

const newsOf = (white: number, side: Color): Score['news'] => (Math.abs(white - 50) < LEVEL ? null : white > 50 === (side === 'white') ? 'good' : 'bad');

/** Every chance and score in the words. `under` is the head of the column when they are a cell of a table. */
export function scoresIn(text: string, side: Color, under = ''): readonly Score[] {
  const head = /\bchance/i.test(under) ? `${under}: ` : '';
  const found: Score[] = [];
  let last: { readonly to: number; readonly mine: number } | null = null;
  const add = (score: Omit<Score, 'news'>, white: number) => {
    const mine = side === 'white' ? white : 100 - white;
    const news = newsOf(white, side);
    const fell = last !== null && mine < last.mine && TO.test(text.slice(last.to, score.from));
    found.push({ ...score, news: fell && news === 'good' ? null : news });
    last = { to: score.to, mine };
  };
  for (const { index: from, 0: written, groups } of text.matchAll(NUMBER)) {
    const at = { from, to: from + written.length };
    if (groups!.pawns) {
      const cp = Math.round(Number(written.slice(1)) * 100) * (written[0] === '+' ? 1 : -1);
      const { white, black } = chanceOf(cp);
      const chance = white < black ? `${black}% for Black` : `${white}% for White`;
      add({ ...at, text: written.replace('-', '\u2212'), says: `${evaluationWords(cp)}: ${chance}` }, barPercent(cp));
      continue;
    }
    const percent = Number(groups!.percent);
    const has = percent > 100 ? null : whose(head + text.slice(0, from), text.slice(at.to), side);
    if (!has) continue;
    const white = has === 'white' ? percent : 100 - percent;
    add({ ...at, text: written, says: standingWords(white) }, white);
  }
  return found;
}

const GRADES: Readonly<Record<string, Grade>> = {
  brilliant: 'brilliant', great: 'great', best: 'best', excellent: 'excellent', good: 'good',
  inaccuracy: 'inaccuracy', mistake: 'mistake', miss: 'miss', blunder: 'blunder',
};

/** What a cell of a table says of a move when it says nothing else: "Mistake", "Best move". */
export const gradeIn = (cell: string): Grade | null => GRADES[/^(?:an? )?(\w+)(?: move)?\.?$/i.exec(cell.trim())?.[1]?.toLowerCase() ?? ''] ?? null;

// What the page of progress says, and no more than the numbers can carry. Pure.
import type { Beginning, LostPart, PlayerDetails, PlayerSite, ProgressMistake, ProgressReport, PuzzleStart, PuzzleStarts } from '@/api/types';

import { lowerFirst, plural } from '../../format';
import { speedName } from '../../shell/first/link';
import { THEMES } from '../../themes';

/** How far apart two groups of twenty have to be: chance does that less than once in thirty times. */
const NOT_LUCK = 8;

/** "left a piece hanging", for after "you". */
const didWhat = ({ title }: Pick<ProgressMistake, 'title'>): string => lowerFirst(title);

// ---------- the first sentence ----------

/** What the buttons under it do: work on the mistake, look at more games, begin with a first one, or count another kind. */
export type Does = 'work' | 'look' | 'begin' | 'kind';

export interface Lead {
  readonly lead: string;
  readonly about: string | null;
  readonly does: Does;
  /** The mistake it is about, which the board shows. */
  readonly mistake: ProgressMistake | null;
}

/** "in 6 of your last 20 games" */
function inHowMany(affected: number, games: number): string {
  if (affected === 0) return `in none of your last ${games} games`;
  return affected === games ? `in all of your last ${games} games` : `in ${affected} of your last ${games} games`;
}

function before({ recent, previous, games_needed: needed }: NonNullable<ProgressReport['trend']>): string {
  if (!recent || !previous) return `There are no ${needed} before them yet to compare with.`;
  const same = recent.affected === previous.affected;
  const was = `It was ${previous.affected === 0 ? 'none' : previous.affected} of the ${previous.games} before${same ? ' as well' : ''}.`;
  return same || Math.abs(recent.affected - previous.affected) >= NOT_LUCK ? was : `${was} That can still be luck.`;
}

/**
 * `here` is how many games of the kind that counts are here, looked at or not. `looked` is how many of any kind were. Where
 * no computer can fetch a game or look at one, only puzzles count.
 */
export function leadOf(report: Pick<ProgressReport, 'analysed_games' | 'games_needed' | 'mistakes' | 'trend' | 'time_class'>, here: number, all: number, looked: number, site: PlayerSite | null, fetches = true): Lead {
  const { analysed_games: seen, games_needed: needed, mistakes, trend } = report;
  const kind = speedName(report.time_class, site);
  const mistake = mistakes.find(({ pattern }) => pattern === trend?.pattern) ?? mistakes[0] ?? null;
  if (seen === 0) {
    if (!fetches) return { lead: 'Your puzzles count here.', about: 'With each one you solve I see better which ideas you know. Games against Stockfish do not count.', does: 'begin', mistake: null };
    if (all === 0) return { lead: 'No games to count yet.', about: 'I show here what costs you most, once your own games are here. Those against Stockfish do not count.', does: 'begin', mistake: null };
    if (here === 0) return { lead: `There are no ${kind} games here yet.`, about: 'This page counts one kind of game, and you can say which.', does: 'kind', mistake: null };
    return { lead: `I have not looked at your ${looked > 0 ? `${kind} ` : ''}${here === 1 ? 'game' : 'games'} yet.`, about: `It takes ${needed} of them to see a pattern.`, does: 'look', mistake: null };
  }
  if (seen < needed) {
    const hint = mistake ? `A first hint: you ${didWhat(mistake)} in ${mistake.games} of them. That can still be luck.` : 'I have found no costly mistake in them so far.';
    return { lead: `${seen} of the ${needed} games it takes to see a pattern.`, about: hint, does: 'look', mistake };
  }
  if (!mistake) return { lead: `I found no costly mistake in the ${seen} games I have looked at.`, about: null, does: 'look', mistake: null };
  if (!trend?.recent) return { lead: `You ${didWhat(mistake)} in ${mistake.games} of ${seen} games.`, about: null, does: 'work', mistake };
  return { lead: `You ${didWhat(trend)} ${inHowMany(trend.recent.affected, trend.recent.games)}.`, about: before(trend), does: 'work', mistake };
}

/** What the button says that has Stockfish look at `more` games, of the `here` there are. */
export function lookWords(more: number, seen: number, here: number): string {
  if (seen > 0) return `Look at ${more.toLocaleString('en')} more`;
  if (more < here) return more === 1 ? 'Look at the newest' : `Look at the newest ${more.toLocaleString('en')}`;
  return here === 1 ? 'Look at it' : 'Look at them';
}

/** Which games are counted, where others were looked at too. */
export const countedOnly = ({ analysed_games: seen, time_class: kind }: Pick<ProgressReport, 'analysed_games' | 'time_class'>, player: Pick<PlayerDetails, 'analysed_games' | 'site'> | null): string | null =>
  player && player.analysed_games > seen ? `Only your ${speedName(kind, player.site)} games count here.` : null;

// ---------- accuracy ----------

/** Under the chart of `count` games. Of one group of them there is only the group itself to say, and of fewer nothing yet. */
export function accuracyWords({ blocks, says, games_each: each }: ProgressReport['over_time'], count: number): string {
  const [one] = blocks;
  if (!one) return `The average is drawn from ${each} games on, and there ${count === 1 ? 'is one' : `are ${count}`} so far.`;
  return says ?? `Your last ${each} games were ${one.accuracy.toFixed(0)} accurate on average, give or take ${one.margin.toFixed(0)}. There are no ${each} before them yet to compare with.`;
}

/** Said until it is put away, to who knew the numbers from before (`told.ts`). */
export const STRICTER = 'Accuracy is now counted more strictly, for all your games. You did not get worse.';

// ---------- mistakes ----------

/** "In 31 of 230 games" */
export const oftenWords = ({ games }: Pick<ProgressMistake, 'games'>, analysed: number): string => `In ${games.toLocaleString('en')} of ${plural(analysed, 'game')}`;

/** "In 31 of 230 games, 19% of what you gave away" */
export function costWords(mistake: Pick<ProgressMistake, 'games' | 'share_of_loss'>, analysed: number): string {
  const share = Math.round(mistake.share_of_loss * 100);
  return `${oftenWords(mistake, analysed)}${share >= 1 ? `, ${share}% of what you gave away` : ''}`;
}

/** The mistakes of the last `last` games alone, the costliest there first, and how many games that is. All of them for null. */
export function mistakesOf({ mistakes, analysed_games: all, lately = [] }: Pick<ProgressReport, 'mistakes' | 'analysed_games' | 'lately'>, last: number | null) {
  const few = lately.find(({ games }) => games === last);
  if (!few) return { mistakes, games: all };
  return { mistakes: few.mistakes.flatMap((count) => mistakes.filter(({ pattern }) => pattern === count.pattern).map((one) => ({ ...one, ...count }))), games: few.games };
}

/** Under the mistakes of the last games: when there are none, and when there are too few games to go by. */
export function latelyWords(mistakes: number, games: number, needed: number): string | null {
  if (mistakes === 0) return `No costly mistake in your last ${plural(games, 'game')}.`;
  return games < needed ? `Only ${plural(games, 'game')}, so this is a first hint and can still be luck.` : null;
}

/** "14 of 20 the first time, and a good move in 2 more" */
export function ratesWords({ rate, tried, first_try: first, good = 0 }: ProgressReport['puzzles']): string {
  const others = good > 0 ? `, and a good move in ${good} more` : '';
  return `${rate === null ? `${plural(tried, 'puzzle')} so far` : `${first} of ${tried} the first time`}${others}`;
}

const WHEN: Readonly<Record<string, string>> = {
  opening: 'in the opening',
  middlegame: 'in the middlegame',
  endgame: 'in the endgame',
  under_a_minute: 'with less than a minute left',
  played_instantly: 'when you moved at once',
  after_a_long_think: 'after a long think',
  while_ahead: 'while you were ahead',
  while_behind: 'while you were behind',
  right_after_their_mistake: 'right after a mistake of theirs',
};
/** Fewer than this say nothing about when it happens. */
const FEW = 5;

/** How often it was, what it cost, and when: "Of these, 18 came right after a mistake of theirs and 16 while you were ahead." */
export function factsOf({ count, games, share_of_loss: share, often }: Pick<ProgressMistake, 'count' | 'games' | 'share_of_loss' | 'often'>, analysed: number, kind: string): readonly string[] {
  const facts = [`${plural(count, 'time')}, in ${games.toLocaleString('en')} of the ${plural(analysed, `${kind} game`)} I have looked at.`];
  if (share >= 0.01) facts.push(`That is ${Math.round(share * 100)}% of all the win chance your mistakes gave away.`);
  // What is so of every one of them is in its name already.
  const when = often.filter((one) => WHEN[one.context] !== undefined && one.count < count && one.count * 4 >= count).slice(0, 2);
  if (count >= FEW && when.length > 0) facts.push(`Of these, ${when.map((one, index) => `${one.count}${index === 0 ? ' came' : ''} ${WHEN[one.context]}`).join(' and ')}.`);
  return facts;
}

/** How a mistake is counted, and what accuracy is (engine/README.md, "Error events" and the formulas). */
export const COUNTED = 'Stockfish looks at every move you played. A move counts when it takes 10 points or more off your win chance, or 5 right after a mistake of theirs. In a game that is already won or lost nothing counts.';
/** The two numbers were counted over the rapid games of club players: about three in four lie between them. */
export const ACCURACY = 'An accuracy of 100 means that every move was the one Stockfish would have played, and most games between club players land between 60 and 85. The number comes close to the one on Chess.com and will not be the same. It can be further off in games with many mistakes. It is little tested in bullet games and for players rated over 1200. The band around the line of the average is the range that the true one lies in, nineteen times in twenty.';

// ---------- openings and phases ----------

/** "219 won, 18 drawn, 165 lost" */
export const scoreWords = ({ won, drew, lost }: Pick<Beginning, 'won' | 'drew' | 'lost'>): string => [`${won} won`, ...(drew > 0 ? [`${drew} drawn`] : []), `${lost} lost`].join(', ');

export const wonShare = ({ won, games }: Pick<Beginning, 'won' | 'games'>): string => `${Math.round((won / games) * 100)}%`;

export const PHASES: Readonly<Record<LostPart['phase'], string>> = { opening: 'In the opening', middlegame: 'In the middlegame', endgame: 'In the endgame' };

/** What the bars of the phases are counted from. A few games still say little. */
export const lostWords = (games: number, needed: number): string =>
  games >= needed ? `${games} lost games that turned on one move.` : `Only ${games === 1 ? 'one lost game' : `${games} lost games`} that turned on one move so far, so this can still be luck.`;

// ---------- puzzles ----------

export interface PuzzleIdea {
  readonly id: string;
  readonly theme: string;
  readonly title: string;
  readonly detail: string;
  /** A puzzle of it to begin with. */
  readonly start: PuzzleStart;
}

const IDEAS = 6;

/**
 * The ideas they have tried most, of those the app has a name for: a part of the game, such as the middlegame, is none.
 * A share is only worth saying of enough puzzles.
 */
export const ideasOf = ({ themes }: Pick<ProgressReport['puzzles'], 'themes'>, starts: PuzzleStarts | null): readonly PuzzleIdea[] =>
  themes
    .flatMap(({ theme, tried, first_try: first, rate }) => {
      const named = THEMES.find((one) => one.theme === theme);
      const start = starts?.themes[theme];
      return named && start ? [{ id: `theme:${theme}`, theme, title: named.title, detail: rate === null ? `${tried} tried so far` : `${first} of ${tried} the first time`, start }] : [];
    })
    .slice(0, IDEAS);

/** Days with something done on each of them. One is not a row, and nothing is said about how it could end. */
export const daysWords = (days: number): string | null => (days < 2 ? null : `You have been here ${days} days in a row.`);

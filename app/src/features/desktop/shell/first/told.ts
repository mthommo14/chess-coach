// What the coach says and offers in somebody's very first threads: what could suit them, how the reading of their games
// goes, what the newest of them turned on, and what costs them most across all of them. Pure.
import type { GameReview, Job, LevelName, PlayerDetails, PlayerSite, ProgressReport, ReviewMove, TrainingSetRequest, WalkRequest } from '@/api/types';
import type { AssistantItem, AssistantPart } from '@/features/chat/chatReducer';

import { plural } from '../../format';
import { mistakeSet } from '../../library/puzzles/words';
import { momentsOf } from '../../reviewModel';
import type { Begins, Choice, Choices } from '../../store/model';
import { dayOfReach, shortOf } from './from';
import { SITE_NAME, speedName } from './link';

const begins = (label: string, detail: string | null, what: Begins): Choice => ({ label, message: `${label}.`, detail, start: null, begins: what });
const only = (...options: readonly Choice[]): Choices => ({ prompt: null, options });

// ---------- who has never played ----------

export const FIRST_LESSON: WalkRequest = { note: 'first-steps/1-pawn', how: 'together' };
/** For when it could not be begun at once. */
export const BEGIN_PAWN: Choices = only({ label: 'Begin with the pawn', message: 'Begin with the pawn.', detail: null, start: FIRST_LESSON });

// ---------- who knows the rules ----------

export const SUITS = 'Shall we find out what suits you?';

/** A first opening for each level. The server knows a lesson for each of these names. */
const OPENING: Readonly<Partial<Record<LevelName, string>>> = { beginner: 'Italian Game', club: 'Vienna Game', strong: 'Catalan Opening', master: 'Catalan Opening' };

/** Puzzles for who has told nothing yet of what goes wrong. */
const FIVE: TrainingSetRequest = { count: 5, source: 'library' };
const FEW_PUZZLES = ['Give me a few puzzles', 'Five that fit how much you have played'] as const;

/** Puzzles, something to learn and a game: whatever is pressed also tells what suits them. */
export function suits(level: LevelName): Choices {
  const opening = OPENING[level];
  const lesson: Choice = opening
    ? { label: 'Teach me an opening', message: 'Teach me an opening.', detail: `The ${opening}, move by move`, start: { opening, how: 'together' } }
    : { label: 'Show me how a game is won', message: 'Show me how a game is won.', detail: 'Check and mate, on the board', start: { note: 'first-steps/7-check-and-mate', how: 'together' } };
  return only(
    begins(...FEW_PUZZLES, { kind: 'puzzles', request: FIVE }),
    lesson,
    begins('Play a game with me', 'Against Stockfish, near your level', { kind: 'play', opponent: 'near' }),
  );
}

// ---------- whose games are being read ----------

/** The one message about the reading. It is put right where it stands as the work goes on. */
export const READING = 'first:reading';
/** What the newest game turned on, which is said once. */
export const FOUND = 'first:found';
/** That there are too few of them to see what goes wrong often, which is said once as well. */
export const FEW = 'first:few';
/** What costs them most. Once this is said there is nothing more to wait for. */
export const COSTS = 'first:costs';

function said(id: string, text: string, doing: string | null = null): AssistantItem {
  const parts: AssistantPart[] = [{ kind: 'text', id: `${id}:t`, text }];
  if (doing !== null) parts.push({ kind: 'tool', id: `${id}:d`, toolId: '', name: 'first', label: doing, status: 'running', summary: null });
  return { kind: 'assistant', id, createdAt: new Date().toISOString(), status: doing === null ? 'done' : 'streaming', parts };
}

/** What the server has said of the work: "Analysing your newest rapid games, 2 of 4", or who is waited for. */
export function doingWords(job: Pick<Job, 'step' | 'done' | 'total' | 'ready' | 'ahead' | 'asleep'> | null): string {
  if (job?.asleep) return 'Waiting for the computer';
  if (job?.ahead) return job.ahead === 1 ? '1 player is ahead of you' : `${job.ahead} players are ahead of you`;
  if (!job?.step) return job?.ready ? 'Your next games are in line' : 'Fetching your games';
  return job.total > 0 ? `${job.step}, ${job.done} of ${job.total}` : job.step;
}

/** What is known of the games that are being read, for the words about it. */
export interface Fetched {
  /** The day from which they are brought in. Null where it was never asked for. */
  readonly since: string | null;
  /** How many are here. */
  readonly games: number;
  readonly asleep: boolean;
  /** What day it is where the player is. */
  readonly today: string;
}
export const fetchedOf = (player: Pick<PlayerDetails, 'since' | 'games'>, job: Pick<Job, 'asleep'> | null, today: string): Fetched => ({ since: player.since, games: player.games, asleep: job?.asleep ?? false, today });

/** " since 27 September", where that day is known. */
const sinceOf = ({ since, today }: Pick<Fetched, 'since' | 'today'>): string => (since ? ` since ${shortOf(since, today)}` : '');

/** `meanwhile` is whether there is something on the board to do until then. */
export function readingItem(fetched: Fetched, doing: string, meanwhile: boolean): AssistantItem {
  const { games, asleep } = fetched;
  const words = asleep
    ? 'The computer that reads the games is not on just now. Your place is kept, and I begin as soon as it is back.'
    : games > 0
      ? `I have your games${sinceOf(fetched)}, ${games.toLocaleString('en')} in all, and look at the newest ones now. I carry on if you close the page.`
      : `I am fetching your games${sinceOf(fetched)}. The first ones are ready in a few minutes, and I carry on if you close the page.`;
  return said(READING, `${words}${meanwhile ? ' Try this while you wait.' : ''}`, doing);
}

export const PUZZLES_MEANWHILE: Choices = only(begins('A few puzzles while I wait', null, { kind: 'puzzles', request: FIVE }));

/** The same message once there is nothing more to wait for. */
export const readItem = (none = false): AssistantItem => said(READING, none ? 'I have looked for your games.' : 'I have read your newest games. I will get to the older ones by myself.');
/** `later` is whether the others are fetched without anybody asking for them. */
/** The same while more of them are looked at, until there are enough to see what goes wrong often. */
export const lookingItem = ({ analysed_games: seen, games_needed: needed }: Pick<ProgressReport, 'analysed_games' | 'games_needed'>): AssistantItem =>
  said(READING, `It takes about ${needed} games to see what you get wrong again and again. I have looked at ${seen === 1 ? 'one' : seen} so far. I go on if you close the page, and tell you here what I find.`);
export function stoppedItem(why: string, games = 0, later = false): AssistantItem {
  if (games === 0) return said(READING, `I could not go on reading your games. ${why}`);
  const here = games === 1 ? 'The one that came is here already' : `The ${games.toLocaleString('en')} games that came are here already`;
  return said(READING, `${why} ${here}${later ? ', and I fetch the others later by myself' : ''}.`);
}
export const AGAIN: Choices = only(begins('Try again now', null, { kind: 'reading' }));

/** The move the game turned on: the moment that changed the chances most. Null when nothing decided it. */
export function turningPoint(review: Pick<GameReview, 'moments' | 'moves'>): ReviewMove | null {
  const before = ({ ply }: ReviewMove) => review.moves[ply - 2]?.win ?? 50;
  const swing = (move: ReviewMove) => Math.abs(move.win - before(move));
  const moments = momentsOf(review).flatMap((ply) => review.moves[ply - 1] ?? []);
  return moments.reduce<ReviewMove | null>((best, move) => (best && swing(best) >= swing(move) ? best : move), null);
}

/** Something the coach has to say of their games, and what can be pressed under it. */
export interface News {
  readonly item: AssistantItem;
  readonly options: readonly Choice[];
}

/** What the coach has found in the newest game, with the way to it. It asks nothing, because what costs them most comes after it and does. */
export function foundIn(review: Pick<GameReview, 'id' | 'moments' | 'moves' | 'opponent'>): News {
  const move = turningPoint(review);
  const words = move ? `It turned on move ${move.fen_before.split(' ')[5]}.` : 'No single move decided it.';
  return {
    item: said(FOUND, `I have looked at your last game, against ${review.opponent}. ${words}`),
    options: [begins('Show me that game', `Against ${review.opponent}`, { kind: 'game', id: review.id, ply: move?.ply ?? 0 })],
  };
}

const ANALYSIS = begins('Show me the analysis', null, { kind: 'analysis' });
const PUZZLES_ANYWAY = begins(...FEW_PUZZLES, { kind: 'practise', request: FIVE });
/** The same in few words and with no second line, so that it and the analysis are both whole on a phone. */
const PUZZLES_BESIDE = begins('Give me puzzles', null, { kind: 'practise', request: FIVE });

/** "14 times, in 9 of the 24 rapid games I have looked at" */
function howOften({ count, games }: ProgressReport['mistakes'][number], seen: number, kind: string): string {
  const looked = `${seen} ${kind} games I have looked at`;
  if (count === 1) return `once in the ${looked}`;
  return games === seen ? `${count} times, in all ${looked}` : `${count} times, in ${games} of the ${looked}`;
}

/** The day a year ago, where that would bring more games than the day that was chosen. Null when it would not. */
function olderDay({ since, today }: Fetched): string | null {
  const year = dayOfReach('12m', today, '')!;
  return since !== null && year < since ? year : null;
}

/**
 * The kind of mistake that costs them most, which is the first on the page of progress, with puzzles on it. Or that there
 * are too few games to tell, and puzzles all the same. Null while more of them are on their way: `over` is when none are.
 */
export function whatCosts(report: Pick<ProgressReport, 'analysed_games' | 'games_needed' | 'mistakes' | 'time_class'>, fetched: Fetched, site: PlayerSite | null, over: boolean): News | null {
  const { analysed_games: seen, games_needed: needed, mistakes } = report;
  const kind = speedName(report.time_class, site);
  if (seen >= needed) {
    const most = mistakes[0];
    if (!most) return { item: said(COSTS, `I have looked at ${seen} of your ${kind} games and found no costly mistake in them. Shall we solve a few puzzles?`), options: [PUZZLES_BESIDE, ANALYSIS] };
    return {
      item: said(COSTS, `What costs you most is ${most.plain}: ${howOften(most, seen, kind)}. Shall we work on it?`),
      options: [begins('Give me puzzles on it', null, { kind: 'practise', request: mistakeSet(most.pattern) }), ANALYSIS],
    };
  }
  const few = fetched.games < needed;
  if (seen === 0 || !(few || over)) return null;
  const here = few ? `There ${fetched.games === 1 ? 'is' : 'are'} only ${plural(fetched.games, 'game')}${sinceOf(fetched)}.` : `I have looked at ${seen} of your ${kind} games.`;
  const older = olderDay(fetched);
  const more = older ? 'I can also bring in the last 12 months.' : 'I tell you here what I find once there are more.';
  return {
    item: said(FEW, `${here} That is too few to see what you get wrong again and again: about ${needed} are needed. Puzzles help all the same. ${more}`),
    options: [PUZZLES_ANYWAY, ...(older ? [begins('Bring in the last 12 months', `From ${shortOf(older, fetched.today)}`, { kind: 'older', since: older })] : [])],
  };
}

/** After more of them were asked for. */
export const olderWords = (since: string, today: string): string => `I am bringing in your games since ${shortOf(since, today)}. I will tell you when they are here.`;

/** An account that nobody has played on yet. */
export const noGamesItem = (): AssistantItem => said(FOUND, 'There are no games there yet, so let us play the first one. Yours come here once you have played.');
export const PLAY_FIRST: Choices = only(begins('Play a game with me', 'Against Stockfish', { kind: 'play', opponent: 1 }));

// ---------- an account that could not be looked up ----------

export interface Sought {
  readonly site: PlayerSite;
  readonly username: string;
  /** The site did not answer, or it was not our turn. */
  readonly why: 'away' | 'full';
}

export const laterWords = ({ site, username, why }: Sought): string =>
  `${why === 'away' ? `${SITE_NAME[site]} did not answer` : 'It was too busy to link your account'}, so I will look for ${username} again in a while. We can start without it.`;

/** The site answers now. The account becomes theirs only with a yes. */
export function isYours({ site, username, why }: Sought, facts: readonly string[]): { readonly words: string; readonly choices: Choices } {
  return {
    words: `${why === 'away' ? `${SITE_NAME[site]} answers again, and ${username} is there.` : `I have found ${username} on ${SITE_NAME[site]}.`} ${facts.join('. ')}. Is that you?`,
    choices: only(begins('Yes, that is me', 'I read your newest games', { kind: 'account', site, username }), begins('No, that is somebody else', null, { kind: 'nothing' })),
  };
}

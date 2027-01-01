// What the coach says and offers in somebody's very first threads: what could suit them, how the reading of their games
// goes, and what the newest of them turned on. Pure.
import type { GameReview, Job, LevelName, PlayerDetails, PlayerSite, ReviewMove, WalkRequest } from '@/api/types';
import type { AssistantItem, AssistantPart, TranscriptItem } from '@/features/chat/chatReducer';

import { plural } from '../../format';
import { momentsOf } from '../../reviewModel';
import type { Begins, Choice, Choices } from '../../store/model';
import { allOf } from './count';
import { dayOfReach, EARLIEST, shortOf } from './from';
import { SITE_NAME } from './link';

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

/** Puzzles, something to learn and a game: whatever is pressed also tells what suits them. */
export function suits(level: LevelName): Choices {
  const opening = OPENING[level];
  const lesson: Choice = opening
    ? { label: 'Teach me an opening', message: 'Teach me an opening.', detail: `The ${opening}, move by move`, start: { opening, how: 'together' } }
    : { label: 'Show me how a game is won', message: 'Show me how a game is won.', detail: 'Check and mate, on the board', start: { note: 'first-steps/7-check-and-mate', how: 'together' } };
  return only(
    begins('Give me a few puzzles', 'Five that fit how much you have played', { kind: 'puzzles', request: { count: 5, source: 'library' } }),
    lesson,
    begins('Play a game with me', 'Against Stockfish, near your level', { kind: 'play', opponent: 'near' }),
  );
}

// ---------- whose games are being read ----------

/** The one message about the reading. It is put right where it stands as the work goes on. */
export const READING = 'first:reading';
/** That there are few of them, which is said once as well. */
export const FEW = 'first:few';
/** What came of it, which is said once. */
export const FOUND = 'first:found';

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
  /** The day from which they are brought in. Null where there is none, or none yet. */
  readonly since: string | null;
  /** How many are here. */
  readonly games: number;
  readonly asleep: boolean;
  /** What day it is where the player is. */
  readonly today: string;
}
export const fetchedOf = (player: Pick<PlayerDetails, 'since' | 'games'>, job: Pick<Job, 'asleep'> | null, today: string): Fetched => ({ since: player.since, games: player.games, asleep: job?.asleep ?? false, today });

/** " since 27 September", where that day is known and there are older ones. */
const sinceOf = ({ since, today }: Pick<Fetched, 'since' | 'today'>): string => (since && since > EARLIEST ? ` since ${shortOf(since, today)}` : '');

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

export const PUZZLES_MEANWHILE: Choices = only(begins('A few puzzles while I wait', null, { kind: 'puzzles', request: { count: 5, source: 'library' } }));

/** The same message where there was nothing to read. */
export const noneItem = (): AssistantItem => said(READING, 'I have looked for your games.');

const GOES_ON = 'I have read your last game, and go on with';
/** Whether it still says that others follow. */
export const saysMore = (item: TranscriptItem | undefined): boolean => item?.kind === 'assistant' && item.parts.some((part) => part.kind === 'text' && part.text.startsWith(GOES_ON));

/** And once somebody can look at the first of them. `over` is whether no others follow. */
export function readItem({ games_asked: asked, analysed_of_kind: seen, games_of_kind: here, time_class: kind, since }: Pick<PlayerDetails, 'games_asked' | 'analysed_of_kind' | 'games_of_kind' | 'time_class' | 'since'>, over: boolean): AssistantItem {
  if (!over) return said(READING, `${GOES_ON} the others${asked ? ` until your newest ${asked} are ready` : ''}. You can close the page.`);
  if (seen === 0) return said(READING, `I have read your last game. It was not a ${kind} game, and those are the ones that count.`);
  if (!asked || seen >= asked) return said(READING, seen === 1 ? `I have read your newest ${kind} game.` : `I have read your newest ${seen} ${kind} games.`);
  // From the earliest day on they are all here.
  if (since === EARLIEST && seen >= here) return said(READING, `You asked for ${asked} ${kind} games, and there ${seen === 1 ? 'is' : 'are'} only ${seen}. I have read ${allOf(seen)}.`);
  return said(READING, `I have read ${seen} of the ${asked} ${kind} games you asked for.`);
}
/** `later` is whether the others are fetched without anybody asking for them. */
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

/** Fewer games than this say little about what somebody does often. */
const ENOUGH = 20;

/** Where there are few games since the day that was chosen, the day a year ago would bring more of them. Null when it would not. */
function olderDay({ since, games, today }: Fetched): string | null {
  const year = dayOfReach('12m', today, '')!;
  return since !== null && games > 0 && games < ENOUGH && year < since ? year : null;
}

/** What the coach has found in the newest game, with the way to it, and with more of them where there are few. */
export function foundIn(review: Pick<GameReview, 'id' | 'moments' | 'moves' | 'opponent'>, fetched: Fetched | null = null): { readonly items: readonly AssistantItem[]; readonly choices: Choices } {
  const move = turningPoint(review);
  const words = move ? `It turned on move ${move.fen_before.split(' ')[5]}.` : 'No single move decided it.';
  const found = said(FOUND, `I have looked at your last game, against ${review.opponent}. ${words} Shall we look?`);
  const show = (label: string, detail: string | null) => begins(label, detail, { kind: 'game', id: review.id, ply: move?.ply ?? 0 });
  const older = fetched && olderDay(fetched);
  if (!older) return { items: [found], choices: only(show('Yes, show me', null)) };
  const few = `There ${fetched.games === 1 ? 'is' : 'are'} only ${plural(fetched.games, 'game')}${sinceOf(fetched)}. That is too few to see what you do often: about ${ENOUGH} are needed. Shall I bring in the last 12 months?`;
  return {
    items: [found, said(FEW, few)],
    // A "yes" under two questions would be one to the last of them.
    choices: only(show('Show me that game', `Against ${review.opponent}`), begins('Bring in the last 12 months', `From ${shortOf(older, fetched.today)}`, { kind: 'older', since: older })),
  };
}

/** After more of them were asked for. */
export const olderWords = (since: string, today: string): string => `I am bringing in your games since ${shortOf(since, today)}. I will tell you when they are here.`;

/** An account that nobody has played on yet, or only variants. */
export const noGamesItem = (): AssistantItem => said(FOUND, 'I have found no games of standard chess there, so let us play one. Yours come here once you have played.');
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

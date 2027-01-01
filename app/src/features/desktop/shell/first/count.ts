// How many of somebody's newest games are looked at: the numbers to choose from, how long each takes, and how many there
// are. The page counts them itself. Chess.com has no way to ask that, only for the games of a month, so they are fetched
// month by month, the newest first and one at a time as it wants it, and each only once.
import type { PlayerDetails, TimeClass } from '@/api/types';

import { EARLIEST } from './from';

/** The numbers to choose from, which the server takes too (docs/shared.json). Fewer than the first say little about what somebody does often. */
export const COUNTS: readonly number[] = [20, 40, 100];
/** What somebody has who was never asked. */
const UNASKED = 40;

/**
 * How long a game takes, in minutes. Measured on the owner's computer, a laptop with 8 cores on which everybody's games
 * are looked at: 20 rapid games took about 13 minutes and 40 about 25, with nothing else going on and nobody else in the
 * line. A small server would be about five times slower. When the work moves, this is the one number to change.
 */
const MINUTES_A_GAME = 0.65;

/** "about 15 minutes" */
export function waitWords(games: number): string {
  const minutes = games * MINUTES_A_GAME;
  if (minutes <= 5) return 'a few minutes';
  const fives = Math.round(minutes / 5) * 5;
  if (minutes < 55) return `about ${fives} minutes`;
  const hours = Math.round(minutes / 60);
  return hours === 1 ? 'about an hour' : `about ${hours} hours`;
}

const SITE = 'https://api.chess.com/pub/player';
/** Which kind somebody plays most is seen in so many of their newest games, or in those of so many months (newcomer.py). */
const KIND_GAMES = 100;
const KIND_MONTHS = 12;
/** And nobody waits for more months than these to be counted. */
const MOST_MONTHS = 24;

export interface Counted {
  /** The kind of game they play most. Null when there are no games. */
  readonly kind: TimeClass | null;
  /** How many of that kind there are, or as many as were asked about. */
  readonly games: number;
  /** There are older games, which nobody has counted. */
  readonly more: boolean;
}

interface Played {
  /** In seconds. */
  readonly end_time: number;
  readonly time_class: TimeClass;
  /** "chess", or the name of a variant, which is not looked at. */
  readonly rules: string;
}
type Kept = Pick<Played, 'end_time' | 'time_class'>;
type Fetch = (url: string, init: { readonly signal: AbortSignal }) => Promise<Pick<Response, 'ok' | 'json'>>;

/** What has been read already, by its address. */
const months = new Map<string, readonly Kept[]>();
let lists = new Map<string, readonly string[]>();
/** Only for tests: nothing has been read yet. */
export function forgetCounted() {
  months.clear();
  lists = new Map();
}

async function read(from: Fetch, url: string, signal: AbortSignal): Promise<unknown> {
  const answer = await from(url, { signal });
  if (!answer.ok) throw new Error(`No answer from ${url}`);
  return answer.json();
}

async function listOf(from: Fetch, username: string, signal: AbortSignal): Promise<readonly string[]> {
  const url = `${SITE}/${encodeURIComponent(username.toLowerCase())}/games/archives`;
  const list = lists.get(url) ?? ((await read(from, url, signal)) as { readonly archives: readonly string[] }).archives;
  lists.set(url, list);
  return list;
}

/** The newest first. */
async function monthOf(from: Fetch, url: string, signal: AbortSignal): Promise<readonly Kept[]> {
  const month = months.get(url) ?? ((await read(from, url, signal)) as { readonly games: readonly Played[] }).games
    .filter(({ rules }) => rules === 'chess')
    .map(({ end_time, time_class }) => ({ end_time, time_class }))
    .sort((a, b) => b.end_time - a.end_time);
  months.set(url, month);
  return month;
}

/** Counts somebody's games of the kind they play most, until there are `enough`. Fails when Chess.com does not answer, or when `signal` ends it. */
export async function countNewest(username: string, enough: number, signal: AbortSignal, from: Fetch = fetch): Promise<Counted> {
  const all = (await listOf(from, username, signal)).filter((url) => /\d{4}\/\d{2}$/.test(url)).sort().reverse();
  const played: Kept[] = [];
  let kind: TimeClass | null = null;
  const games = () => played.filter(({ time_class }) => time_class === kind).length;
  let count = 0;
  for (const url of all) {
    if (count === MOST_MONTHS || (kind !== null && games() >= enough)) break;
    played.push(...(await monthOf(from, url, signal)));
    count += 1;
    if (played.length >= KIND_GAMES || count >= KIND_MONTHS) kind ??= mostOf(played.slice(0, KIND_GAMES));
  }
  kind ??= mostOf(played.slice(0, KIND_GAMES));
  return { kind, games: Math.min(games(), enough), more: games() > enough || count < all.length };
}

/** Of two that are played as much, the slower. */
function mostOf(played: readonly Kept[]): TimeClass | null {
  const tally: Record<TimeClass, number> = { rapid: 0, blitz: 0, bullet: 0, daily: 0 };
  for (const { time_class } of played) tally[time_class] += 1;
  const [[kind, games]] = (Object.entries(tally) as [TimeClass, number][]).sort(([, a], [, b]) => b - a) as [[TimeClass, number]];
  return games > 0 ? kind : null;
}

// ---------- in words ----------

/** "it", "both of them", "all of them" */
export const allOf = (games: number): string => (games === 1 ? 'it' : games === 2 ? 'both of them' : 'all of them');

/** What there is, and what is done with it: "There are only 12 rapid games there. I look at all of them." */
export function countedWords({ kind, games, more }: Counted, asked: number): string {
  if (kind === null) return more ? UNCOUNTED : 'There are no games there that I can look at yet. I bring them in as you play.';
  if (games >= asked) return `Your newest ${kind} games count, because you play those the most.`;
  if (more) return `You play ${kind} games the most. I have counted ${games} and look further back for the others.`;
  return `There ${games === 1 ? 'is' : 'are'} only ${games} ${kind} ${games === 1 ? 'game' : 'games'} there. I look at ${allOf(games)}.`;
}

/** Where nobody could count them. */
export const UNCOUNTED = 'The newest games of the kind you play most count. If there are fewer, I look at all of them.';

/** What can be chosen, and how many games that is to look at, where `there` are no more than so many. */
export interface Offer {
  readonly count: number;
  readonly looks: number;
  /** There are fewer than that, so it stands for all of them. */
  readonly all: boolean;
}
export const offersFor = (there: number = Infinity): readonly Offer[] => COUNTS.map((count) => ({ count, looks: Math.min(count, there), all: there < count }));

/** What somebody can still ask for: more than they did, and more than were looked at, as far as there are any. */
export function furtherFor({ games_asked: asked, analysed_of_kind: seen, games_of_kind: here, since }: Pick<PlayerDetails, 'games_asked' | 'analysed_of_kind' | 'games_of_kind' | 'since'>): readonly Offer[] {
  // From the earliest day on they are all here.
  const there = since === EARLIEST ? here : Infinity;
  const offers = offersFor(there).filter(({ count, looks }) => count > (asked ?? UNASKED) && looks > seen);
  // Beyond the first that stands for all of them there is nothing more.
  return offers.slice(0, offers.findIndex(({ all }) => all) + 1 || undefined).map((offer) => ({ ...offer, looks: offer.looks - seen }));
}

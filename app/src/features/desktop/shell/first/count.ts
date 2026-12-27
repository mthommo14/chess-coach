// How many games there are since a day, asked for by the page itself. Chess.com has no way to ask that, only for the games of
// a month, so they are fetched month by month, the newest first and one at a time as it wants it, and each only once.
import type { TimeClass } from '@/api/types';

import { startOf } from './from';

const SITE = 'https://api.chess.com/pub/player';
/** The server brings in no more than these. */
export const MOST_GAMES = 5000;
/** And nobody waits for more months than these to be counted. */
const MOST_MONTHS = 24;
const DAY_MS = 86_400_000;

type Tally = Readonly<Record<TimeClass, number>>;
export interface Counted {
  readonly total: number;
  /** The kind of game there are most of, and how many. Null when there are none. */
  readonly most: { readonly kind: TimeClass; readonly games: number } | null;
  /** There are more, which nobody has counted. */
  readonly more: boolean;
}

interface Played {
  /** In seconds. */
  readonly end_time: number;
  readonly time_class: TimeClass;
  /** "chess", or the name of a variant, which is not brought in. */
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

async function monthOf(from: Fetch, url: string, signal: AbortSignal): Promise<readonly Kept[]> {
  const month = months.get(url) ?? ((await read(from, url, signal)) as { readonly games: readonly Played[] }).games
    .filter(({ rules }) => rules === 'chess')
    .map(({ end_time, time_class }) => ({ end_time, time_class }));
  months.set(url, month);
  return month;
}

/** Counts the games since a day where the player is. Fails when Chess.com does not answer, or when `signal` ends it. */
export async function countSince(username: string, day: string, signal: AbortSignal, zone?: string, from: Fetch = fetch): Promise<Counted> {
  const start = startOf(day, zone);
  // Chess.com puts a game into a month by a clock of its own, which can be a day behind.
  const first = new Date(start - DAY_MS).toISOString().slice(0, 7).replace('-', '/');
  const wanted = (await listOf(from, username, signal)).filter((url) => /\d{4}\/\d{2}$/.test(url) && url.slice(-7) >= first).sort().reverse();
  const tally: Record<TimeClass, number> = { rapid: 0, blitz: 0, bullet: 0, daily: 0 };
  let total = 0;
  let read = 0;
  for (const url of wanted) {
    if (total > MOST_GAMES || read === MOST_MONTHS) break;
    for (const { end_time: end, time_class: kind } of await monthOf(from, url, signal)) {
      if (end * 1000 < start) continue;
      total += 1;
      tally[kind] += 1;
    }
    read += 1;
  }
  return { total, most: mostOf(tally), more: read < wanted.length };
}

function mostOf(tally: Tally): Counted['most'] {
  const [first] = (Object.entries(tally) as [TimeClass, number][]).sort(([, a], [, b]) => b - a);
  return first && first[1] > 0 ? { kind: first[0], games: first[1] } : null;
}

// ---------- in words ----------

/** The server looks at so many of the newest games of the kind they play most, by itself. */
const LOOKED_AT = 40;

/** What there is since a day, and what is done with it: "214 games since 1 October. The newest 40 rapid games are looked at first." */
export function countedWords({ total, most, more }: Counted, since: string): string {
  if (total === 0 || !most) return `There are no games since ${since}. Choose an earlier day, or I bring them in as you play.`;
  if (total > MOST_GAMES) return `There are more than ${MOST_GAMES.toLocaleString('en')} games since ${since}, and I bring in the newest ${MOST_GAMES.toLocaleString('en')}. The newest ${LOOKED_AT} ${most.kind} games are looked at first.`;
  const many = `${more ? 'More than ' : ''}${total.toLocaleString('en')} ${total === 1 ? 'game' : 'games'} since ${since}.`;
  if (most.games > LOOKED_AT) return `${many} The newest ${LOOKED_AT} ${most.kind} games are looked at first.`;
  if (most.games === total) return `${many} I look at ${total === 1 ? 'it' : total === 2 ? 'both of them' : 'all of them'}.`;
  return `${many} The ${most.games === 1 ? `${most.kind} game is` : `${most.games} ${most.kind} games are`} looked at first.`;
}

/** Where nobody could count them. */
export const UNCOUNTED = `Your newest ${LOOKED_AT} games are looked at first.`;

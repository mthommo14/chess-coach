// An account on Chess.com or Lichess, from its name to "is this you?": what it shows to everyone, what can stand in the way,
// and the way on from each of those. Pure.
import { ApiError } from '@/api/client';
import { hereAt } from '@/api/clock';
import { isHosted } from '@/api/site';
import type { Account, PlayerSite, TimeClass } from '@/api/types';
import { laterText } from '@/features/signin/clockWords';

import { awayText } from '../../coach/trouble';
import { upperFirst } from '../../format';

export const SITE_NAME: Readonly<Record<PlayerSite, string>> = { 'chess.com': 'Chess.com', lichess: 'Lichess' };
export const SITES: readonly { readonly value: PlayerSite; readonly label: string }[] = (['chess.com', 'lichess'] as const).map((value) => ({ value, label: SITE_NAME[value] }));
export const otherSite = (site: PlayerSite): PlayerSite => (site === 'lichess' ? 'chess.com' : 'lichess');

// ---------- what stands in the way ----------

export type Remedy =
  /** The same name on the other site. */
  | 'other_site'
  /** On without an account; it is looked for again later. */
  | 'without'
  | 'again'
  /** To the player who is here already. */
  | 'open';

export interface Trouble {
  readonly says: string;
  readonly remedies: readonly Remedy[];
  /** The player who has this account already. */
  readonly player: string | null;
  /** Our own server is away: the page tries again by itself. */
  readonly waits: boolean;
  /** The site does not answer. */
  readonly away?: boolean;
}

/** What a request that failed says: the server's code, its words, whether the server itself answered, and from when on it is worth another try. */
export interface Failure {
  readonly code: string;
  readonly message: string;
  readonly status: number | null;
  readonly retryAt?: number | null;
}

export const failureOf = (error: unknown): Failure =>
  error instanceof ApiError
    ? { code: error.code, message: error.message, status: error.status, retryAt: hereAt(error.retryAt) }
    : { code: 'failed', message: 'Something went wrong. Try it again.', status: null };

const trouble = (says: string, remedies: readonly Remedy[] = [], waits = false): Trouble => ({ says, remedies, player: null, waits });

/** What stands in the way of anything that our own server is asked for, in words for the player. */
export function plainTrouble({ code, message, status, retryAt = null }: Failure, now = Date.now(), hosted = isHosted()): Trouble {
  // Only our own server puts a reason into a 503. Without one it is the server that is away.
  if (code === 'unavailable' && status !== 503) return trouble(awayText(hosted), [], true);
  return trouble(laterText(message, retryAt, now), code === 'bad_request' ? [] : ['again']);
}

/** The same where somebody is here already: the page does not try again by itself, and there is nothing to start without. */
export function staying(trouble: Trouble, site: PlayerSite, hosted = isHosted()): Trouble {
  if (trouble.waits) return { ...trouble, says: hosted ? 'ChessBrain does not answer just now. Try again in a moment.' : 'I cannot reach ChessBrain. Start it on its computer, and try again.', remedies: ['again'], waits: false };
  if (!trouble.remedies.includes('without')) return trouble;
  return { ...trouble, says: trouble.away ? `${SITE_NAME[site]} is not answering. Try again in a moment.` : trouble.says, remedies: ['again'] };
}

const REMEDY: Readonly<Record<Exclude<Remedy, 'other_site'>, string>> = { without: 'Start without it', again: 'Try again', open: 'Open their games' };
export const remedyLabel = (remedy: Remedy, site: PlayerSite): string => (remedy === 'other_site' ? `Look on ${SITE_NAME[otherSite(site)]}` : REMEDY[remedy]);

// ---------- the account ----------

export interface Link {
  readonly site: PlayerSite;
  /** What was typed. */
  readonly username: string;
  /** The account that was found. The next question is whether that is them. */
  readonly account: Account | null;
  readonly trouble: Trouble | null;
}

export const NO_LINK: Link = { site: 'chess.com', username: '', account: null, trouble: null };

/** An address of the site itself is one of a profile, and the server understands those. */
const isEmail = (typed: string): boolean => /^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(typed);

/** What can be said of a name before anybody is asked for it. Null when nothing can. */
export const nameTrouble = ({ site, username }: Link): Trouble | null =>
  isEmail(username) ? trouble(`That is an email address. I need the name that others see on ${SITE_NAME[site]}.`) : null;

/** The account that was asked for, or that somebody here has it already. */
export function found(link: Link, account: Account): Link {
  const known = { ...link, username: account.username };
  if (account.player_id === null) return { ...known, account, trouble: null };
  return { ...known, trouble: { says: `${account.username} is already here. Open their games?`, remedies: ['open'], player: account.player_id, waits: false } };
}

/** What stands in the way of finding or linking an account. */
export function linkTrouble({ site, username }: Pick<Link, 'site' | 'username'>, failure: Failure, now = Date.now()): Trouble {
  const { code, status, message, retryAt = null } = failure;
  if (code === 'unavailable' && status === 503) return { ...trouble(`${SITE_NAME[site]} is not answering. You can start without it, and I will look again later.`, ['without', 'again']), away: true };
  if (code === 'not_found') return trouble(`I cannot find ${username} on ${SITE_NAME[site]}. Is it spelt like that, or is it on ${SITE_NAME[otherSite(site)]}?`, ['other_site']);
  // Too many are waiting, or the site asks for a pause. Nobody has to wait for that.
  if (code === 'too_many') return trouble(laterText(message, retryAt, now), ['without', 'again']);
  return plainTrouble(failure, now);
}

const SPEEDS: readonly TimeClass[] = ['rapid', 'blitz', 'bullet', 'daily'];

/** What a kind of game is called where they play: games over days are "daily" on Chess.com, "correspondence" on Lichess. */
export const speedName = (speed: TimeClass, site: PlayerSite | null): string => (speed === 'daily' && site === 'lichess' ? 'correspondence' : speed);

/** Whether there are rated games on the account. */
export const hasPlayed = ({ ratings }: Account): boolean => SPEEDS.some((speed) => ratings[speed] !== null);

/** What the account shows to everyone, for somebody to know it as theirs: "Rapid 1134, blitz 980", "On Chess.com since 2021". */
export function factsOf(account: Account): readonly string[] {
  const { ratings, joined_at, site } = account;
  const played = SPEEDS.flatMap((speed) => (ratings[speed] === null ? [] : [`${speedName(speed, site)} ${ratings[speed]}`])).join(', ');
  const year = joined_at ? new Date(joined_at).getUTCFullYear() : null;
  return [
    upperFirst(played) || 'No rated games yet',
    year ? `On ${SITE_NAME[site]} since ${year}` : `On ${SITE_NAME[site]}`,
  ];
}

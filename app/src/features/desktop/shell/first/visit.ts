// The first visit, one question at a time: who comes here, what they are called, how much they have played or what their
// account is, and the way back from each. Every trouble has words and a way on. Pure.
import type { Account, TimeClass, LevelName, PlayerSite } from '@/api/types';

import { NOT_RUNNING } from '../../coach/trouble';
import { sayMove } from '../../format';
import { colorName, other, START_FEN, turnOf, type Board } from '../../store/model';
import { hasBegun, owesMove, playEnding, playFen, resultOf } from '../../store/play';

/** What somebody can answer to "Where shall we start?". */
export type Way = 'learn' | 'rules' | 'account' | 'play';

/** What the page asks. */
export type Step = 'start' | 'name' | 'level' | 'account' | 'confirm';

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
}

export interface Visit {
  readonly step: Step;
  readonly way: Exclude<Way, 'play'> | null;
  readonly name: string;
  readonly site: PlayerSite;
  readonly username: string;
  /** The account that was found. */
  readonly account: Account | null;
  readonly trouble: Trouble | null;
}

export const NEW_VISIT: Visit = { step: 'start', way: null, name: '', site: 'chess.com', username: '', account: null, trouble: null };

export const SITE_NAME: Readonly<Record<PlayerSite, string>> = { 'chess.com': 'Chess.com', lichess: 'Lichess' };
export const otherSite = (site: PlayerSite): PlayerSite => (site === 'lichess' ? 'chess.com' : 'lichess');

// ---------- the answers ----------

export interface Start {
  readonly way: Way;
  readonly piece: 'P' | 'N' | 'Q' | 'K';
  readonly label: string;
  readonly detail: string;
  /** What it leads to, where there is room for a small board in place of the piece. */
  readonly fen: string;
}

/** The first lesson is about the pawn. */
const LEARN: Start = { way: 'learn', piece: 'P', label: 'I have never played', detail: 'We begin with one piece', fen: '8/8/8/8/8/8/4P3/8 w - - 0 1' };
/** Morphy, Paris 1858, in the middle of the game. */
const ACCOUNT: Start = { way: 'account', piece: 'Q', label: 'I play on Chess.com or Lichess', detail: 'I look at your games with you', fen: 'r3kb1r/p2nqppp/5n2/1B2p1B1/4P3/1Q6/PPP2PPP/2KR3R b kq - 2 12' };

const STARTS: readonly Start[] = [
  LEARN,
  { way: 'rules', piece: 'N', label: 'I know the rules', detail: 'And I want to get better', fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3' },
  ACCOUNT,
  { way: 'play', piece: 'K', label: 'Just let me play', detail: 'You are White, and I go easy on you', fen: START_FEN },
];

/** For somebody who has moved a piece instead of answering. */
const startedOn = (fen: string): readonly Start[] => [
  { way: 'play', piece: 'K', label: 'Yes, play on', detail: 'I go easy on you', fen },
  { ...LEARN, label: 'Teach me from the beginning' },
  { ...ACCOUNT, label: 'Look at my games', detail: 'From Chess.com or Lichess' },
];

export const startsFor = (board: Board): readonly Start[] => (hasBegun(board) ? startedOn(playFen(board)) : STARTS);

export const LEVELS: readonly { readonly level: LevelName; readonly piece: 'P' | 'N' | 'R' | 'Q'; readonly label: string }[] = [
  { level: 'new', piece: 'P', label: 'I only just learned the rules' },
  { level: 'beginner', piece: 'N', label: 'A few games' },
  { level: 'club', piece: 'R', label: 'I play every week' },
  { level: 'strong', piece: 'Q', label: 'I play in tournaments' },
];

/** The question of each step, with a line under it. */
export function questionOf({ step, account }: Visit, board: Board): { readonly lead: string; readonly about: string | null } {
  switch (step) {
    case 'start':
      return hasBegun(board)
        ? { lead: 'You have started. Shall we play on?', about: 'Ask me anything on the way and I will show you on the board.' }
        : { lead: 'Hello. I am your chess coach.', about: 'Ask me anything and I will show you on the board. Where shall we start?' };
    case 'name':
      return { lead: 'What shall I call you?', about: 'You can leave it empty.' };
    case 'level':
      return { lead: 'How much have you played?', about: 'So that nothing I give you is too easy or too hard.' };
    case 'account':
      return { lead: 'What is your name there?', about: 'I read your public games, find the moments that decided them, and we go through those together. No password needed.' };
    case 'confirm':
      return { lead: 'Is this you?', about: account && !hasPlayed(account) ? 'There are no games there yet, so let us play the first one.' : null };
  }
}

/** Which of the answers was typed: its number, or its words. Null when it is something else. */
export function typedAnswer(labels: readonly string[], text: string): number | null {
  const plain = (words: string) => words.trim().toLowerCase().replace(/[.!?]+$/, '');
  const typed = plain(text);
  const at = labels.findIndex((label, index) => typed === plain(label) || typed === String(index + 1));
  return at === -1 ? null : at;
}

// ---------- from step to step ----------

/** On after an answer. "Just let me play" asks nothing, so it has no step. */
export const wayOf = (visit: Visit, way: Exclude<Way, 'play'>): Visit => ({ ...visit, way, step: way === 'account' ? 'account' : 'name', trouble: null });

/** On after the name: who has never played is asked nothing more. Null when that was the last question. */
export const named = (visit: Visit): Visit | null => (visit.way === 'learn' ? null : { ...visit, step: 'level', trouble: null });

const BEFORE: Readonly<Record<Step, Step | null>> = { start: null, name: 'start', level: 'name', account: 'start', confirm: 'account' };

/** The step before, with what was typed. Null at the first one. */
export function back(visit: Visit): Visit | null {
  // Who went on without an account was asked for no name.
  const step = visit.step === 'level' && visit.way === 'account' ? 'account' : BEFORE[visit.step];
  return step && { ...visit, step, trouble: null };
}

/** How many steps there are behind this one. */
export function stepsBack(visit: Visit): number {
  const before = back(visit);
  return before ? 1 + stepsBack(before) : 0;
}

/** The account that was asked for, or that somebody here has it already. */
export function found(visit: Visit, account: Account): Visit {
  const known = { ...visit, username: account.username, account };
  if (account.player_id === null) return { ...known, step: 'confirm', trouble: null };
  return { ...known, trouble: { says: `${account.username} is already here. Open their games?`, remedies: ['open'], player: account.player_id, waits: false } };
}

/** What a request that failed says: the server's code, its words, and whether the server itself answered. */
export interface Failure {
  readonly code: string;
  readonly message: string;
  readonly status: number | null;
}

const trouble = (says: string, remedies: readonly Remedy[] = [], waits = false): Trouble => ({ says, remedies, player: null, waits });

/** What stands in the way after a failure, in words for the player, with the ways on. */
export function troubleOf({ site, username, step }: Pick<Visit, 'site' | 'username' | 'step'>, { code, message, status }: Failure): Trouble {
  const looking = step === 'account' || step === 'confirm';
  // Only our own server puts a reason into a 503. Without one it is the server that is away.
  if (code === 'unavailable' && status !== 503) return trouble(NOT_RUNNING, [], true);
  if (looking && code === 'unavailable') return trouble(`${SITE_NAME[site]} is not answering. You can start without it, and I will look again later.`, ['without', 'again']);
  if (looking && code === 'not_found') return trouble(`I cannot find ${username} on ${SITE_NAME[site]}. Is it spelt like that, or is it on ${SITE_NAME[otherSite(site)]}?`, ['other_site']);
  return trouble(message, code === 'bad_request' ? [] : ['again']);
}

export const REMEDY: Readonly<Record<Exclude<Remedy, 'other_site'>, string>> = { without: 'Start without it', again: 'Try again', open: 'Open their games' };
export const remedyLabel = (remedy: Remedy, site: PlayerSite): string => (remedy === 'other_site' ? `Look on ${SITE_NAME[otherSite(site)]}` : REMEDY[remedy]);

// ---------- the account ----------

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
    played ? played[0]!.toUpperCase() + played.slice(1) : 'No rated games yet',
    year ? `On ${SITE_NAME[site]} since ${year}` : `On ${SITE_NAME[site]}`,
  ];
}

// ---------- the board ----------

export const YOURS = 'Go on, move something. The board is always yours.';

/** The line under the board: whose turn it is and what was played, in words that need no chess. */
export function noteOf(board: Board): string {
  if (!hasBegun(board)) return YOURS;
  const theirs = colorName(other(board.side));
  const result = resultOf(board);
  if (result !== null) {
    const how = playEnding(board) === 'checkmate' ? 'Checkmate. ' : '';
    return result === 'drew' ? 'The game is a draw.' : `${how}${result === 'won' ? 'You won' : `${theirs} won`}.`;
  }
  if (owesMove(board)) return `${theirs} is thinking.`;
  const last = board.line.moves.at(-1);
  return last && turnOf(playFen(board)) === board.side ? `${theirs} played ${sayMove(last.san)}. Your move.` : 'Your move.';
}

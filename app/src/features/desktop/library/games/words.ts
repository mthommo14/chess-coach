// What the page of games says: its first sentence, its sections by time, its rows and what goes on. Pure.
import type { GameReview, GameSummary, Job } from '@/api/types';
import { formatDate } from '@/lib/time';

import { firstSentences, gameTitle, plural } from '../../format';
import type { Filter } from '../../games';
import { colorName, other } from '../../store/model';
import { shortOpening } from '../../store/names';

// ---------- the first sentence ----------

/** The number of the move that comes after so many plies of a game. */
function numberAfter(start: string, plies: number): number {
  const [, turn, , , , first] = start.split(' ');
  return Number(first) + Math.floor((plies + (turn === 'b' ? 1 : 0)) / 2);
}

/**
 * How a game of so many plies ended, when the board does not show it and the verdict does not say it. A game of others
 * (`players`) is told from one side, and whoever lost it is White or Black there, never the player.
 */
export function endedOf({ how, outcome, verdict, start_fen: start, players, color }: Pick<GameReview, 'how' | 'outcome' | 'verdict' | 'start_fen' | 'players' | 'color'>, plies: number): string | null {
  const lost = outcome === 'lost';
  const who = players ? colorName(lost ? color : other(color)) : lost ? 'You' : 'They';
  const after = `after move ${numberAfter(start, plies - 1)}`;
  switch (how) {
    case 'timeout': return /on time/i.test(verdict ?? '') ? null : `${who} ran out of time on move ${numberAfter(start, plies)}.`;
    case 'resigned': return `${who} resigned ${after}.`;
    case 'abandoned': return `${who} left the game ${after}.`;
    case 'agreed': return `${players ? 'They' : 'You'} agreed a draw ${after}.`;
    case 'repetition': return 'It was a draw because the same position came three times.';
    case '50move': return 'It was a draw after fifty moves without a capture or a pawn move.';
    case 'timevsinsufficient': return 'Time ran out, and it was a draw because the other side had too few pieces to give mate.';
    default: return null;
  }
}

export interface Lead {
  readonly lead: string;
  readonly about: string;
}

/** The server's sentence on the move a game turned on, at the end of its verdict. */
const TURN = /The turn came when (you|they|White|Black) played (\d+)(\.+\S+): (your|their|White's|Black's) win chance went from (\d+)% to (\d+)%\.$/;

/** Whether one move decided it, which is what its board then shows. */
export const didTurn = ({ verdict }: Pick<GameSummary, 'verdict'>): boolean => TURN.test(verdict ?? '');

const LAST = {
  won: (opponent: string) => `You beat ${opponent} in your last game.`,
  lost: (opponent: string) => `You lost your last game to ${opponent}.`,
  drew: (opponent: string) => `You drew your last game with ${opponent}.`,
} as const;

/** What is so about the newest game. */
export function leadOf({ outcome, opponent, verdict }: Pick<GameSummary, 'outcome' | 'opponent' | 'verdict'>): Lead {
  if (!verdict) return { lead: LAST[outcome](opponent), about: 'I have not looked at it yet.' };
  const turn = TURN.exec(verdict);
  if (!turn) return { lead: firstSentences(verdict, 1), about: `That was your last game, against ${opponent}.` };
  const [, who, move, played, whose, before, after] = turn;
  return { lead: `Your last game turned on move ${move}.`, about: `${who === 'you' ? 'You' : 'They'} played ${move}${played}, and ${whose} win chance went from ${before}% to ${after}%.` };
}

// ---------- the sections ----------

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

interface Day {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  /** Counts the days, so that two can be compared. */
  readonly number: number;
}

/** The day something was on, where the player lives. */
function dayOf(iso: string): Day {
  const [day, name, year] = formatDate(iso).split(' ');
  const month = MONTHS.indexOf(name ?? '');
  return { year: Number(year), month, day: Number(day), number: Date.UTC(Number(year), month, Number(day)) / 86_400_000 };
}

/** Monday is 0. The first day that is counted was a Thursday. */
const weekday = ({ number }: Day) => (number + 3) % 7;

export interface Dated<Game> {
  readonly game: Game;
  /** The day, as short as it can be said there. */
  readonly end: string;
}

export interface Section<Game> {
  readonly title: string;
  readonly games: readonly Dated<Game>[];
}

/** Where a day stands: this week, last week, or its month. */
function placeOf(day: Day, today: Day): { readonly title: string; readonly end: string } {
  if (day.number >= today.number) return { title: 'This week', end: 'Today' };
  const monday = today.number - weekday(today);
  const yesterday = day.number === today.number - 1;
  const end = yesterday ? 'Yesterday' : `${day.day} ${MONTHS[day.month]}`;
  if (day.number >= monday) return { title: 'This week', end: yesterday ? end : WEEKDAYS[weekday(day)]! };
  if (day.number >= monday - 7) return { title: 'Last week', end };
  if (day.year !== today.year) return { title: `${NAMES[day.month]} ${day.year}`, end };
  return { title: day.month === today.month ? `Earlier in ${NAMES[day.month]}` : NAMES[day.month]!, end };
}

/** Games by the time they ended, the newest first. */
export function sectionsOf<Game extends Pick<GameSummary, 'ended_at'>>(games: readonly Game[], now: Date): readonly Section<Game>[] {
  const today = dayOf(now.toISOString());
  const sections: { readonly title: string; readonly games: Dated<Game>[] }[] = [];
  for (const game of games) {
    const { title, end } = placeOf(dayOf(game.ended_at), today);
    const last = sections.at(-1);
    if (last?.title === title) last.games.push({ game, end });
    else sections.push({ title, games: [{ game, end }] });
  }
  return sections;
}

// ---------- a row ----------

/** `whole` says the opening with its line, so that a search shows what it found. */
export function rowOf({ opening, verdict, ...game }: Pick<GameSummary, 'outcome' | 'opponent' | 'players' | 'opening' | 'verdict'>, whole = false): { readonly title: string; readonly detail: string } {
  const how = verdict ? firstSentences(verdict, 1) : 'Not looked at yet';
  return { title: gameTitle(game), detail: opening ? `${whole ? opening : shortOpening(opening)}. ${how}` : how };
}

// ---------- the filter ----------

export const FILTERS: readonly { readonly value: Filter; readonly label: string; readonly head?: string }[] = [
  { value: 'all', label: 'All games' },
  { value: 'won', label: 'Wins', head: 'Result' },
  { value: 'lost', label: 'Losses' },
  { value: 'drew', label: 'Draws' },
  { value: 'rapid', label: 'Rapid', head: 'Speed' },
  { value: 'blitz', label: 'Blitz' },
  { value: 'bullet', label: 'Bullet' },
  { value: 'daily', label: 'Daily' },
  { value: 'others', label: 'Other games', head: 'Counts for nothing' },
];

export const filterName = (filter: Filter): string => FILTERS.find(({ value }) => value === filter)!.label;

// ---------- work that goes on ----------

/** What a job is doing, with how far it has got where that is known. */
export function jobWords({ kind, step, done, total }: Pick<Job, 'kind' | 'step' | 'done' | 'total'>): string {
  const what = step ?? (kind === 'game' ? 'Waiting for Stockfish' : 'Looking for new games');
  return total > 0 ? `${what}, ${done} of ${total}` : what;
}

/** Where a job was at a moment. */
export interface Mark {
  readonly at: number;
  readonly done: number;
}

const ENOUGH_MS = 20_000;
const ENOUGH_DONE = 2;

/**
 * How long is left, going by what this computer has done while somebody watched. Null until enough of it was done to say,
 * for how fast another computer is says nothing about this one.
 */
export function timeLeft(first: Mark, now: Mark, total: number): string | null {
  const done = now.done - first.done;
  const ms = now.at - first.at;
  if (done < ENOUGH_DONE || ms < ENOUGH_MS || now.done >= total) return null;
  const minutes = ((total - now.done) * ms) / done / 60_000;
  if (minutes < 1) return 'less than a minute left';
  if (minutes < 90) return `about ${plural(Math.round(minutes), 'minute')} left`;
  return `about ${plural(Math.round(minutes / 60), 'hour')} left`;
}

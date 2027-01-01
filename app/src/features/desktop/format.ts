// How the desktop screens write scores, dates, moves and results. Pure.
import type { GameOutcome, GameSummary } from '@/api/types';
import { formatDate } from '@/lib/time';

/** The same words at the beginning of a sentence, and in the middle of one. */
export const upperFirst = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);
export const lowerFirst = (words: string): string => words.charAt(0).toLowerCase() + words.slice(1);

/** Turns what follows it around, or is no letter at all. Joiners stay: names in some scripts are written with them. */
const NOT_WRITTEN = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]+/g;

/** A name as it can be shown among other words, whoever wrote it. Empty when nothing of it can be seen. */
export function plainName(name: string): string {
  const plain = name.replace(/\s+/g, ' ').replace(NOT_WRITTEN, '').trim();
  return /[^\p{C}\p{Z}]/u.test(plain) ? plain : '';
}

const MATE = 10000;
/** Nobody evaluates to 90 pawns, so anything past this is a stored mate. */
const MATE_FROM = 9000;

/** Moves until mate, signed for the side that gives it; 0 when mate is on the board; null when there is none. */
export function mateIn(cp: number): number | null {
  if (Math.abs(cp) < MATE_FROM) return null;
  return (MATE - Math.abs(cp)) * Math.sign(cp);
}

/**
 * White's chance to win in percent, as Lichess reads it from the games of strong players. Half of the draws count for each
 * side. The server has the same (`win_pct` in stockfish.py).
 */
export const winChance = (cp: number): number => 100 / (1 + Math.exp(-0.00368208 * cp));

/** White's share of the bar and of the graph, in percent. Only a mate reaches the end. */
export function barPercent(cp: number): number {
  if (mateIn(cp) !== null) return cp > 0 ? 100 : 0;
  return Math.min(99, Math.max(1, winChance(cp)));
}

export interface Chance {
  readonly white: number;
  readonly black: number;
}

/** What each side is told, in whole percent that come to 100 together. Only a mate is 100 and 0. */
export function chanceOf(cp: number): Chance {
  const white = Math.round(barPercent(cp));
  return { white, black: 100 - white };
}

/** A chance as the bar and what stands for it write it. A side that mates does not win so often, it wins: 100 and 0 have no percent sign. */
export const chanceText = (percent: number): string => (percent === 100 || percent === 0 ? `${percent}` : `${percent}%`);

/** A score that is told as this chance of White's. Not for 100 and 0, which are mates and say in how many moves. */
export const scoreFor = (white: number): number => Math.round(Math.log(white / (100 - white)) / 0.00368208);

/** White's chance in percent as somebody says it: "White is a little better". */
export function standingWords(white: number): string {
  const side = white > 50 ? 'White' : 'Black';
  const lead = Math.abs(white - 50);
  if (lead < 5) return 'Level';
  if (lead < 20) return `${side} is a little better`;
  return lead < 35 ? `${side} is better` : `${side} is winning`;
}

/** What Stockfish thinks, the same way, or how soon it is mate. */
export function evaluationWords(cp: number): string {
  const mate = mateIn(cp);
  if (mate === null) return standingWords(barPercent(cp));
  return mate === 0 ? 'Checkmate' : `${cp > 0 ? 'White' : 'Black'} mates in ${Math.abs(mate)}`;
}

/** The same as a number, of the side that is ahead: "White 62%", "50% each", or "Mate in 3". */
export function chanceWords(cp: number): string {
  const mate = mateIn(cp);
  if (mate !== null) return mate === 0 ? 'Checkmate' : `Mate in ${Math.abs(mate)}`;
  const { white, black } = chanceOf(cp);
  if (white === black) return '50% each';
  return white > black ? `White ${white}%` : `Black ${black}%`;
}

const MONTHS: Record<string, string> = {
  Jan: 'January', Feb: 'February', Mar: 'March', Apr: 'April', May: 'May', Jun: 'June',
  Jul: 'July', Aug: 'August', Sep: 'September', Oct: 'October', Nov: 'November', Dec: 'December',
};

/** When a game was played, as well as it is known: a moment, or "1858-03" or "1858" for an old one that says no more. */
export const playedAt = ({ ended_at: at, dated }: Pick<GameSummary, 'ended_at' | 'dated'>): string => dated ?? at;

/** "Mar 1858" or "1858" where no more is known. Null for a moment. */
export function partOfDay(at: string): string | null {
  const [, year, month] = /^(\d{4})(?:-(\d\d))?$/.exec(at) ?? [];
  return year ? [month && Object.keys(MONTHS)[Number(month) - 1], year].filter(Boolean).join(' ') : null;
}

/** "Today", "Yesterday" or "21 Dec", with the year when it is not this one, in the player's time zone. */
function shortDay(iso: string, now: Date): string {
  const part = partOfDay(iso);
  if (part) return part;
  const day = formatDate(iso);
  const today = formatDate(now.toISOString());
  if (day === today) return 'Today';
  if (day === formatDate(new Date(now.getTime() - 86_400_000).toISOString())) return 'Yesterday';
  return day.endsWith(today.slice(-4)) ? day.slice(0, -5) : day;
}

/** The day alone, with the month in full: "21 December". */
export function dayText(iso: string, now: Date = new Date()): string {
  return shortDay(iso, now).replace(/[A-Z][a-z]{2}(?= |$)/, (month) => MONTHS[month] ?? month);
}

/** "today", "yesterday", "on 21 December" or "in 1858", in the middle of a sentence. */
export function onDay(iso: string, now?: Date): string {
  const day = dayText(iso, now);
  if (partOfDay(iso)) return `in ${day}`;
  return /^\d/.test(day) ? `on ${day}` : lowerFirst(day);
}

const AGAINST: Record<GameOutcome, string> = { won: 'Beat', lost: 'Lost to', drew: 'Drew with' };
/** What a game is called: who played, for a game of others, and else how it went. */
export const gameTitle = ({ outcome, opponent, players }: Pick<GameSummary, 'outcome' | 'opponent' | 'players'>) => players ?? outcomeText(outcome, opponent);
/** "Lost to Alex". */
export const outcomeText = (outcome: GameOutcome, opponent: string) => `${AGAINST[outcome]} ${opponent}`;

/** "7.Nd5#" or "6...Ke7" for the move at a ply, counting from 1, of a game that began from this position. */
export function plyName(start: string, ply: number, san: string): string {
  const fields = start.split(' ');
  const half = (Number(fields[5]) - 1) * 2 + (fields[1] === 'b' ? 1 : 0) + ply;
  return `${Math.ceil(half / 2)}${half % 2 === 1 ? '.' : '...'}${san}`;
}

/** The first few sentences of a text. */
export function firstSentences(text: string, count: number): string {
  // Move numbers have dots too, so a sentence ends where a space and a capital follow.
  return text.split(/(?<=[.!?]) (?=[A-Z])/).slice(0, count).join(' ');
}

const COUNTS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
/** "three", and 14 where a word would be long. */
export const countWord = (count: number): string => COUNTS[count] ?? String(count);

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString('en')} ${count === 1 ? one : many}`;
}

const PIECES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' } as const;

const SAID = /^([KQRBN])?([a-h])?([1-8])?(x)?([a-h][1-8])(?:=([QRBN]))?([+#])?/;

/** A move as it is read out: "knight takes f7, check", "rook from a to d1". What is not a move stays as it is. */
export function sayMove(san: string): string {
  const ends = (sign: string | undefined) => (sign === '+' ? ', check' : sign === '#' ? ', checkmate' : '');
  const castles = /^O-O(-O)?([+#])?/.exec(san);
  if (castles) return `castles ${castles[1] ? 'queenside' : 'kingside'}${ends(castles[2])}`;
  const move = SAID.exec(san);
  if (!move) return san;
  const [, piece, file = '', rank = '', takes, to, becomes, sign] = move;
  const name = (letter: string) => PIECES[letter.toLowerCase() as keyof typeof PIECES];
  // Which of two knights moves, or the file a pawn comes from.
  const from = `${file}${rank}`;
  return `${piece ? name(piece) : 'pawn'}${from ? ` from ${from}` : ''}${takes ? ' takes' : from ? ' to' : ''} ${to}${becomes ? `, becomes a ${name(becomes)}` : ''}${ends(sign)}`;
}

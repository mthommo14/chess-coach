// How the desktop screens write scores, clocks, dates and results. Pure.
import type { GameOutcome, GameSummary } from '@/api/types';
import { formatDate } from '@/lib/time';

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

/** How far a pawn's worth moves the bar: a lead of a few pawns nearly fills it. */
const BAR_SCALE = 370;

/** White's share of the bar and of the graph, in percent. Only a mate reaches the end. */
export function barPercent(cp: number): number {
  if (mateIn(cp) !== null) return cp > 0 ? 100 : 0;
  return Math.min(98, Math.max(2, 100 / (1 + Math.exp(-cp / BAR_SCALE))));
}

/** What Stockfish thinks as somebody says it: "White is a little better". */
export function evaluationWords(cp: number): string {
  const mate = mateIn(cp);
  const side = cp > 0 ? 'White' : 'Black';
  if (mate === 0) return 'Checkmate';
  if (mate !== null) return `${side} mates in ${Math.abs(mate)}`;
  const lead = Math.abs(barPercent(cp) - 50);
  if (lead <= 5) return 'Level';
  if (lead <= 15) return `${side} is a little better`;
  return lead <= 30 ? `${side} is better` : `${side} is winning`;
}

/** The same as a number, White's, in pawns: "+0.4", "−2.2", or "Mate in 3". */
export function evaluationNumber(cp: number): string {
  const mate = mateIn(cp);
  if (mate !== null) return mate === 0 ? 'Checkmate' : `Mate in ${Math.abs(mate)}`;
  const tenths = Math.round(Math.abs(cp) / 10);
  return `${tenths === 0 ? '' : cp > 0 ? '+' : '−'}${(tenths / 10).toFixed(1)}`;
}

/** "10 min" for "600", "15 + 10" for "900+10", "3 days" for a daily game. */
export function timeText(control: string | null): string {
  const daily = /^1\/(\d+)$/.exec(control ?? '');
  if (daily) return plural(Math.round(Number(daily[1]) / 86400), 'day');
  const live = /^(\d+)(?:\+(\d+))?$/.exec(control ?? '');
  if (!live) return control ?? '';
  const base = Number(live[1]);
  const added = Number(live[2] ?? 0);
  const minutes = base % 60 === 0 ? base / 60 : (base / 60).toFixed(1);
  if (added > 0) return `${minutes} + ${added}`;
  return base < 60 ? `${base} s` : `${minutes} min`;
}

const MONTHS: Record<string, string> = {
  Jan: 'January', Feb: 'February', Mar: 'March', Apr: 'April', May: 'May', Jun: 'June',
  Jul: 'July', Aug: 'August', Sep: 'September', Oct: 'October', Nov: 'November', Dec: 'December',
};

/** "Today", "Yesterday" or "21 Dec", with the year when it is not this one, in the player's time zone. */
function shortDay(iso: string, now: Date): string {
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

export const OUTCOME: Record<GameOutcome, string> = { won: 'Win', lost: 'Loss', drew: 'Draw' };

const AGAINST: Record<GameOutcome, string> = { won: 'Beat', lost: 'Lost to', drew: 'Drew with' };
/** "Lost to Alex". */
/** What a game is called: who played, for a game of others, and else how it went. */
export const gameTitle = ({ outcome, opponent, players }: Pick<GameSummary, 'outcome' | 'opponent' | 'players'>) => players ?? outcomeText(outcome, opponent);
export const outcomeText = (outcome: GameOutcome, opponent: string) => `${AGAINST[outcome]} ${opponent}`;

/** "7.Nd5#" or "6...Ke7" for the move at a ply, counting from 1. */
export function plyName(ply: number, san: string): string {
  return `${Math.ceil(ply / 2)}${ply % 2 === 1 ? '.' : '...'}${san}`;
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

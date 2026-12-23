// How the desktop screens write scores, clocks, dates and results. Pure.
import type { Color, GameOutcome, ReviewMove } from '@/api/types';
import { formatPerthDate, formatPerthTime } from '@/lib/time';

const MATE = 10000;
/** Nobody evaluates to 90 pawns, so anything past this is a stored mate. */
const MATE_FROM = 9000;

/** Moves until mate, signed for the side that gives it; 0 when mate is on the board; null when there is none. */
export function mateIn(cp: number): number | null {
  if (Math.abs(cp) < MATE_FROM) return null;
  return (MATE - Math.abs(cp)) * Math.sign(cp);
}

/** White's score with a true minus sign: "+0.35", "−1.20", "+M3", or who mated. */
export function scoreText(cp: number | null | undefined): string {
  if (cp === null || cp === undefined) return 'No evaluation';
  const mate = mateIn(cp);
  if (mate === null) {
    const pawns = cp / 100;
    return `${pawns > 0 ? '+' : pawns < 0 ? '−' : ''}${Math.abs(pawns).toFixed(2)}`;
  }
  if (mate === 0) return cp > 0 ? 'White mates' : 'Black mates';
  return `${mate > 0 ? '+' : '−'}M${Math.abs(mate)}`;
}

/** The short score for the evaluation bar, which has room for three characters: "0.4", "12" or "M3". */
export function barText(cp: number): string {
  const mate = mateIn(cp);
  if (mate !== null) return mate === 0 ? '#' : `M${Math.abs(mate)}`;
  const tenths = Math.round(Math.abs(cp) / 10);
  return tenths < 100 ? (tenths / 10).toFixed(1) : (Math.abs(cp) / 100).toFixed(0);
}

/** White's win chance in percent, by the engine's own formula (`stockfish.win_pct`), so a picture and a sentence agree. */
function whiteWins(cp: number): number {
  return 100 / (1 + Math.exp(-0.00368208 * cp));
}

/** How much of the bar is White's, in percent. Only a mate fills it. */
export function barPercent(cp: number): number {
  if (mateIn(cp) !== null) return cp > 0 ? 100 : 0;
  return Math.min(99, Math.max(1, whiteWins(cp)));
}

/** Where White's win chance sits on the graph, 0 at the top and 1 at the bottom. The line and its dots stay off the edges. */
export function graphY(cp: number): number {
  return Math.min(0.96, Math.max(0.04, 1 - whiteWins(cp) / 100));
}

/** "10 + 0" for "600", "15 + 10" for "900+10", "3 days" for a daily game. */
export function timeControlText(control: string | null): string {
  if (!control) return 'Unknown time control';
  const daily = /^1\/(\d+)$/.exec(control);
  if (daily) {
    const days = Math.round(Number(daily[1]) / 86400);
    return `${days} ${days === 1 ? 'day' : 'days'} a move`;
  }
  const live = /^(\d+)(?:\+(\d+))?$/.exec(control);
  if (!live) return control;
  const base = Number(live[1]);
  const minutes = base % 60 === 0 ? String(base / 60) : base < 60 ? `${base}s` : (base / 60).toFixed(1);
  return `${minutes} + ${live[2] ?? 0}`;
}

/** A clock as "9:52" or "1:02:03", whole seconds. */
export function clockText(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return '–:––';
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = String(total % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}

/** The time a move took: "<1s", "16s", "1m 05s". */
export function secondsText(seconds: number): string {
  if (seconds < 0.5) return '<1s';
  const total = Math.round(seconds);
  return total < 60 ? `${total}s` : `${Math.floor(total / 60)}m ${String(total % 60).padStart(2, '0')}s`;
}

const MONTHS: Record<string, string> = {
  Jan: 'January', Feb: 'February', Mar: 'March', Apr: 'April', May: 'May', Jun: 'June',
  Jul: 'July', Aug: 'August', Sep: 'September', Oct: 'October', Nov: 'November', Dec: 'December',
};

/** "Today", "Yesterday" or "21 Dec", with the year when it is not this one, in Perth time. */
function shortDay(iso: string, now: Date): string {
  const day = formatPerthDate(iso);
  const today = formatPerthDate(now.toISOString());
  if (day === today) return 'Today';
  if (day === formatPerthDate(new Date(now.getTime() - 86_400_000).toISOString())) return 'Yesterday';
  return day.endsWith(today.slice(-4)) ? day.slice(0, -5) : day;
}

/** "Today, 7:38 pm", "Yesterday, 6:12 pm", "21 Dec, 8:10 pm", in Perth time. */
export function whenText(iso: string, now: Date = new Date()): string {
  const day = shortDay(iso, now);
  return day && `${day}, ${formatPerthTime(iso)}`;
}

/** How long ago, as short as it can be said: "7m", "14h", "3d", then the date. */
export function agoText(iso: string, now: Date = new Date()): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - Date.parse(iso)) / 60_000));
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h`;
  if (minutes < 7 * 24 * 60) return `${Math.floor(minutes / (24 * 60))}d`;
  return shortDay(iso, now);
}

/** The day alone, with the month in full: "21 December". */
export function dayText(iso: string, now: Date = new Date()): string {
  return shortDay(iso, now).replace(/[A-Z][a-z]{2}(?= |$)/, (month) => MONTHS[month] ?? month);
}

/** "2 wins, 1 loss" for the games of a day. */
export function tallyText(games: readonly { readonly outcome: GameOutcome }[]): string {
  const count = (outcome: GameOutcome) => games.filter((game) => game.outcome === outcome).length;
  return [
    [count('won'), 'win', 'wins'],
    [count('drew'), 'draw', 'draws'],
    [count('lost'), 'loss', 'losses'],
  ]
    .filter(([games]) => games !== 0)
    .map(([games, one, many]) => `${games} ${games === 1 ? one : many}`)
    .join(', ');
}

/** Over the games of a day when the newest of them leads the page: "Other games yesterday", "Other games on 20 December". */
export function otherGames(day: string): string {
  return `Other games ${day === 'Today' || day === 'Yesterday' ? day.toLowerCase() : `on ${day}`}`;
}

/** What a set holds, with its number of puzzles in front unless the reason for the set already adds up to it. */
export function setContents(count: number, rationale: string): string {
  const stated = [...rationale.matchAll(/\b(\d+) (?:(?:Lichess )?puzzles?|from)\b/g)].reduce((sum, [, some]) => sum + Number(some), 0);
  return stated === count ? rationale : `${plural(count, 'puzzle')}. ${rationale}`;
}

/** Keeps "f-pawn" and "h-file" on one line: a joiner after the hyphen, because Inter has no hyphen of its own for that. */
export const unbroken = (text: string) => text.replace(/\b([a-h])-(?=pawn|file|rook)/g, '$1-\u2060');

/** The opening without its variation: "French Defense" for "French Defense: Normal Variation". */
export const familyOf = (opening: string) => opening.split(':')[0]!;

export const OUTCOME: Record<GameOutcome, string> = { won: 'Win', lost: 'Loss', drew: 'Draw' };

/** The result as a headline: "Win against Alex", "Loss to Alex", "Draw with Alex". */
export const RESULT_WITH: Record<GameOutcome, string> = { won: 'Win against', lost: 'Loss to', drew: 'Draw with' };

const HOW: Record<string, string> = {
  resigned: 'by resignation',
  checkmated: 'by checkmate',
  timeout: 'on time',
  abandoned: 'by abandonment',
  repetition: 'by repetition',
  stalemate: 'by stalemate',
  insufficient: 'no mating material',
  '50move': 'by the 50-move rule',
  agreed: 'by agreement',
  timevsinsufficient: 'on time, no mating material',
};

export function howText(how: string | null): string {
  return how ? (HOW[how] ?? how) : '';
}

/** The game's score as printed in notation. */
export function resultText(outcome: GameOutcome, color: Color): string {
  if (outcome === 'drew') return '½-½';
  return (outcome === 'won') === (color === 'white') ? '1-0' : '0-1';
}

/** "7.Nd5#" or "6...Ke7" for the move at a ply, counting from 1. */
export function plyName(ply: number, san: string): string {
  return `${Math.ceil(ply / 2)}${ply % 2 === 1 ? '.' : '...'}${san}`;
}

/** The first few sentences of a text. */
export function firstSentences(text: string, count: number): string {
  // Move numbers have dots too, so a sentence ends where a space and a capital follow.
  return text.split(/(?<=[.!?]) (?=[A-Z])/).slice(0, count).join(' ');
}

/** The verdict's headline and the sentence that backs it up. */
export function splitVerdict(verdict: string): { readonly head: string; readonly rest: string } {
  // Move numbers have dots too, so the break is a full stop followed by a space and a capital.
  const at = verdict.search(/\. [A-Z]/);
  if (at === -1) return { head: verdict.replace(/\.$/, ''), rest: '' };
  return { head: verdict.slice(0, at), rest: verdict.slice(at + 2) };
}

/** What each side's clock showed after `ply` half-moves. */
export function clocksAt(moves: readonly ReviewMove[], ply: number, base: number | null) {
  const last = (parity: number) => {
    for (let at = Math.min(ply, moves.length); at > 0; at -= 1) {
      if (at % 2 === parity) return moves[at - 1]!.clock_s;
    }
    return base;
  };
  return { white: last(1), black: last(0) };
}

/** The clock each side started with, or null when the time control does not say. */
export function baseSeconds(control: string | null): number | null {
  const live = /^(\d+)(?:\+\d+)?$/.exec(control ?? '');
  return live ? Number(live[1]) : null;
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString('en')} ${count === 1 ? one : many}`;
}

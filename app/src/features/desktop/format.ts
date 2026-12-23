// How the desktop screens write scores, clocks, dates and results. Pure.
import { Chess, type Square } from 'chess.js';

import type { GameOutcome } from '@/api/types';
import { formatDate } from '@/lib/time';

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

/** How far a pawn's worth moves the bar: a lead of a few pawns nearly fills it. */
const BAR_SCALE = 370;

/** White's share of the bar and of the graph, in percent. Only a mate reaches the end. */
export function barPercent(cp: number): number {
  if (mateIn(cp) !== null) return cp > 0 ? 100 : 0;
  return Math.min(98, Math.max(2, 100 / (1 + Math.exp(-cp / BAR_SCALE))));
}

/** The first moves of a line with their numbers, as "19... Nf3+ 20. Kg2 Nxd4". */
export function lineText(fen: string, moves: readonly { readonly san: string }[], most = 6): string {
  const fields = fen.split(' ');
  let number = Number(fields[5]) || 1;
  let white = fields[1] !== 'b';
  return moves
    .slice(0, most)
    .map(({ san }, index) => {
      const text = white ? `${number}. ${san}` : `${index === 0 ? `${number}... ` : ''}${san}`;
      if (!white) number += 1;
      white = !white;
      return text;
    })
    .join(' ');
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

/** "7.Nd5#" or "6...Ke7" for the move at a ply, counting from 1. */
export function plyName(ply: number, san: string): string {
  return `${Math.ceil(ply / 2)}${ply % 2 === 1 ? '.' : '...'}${san}`;
}

/** The first few sentences of a text. */
export function firstSentences(text: string, count: number): string {
  // Move numbers have dots too, so a sentence ends where a space and a capital follow.
  return text.split(/(?<=[.!?]) (?=[A-Z])/).slice(0, count).join(' ');
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString('en')} ${count === 1 ? one : many}`;
}

const PIECES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' } as const;

/** A hint in words: the piece to move, and where it is. There is only one king, so its square is not needed. */
export function hintText(fen: string, square: string): string {
  const type = new Chess(fen).get(square as Square)?.type;
  return type === 'k' ? 'Look at your king.' : `Look at your ${type ? PIECES[type] : 'piece'} on ${square}.`;
}

// What a board is about, in one row over its moves: the parts of a lesson, the course of a game, or the puzzles of a set.
// Pure. Which of them it is follows from the board alone and not from what has been loaded, so the row never comes in
// later and pushes the controls down.
import type { AiGame, GameReview, Walk } from '@/api/types';
import type { PuzzleSession } from '@/features/puzzle/session';

import { barPercent, plyName } from '../format';
import { moveName } from '../store/line';
import { gradeName, gradeOf, type Grade } from '../reviewModel';
import type { Board } from '../store/model';

export type SlotKind = 'chapters' | 'graph' | 'pips' | null;

export function slotOf({ subject, caption }: Pick<Board, 'subject' | 'caption'>): SlotKind {
  if (caption) return null;
  switch (subject.kind) {
    case 'walk':
      return 'chapters';
    case 'game':
    case 'ai':
      return 'graph';
    case 'puzzles':
      // One by itself has nothing to count.
      return subject.count === 1 ? null : 'pips';
    case 'play':
    case 'lesson':
    case 'note':
      return null;
  }
}

// ---------- the parts of a lesson ----------

export interface Chapter {
  readonly id: string;
  readonly name: string;
  /** How far along, from 0 to 1. */
  readonly done: number;
  readonly current: boolean;
}

export const chaptersOf = (walk: Pick<Walk, 'parts' | 'part' | 'step' | 'steps' | 'status'>): readonly Chapter[] =>
  walk.parts.map((part) => {
    const current = part.id === walk.part;
    const over = part.done || (current && (walk.status === 'part_done' || walk.status === 'done'));
    return { id: part.id, name: part.name, current, done: over ? 1 : current && walk.steps > 0 ? Math.max(0, walk.step - 1) / walk.steps : 0 };
  });

// ---------- the course of a game ----------

export interface Moment {
  readonly ply: number;
  readonly grade: Grade;
  /** "15...Qg5+, blunder" */
  readonly name: string;
}

export interface Course {
  /** White's share after every move from the start, in percent. It may be shorter than the game. */
  readonly shares: readonly number[];
  /** How many moves wide the graph is. */
  readonly total: number;
  readonly moments: readonly Moment[];
  /** Said with the place on the graph. */
  readonly names: readonly string[];
}

/** While Stockfish looks at the game, the graph has room for the moves that follow. */
export function courseOfGame(review: Pick<GameReview, 'moves' | 'moments' | 'line'>): Course {
  const { moves } = review;
  return {
    shares: [50, ...moves.map((move) => barPercent(move.eval_cp))],
    total: Math.max(moves.length, review.line.length),
    moments: review.moments.flatMap(({ ply }) => {
      const move = moves[ply - 1];
      if (!move) return [];
      const grade = gradeOf(move);
      return [{ ply, grade, name: `${moveName(move.fen_before, move.san)}, ${gradeName(grade).toLowerCase()}` }];
    }),
    names: moves.map((move) => moveName(move.fen_before, move.san)),
  };
}

/** The least a game that is still going on is drawn as wide as, so that there is room for what comes. */
const ROOM = 60;

/** A game between AIs has Stockfish's numbers only once it is over. Before that `found` has what this browser worked out. */
export function courseOfAiGame(game: Pick<AiGame, 'moves' | 'status'>, found: readonly (number | null)[] = []): Course {
  const { moves, status } = game;
  const scores = moves.map((move, index) => move.eval_cp ?? found[index] ?? null);
  const end = scores.indexOf(null);
  const known = (end === -1 ? scores : scores.slice(0, end)) as number[];
  const over = status === 'done' || status === 'reviewing';
  return {
    shares: [50, ...known.map(barPercent)],
    total: over ? moves.length : Math.max(ROOM, Math.ceil((moves.length + 1) / 20) * 20 + 10),
    moments: moves.flatMap((move) => {
      const grade = move.label ? gradeOf({ label: move.label, mark: null }) : null;
      return grade && (grade === 'mistake' || grade === 'blunder') ? [{ ply: move.ply, grade, name: `${plyName(move.ply, move.san)}, ${gradeName(grade).toLowerCase()}` }] : [];
    }),
    names: moves.map((move) => plyName(move.ply, move.san)),
  };
}

/** The move at a place on the graph. A press on a moment or right beside it means the moment. */
export function plyAt(x: number, width: number, course: Pick<Course, 'total' | 'moments' | 'names'>, reach = 7): number {
  const { total, moments, names } = course;
  if (total === 0 || width <= 0) return 0;
  const near = moments.map(({ ply }) => ({ ply, away: Math.abs((ply / total) * width - x) })).sort((a, b) => a.away - b.away)[0];
  if (near && near.away <= reach) return near.ply;
  return Math.max(0, Math.min(names.length, Math.round((x / width) * total)));
}

/** Whether going from one move to another comes to a moment or over it. */
export const passes = (from: number, to: number, moments: Course['moments']): boolean =>
  moments.some(({ ply }) => (from < to ? ply > from && ply <= to : ply < from && ply >= to));

/** Where a key leads on the graph: a move, or with Page Up and Page Down a moment. Null when the key is not for it. */
export function plyByKey(key: string, ply: number, { names, moments }: Pick<Course, 'moments' | 'names'>): number | null {
  const last = names.length;
  switch (key) {
    case 'ArrowLeft':
    case 'ArrowDown':
      return Math.max(0, ply - 1);
    case 'ArrowRight':
    case 'ArrowUp':
      return Math.min(last, ply + 1);
    case 'Home':
      return 0;
    case 'End':
      return last;
    case 'PageUp':
      return moments.findLast((one) => one.ply < ply)?.ply ?? ply;
    case 'PageDown':
      return moments.find((one) => one.ply > ply)?.ply ?? ply;
    default:
      return null;
  }
}

// ---------- the puzzles of a set ----------

export type Pip = 'yes' | 'no' | 'open';

export interface Pips {
  readonly pips: readonly Pip[];
  /** The one on the board; -1 once the set is over. */
  readonly now: number;
  readonly count: string;
}

/** Those of a set that has yet to be made. */
export const pipsToCome = (count: number): Pips => ({ pips: Array.from({ length: count }, () => 'open' as const), now: 0, count: `Puzzle 1 of ${count}` });

/** A practice without an end shows the last of them. */
const LATELY = 12;

export function pipsOf(session: Pick<PuzzleSession, 'set' | 'index' | 'progress' | 'puzzle'>): Pips {
  const { set, index, progress, puzzle } = session;
  // Skipped is neither solved nor missed.
  const results = set.puzzles.map((one) => progress.results[one.id]);
  const pips = results.map((result): Pip => (!result || result.result === 'skipped' ? 'open' : result.firstTry ? 'yes' : 'no'));
  // On another computer only the server knows how a set went, and not which of its puzzles went wrong.
  if (index >= pips.length && !results.some(Boolean)) return { pips: [], now: -1, count: `${set.solved_first_try} of ${pips.length} solved first time` };
  const done = pips.filter((pip) => pip !== 'open').length;
  const over = !puzzle || puzzle.phase === 'solved' || puzzle.phase === 'failed' || puzzle.phase === 'skipped';
  const count = over && done > 0 ? `${pips.filter((pip) => pip === 'yes').length} of ${done} solved first time` : `Puzzle ${set.endless ? index + 1 : `${Math.min(index + 1, pips.length)} of ${pips.length}`}`;
  const from = set.endless ? Math.max(0, pips.length - LATELY) : 0;
  return { pips: pips.slice(from), now: index < pips.length && index >= from ? index - from : -1, count };
}

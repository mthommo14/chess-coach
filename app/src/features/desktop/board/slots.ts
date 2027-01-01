// What a board is about, beside its moves: the parts of a lesson, the course of a game, or the puzzles of a set.
// Pure. Which of them it is follows from the board alone and not from what has been loaded, so it never comes in later and
// pushes the moves down. Only the end of a game brings one, below the moves, and so does Stockfish when it begins to look at
// one of the player's.
import type { AiGame, GameReview, Walk } from '@/api/types';
import { isFinished } from '@/features/puzzle/puzzleMachine';
import type { PuzzleSession } from '@/features/puzzle/session';
import { furthestIndex } from '@/features/puzzle/setProgress';

import { barPercent, plyName } from '../format';
import { moveName, nameAt } from '../store/line';
import { gradeName, gradeOf, type Grade } from '../reviewModel';
import { turnOf, type Board } from '../store/model';
import { leadOf } from '../store/play';

type SlotKind = 'chapters' | 'graph' | 'tally' | null;

/** `over`: a game against Stockfish or between two people has ended on this board, and may be looked at. */
export function slotOf({ subject, caption }: Pick<Board, 'subject' | 'caption'>, over = false): SlotKind {
  if (caption) return null;
  switch (subject.kind) {
    case 'walk':
      return 'chapters';
    case 'game':
    case 'ai':
      return 'graph';
    case 'puzzles':
      // One by itself has nothing to count.
      return subject.count === 1 ? null : 'tally';
    case 'play':
      return over ? 'graph' : null;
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

/**
 * Whether a game has a graph, or will have one as soon as it is read, so that its place is kept and nothing moves when it
 * comes. One of the player's that Stockfish has not looked at has none, and the moves have that place.
 */
export const hasCourse = ({ subject }: Pick<Board, 'subject'>, review: Pick<GameReview, 'moves'> | null): boolean =>
  subject.kind !== 'game' || (review ? review.moves.length > 0 : !subject.ready || subject.moments !== null);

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

/** A graph has no holes: it ends where the first score is missing. */
function upToGap(scores: readonly (number | null)[]): readonly number[] {
  const end = scores.indexOf(null);
  return (end === -1 ? scores : scores.slice(0, end)) as readonly number[];
}

/** The least a game that is still going on is drawn as wide as, so that there is room for what comes. */
const ROOM = 60;

/** A game between AIs has Stockfish's numbers only once it is over. Before that `found` has what this browser worked out. */
export function courseOfAiGame(game: Pick<AiGame, 'start_fen' | 'moves' | 'status'>, found: readonly (number | null)[] = []): Course {
  const { start_fen: start, moves, status } = game;
  const scores = moves.map((move, index) => move.eval_cp ?? found[index] ?? null);
  const over = status === 'done' || status === 'reviewing';
  return {
    shares: [50, ...upToGap(scores).map(barPercent)],
    total: over ? moves.length : Math.max(ROOM, Math.ceil((moves.length + 1) / 20) * 20 + 10),
    moments: moves.flatMap((move) => {
      const grade = move.label ? gradeOf({ label: move.label, mark: null }) : null;
      return grade && (grade === 'mistake' || grade === 'blunder') ? [{ ply: move.ply, grade, name: `${plyName(start, move.ply, move.san)}, ${gradeName(grade).toLowerCase()}` }] : [];
    }),
    names: moves.map((move) => plyName(start, move.ply, move.san)),
  };
}

/** A smaller fall than this, in percent, turns no game. */
const TURN = 20;

/**
 * A game that was just played here, as far as this browser has come: `found` has White's score after every move. Its one
 * moment is the move that gave the most away, once all of them are known. They were looked at too quickly for more than that.
 * `first` is the score before the first move, for a game from the middle of another. The moves that led to the game are none
 * of its own, so they are on the graph and turn nothing.
 */
export function courseOfPlay(board: Pick<Board, 'subject' | 'line'>, found: readonly (number | null)[], first: number | null = null): Course {
  const { line } = board;
  const names = line.moves.map((_, index) => nameAt(line, index + 1)!);
  const shares = [first === null ? 50 : barPercent(first), ...upToGap(found).map(barPercent)];
  const course = { shares, total: names.length, moments: [], names };
  if (shares.length <= names.length) return course;
  const whiteBegins = turnOf(line.start) === 'white';
  // Where it is not known how it stood before the first move, that one is not weighed.
  const unweighed = Math.max(leadOf(board), first === null ? 1 : 0);
  const lost = names.map((_, index) => (index < unweighed ? 0 : (shares[index]! - shares[index + 1]!) * ((index % 2 === 0) === whiteBegins ? 1 : -1)));
  const most = Math.max(...lost);
  const ply = lost.indexOf(most) + 1;
  return most < TURN ? course : { ...course, moments: [{ ply, grade: 'blunder', name: `${names[ply - 1]!}, where it turned` }] };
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

export interface TallyRow {
  readonly number: number;
  /** "1450", or "Your game" for one out of the player's own games, which has no rating. */
  readonly about: string;
  /** Solved the first time, solved or shown after that, ended with a good move that was not the answer, skipped, or not played on this device. */
  readonly went: 'yes' | 'no' | 'good' | 'skipped' | null;
  /** Whether it can be opened: one after another, up to where the player has come. */
  readonly reached: boolean;
}

export interface Tally {
  readonly rows: readonly TallyRow[];
  /** The one on the board; -1 once the set is over. */
  readonly now: number;
  readonly count: string;
}

/** That of a set which has yet to be made or to be read again, with the puzzle that the player is at. */
export const tallyToCome = (count: number, now = 0): Tally => ({
  rows: Array.from({ length: count }, (_, at) => ({ number: at + 1, about: '', went: null, reached: at === now })),
  now,
  count: `Puzzle ${now + 1} of ${count}`,
});

export function tallyOf(session: Pick<PuzzleSession, 'set' | 'index' | 'progress' | 'puzzle'>): Tally {
  const { set, index, progress, puzzle } = session;
  const reached = Math.max(index, furthestIndex(set, progress));
  const rows = set.puzzles.map((one, at): TallyRow => {
    const result = progress.results[one.id];
    return {
      number: at + 1,
      about: one.rating === null ? (one.game ? 'Your game' : '') : String(one.rating),
      went: !result ? null : result.result === 'skipped' || result.result === 'good' ? result.result : result.firstTry ? 'yes' : 'no',
      reached: at <= reached,
    };
  });
  // On another computer only the server knows how a set went, and not which of its puzzles went wrong.
  if (index >= rows.length && rows.every(({ went }) => went === null)) {
    const judged = rows.length - (set.good ?? 0);
    return { rows: [], now: -1, count: judged > 0 ? `${set.solved_first_try} of ${judged} solved first time` : 'A good move in all of them' };
  }
  const first = rows.filter(({ went }) => went === 'yes').length;
  // Skipped is neither solved nor missed, and neither is one that ended with another good move.
  const done = first + rows.filter(({ went }) => went === 'no').length;
  const over = !puzzle || isFinished(puzzle);
  const which = set.endless ? `${index + 1}` : `${Math.min(index + 1, rows.length)} of ${rows.length}`;
  return { rows, now: index < rows.length ? index : -1, count: over && done > 0 ? `${first} of ${done} solved first time` : `Puzzle ${which}` };
}

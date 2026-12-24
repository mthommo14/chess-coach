// The Practice board as the device keeps it, so that the app opens where it was left. What comes back is checked first: a
// board that cannot be read counts as none, and a part that the board can do without is left out.
import { isBoardEvent, isFen } from '@/api/shapes';
import type { BoardAnswer, Color, PuzzleSet } from '@/api/types';
import { readAttempt, type PlayedMove, type PuzzleState } from '@/features/puzzle/puzzleMachine';
import type { PuzzleSession } from '@/features/puzzle/session';
import { loadProgress, mergeProgress, readProgress } from '@/features/puzzle/setProgress';
import { count, fields, list, oneOf, text } from '@/lib/check';
import { readJson } from '@/lib/storage';

import type { Activity, FindTry, PracticeState } from './practiceModel';

export const STORAGE_KEY = 'chess-coach.practice.v1';

const COLORS: readonly Color[] = ['white', 'black'];

const isMove = (value: unknown) => text(fields(value).uci) !== null && text(fields(value).san) !== null;
const isMoveWithFen = (value: unknown) => isMove(value) && isFen(fields(value).fen);
const isListOf = (value: unknown, is: (one: unknown) => boolean) => Array.isArray(value) && value.every(is);

function isPuzzle(value: unknown): boolean {
  const { id, kind, fen, solution, acceptable, refutation } = fields(value);
  return text(id) !== null && text(kind) !== null && isFen(fen) && [solution, acceptable, refutation].every((moves) => isListOf(moves, isMove));
}

function isPuzzleState(value: unknown): boolean {
  const { puzzle, phase, startFen, fen, played, wrongMoves, queue } = fields(value);
  return isPuzzle(puzzle) && text(phase) !== null && isFen(startFen) && isFen(fen) && isListOf(played, isMoveWithFen) && isListOf(wrongMoves, isMoveWithFen) && isListOf(queue, isMove);
}

function readSession(value: unknown): PuzzleSession | null {
  const { set, index, puzzle, progress, pendingAttempt } = fields(value);
  const { id, title, puzzles } = fields(set);
  const whole = text(id) !== null && text(title) !== null && isListOf(puzzles, isPuzzle) && (puzzle === null || isPuzzleState(puzzle));
  if (!whole || typeof index !== 'number') return null;
  return { set: set as PuzzleSet, index, puzzle: puzzle as PuzzleState | null, progress: readProgress(progress), replay: null, pendingAttempt: readAttempt(pendingAttempt) };
}

function readActivity(value: unknown): Activity | null {
  const stored = fields(value);
  const { kind } = stored;
  const id = text(stored.id);
  if (id === null) return null;
  if (kind === 'free') return { kind, id };
  if (kind === 'puzzle') {
    const session = readSession(stored.session);
    return session && { kind, id, session };
  }
  const { event } = stored;
  if (!isBoardEvent(event)) return null;
  if (kind === 'find_move') return { kind, id, event, tries: list(stored.tries).filter(isMove) as FindTry[] };
  return kind === 'position' || kind === 'line' ? { kind, id, event } : null;
}

function readPractice(value: unknown): PracticeState | null {
  const stored = fields(value);
  const activity = readActivity(stored.activity);
  if (stored.version !== 1 || !activity || !isFen(stored.start) || !isListOf(stored.moves, isMoveWithFen)) return null;
  const moves = stored.moves as readonly PlayedMove[];
  const seen = fields(stored.seen);
  return {
    version: 1,
    activity,
    orientation: oneOf(stored.orientation, COLORS, 'white'),
    start: stored.start,
    moves,
    cursor: Math.max(0, Math.min(moves.length, count(stored.cursor))),
    // Nothing plays by itself when the app opens.
    autoplay: false,
    seen: text(seen.activityId) !== null && Array.isArray(seen.ucis) ? (stored.seen as PracticeState['seen']) : null,
    pendingAnswer: text(fields(stored.pendingAnswer).event_id) !== null && isMove(stored.pendingAnswer) ? (stored.pendingAnswer as BoardAnswer) : null,
    suspended: readSession(stored.suspended),
  };
}

/** The board from the last run. Its puzzle set may have got further in another tab since. */
export async function readBoard(): Promise<PracticeState | null> {
  const stored = readPractice(await readJson<unknown>(STORAGE_KEY));
  if (!stored) return null;
  const { activity, suspended } = stored;
  const session = activity.kind === 'puzzle' ? activity.session : suspended;
  if (!session) return stored;
  const current = { ...session, progress: mergeProgress(await loadProgress(session.set.id), session.progress) };
  return activity.kind === 'puzzle' ? { ...stored, activity: { ...activity, session: current } } : { ...stored, suspended: current };
}

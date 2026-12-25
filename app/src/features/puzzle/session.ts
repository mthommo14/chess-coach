// A puzzle set being played: which puzzle is on the board, what already counts, and what is still to be saved.
// Pure, and shared by the phone's board and the web workspace.
import type { AttemptRequest, PuzzleSet } from '@/api/types';

import {
  attemptPayload,
  carryOn,
  createPuzzleState,
  isFinished,
  ownOf,
  playUci,
  puzzleReducer,
  restoreFinished,
  type PlayedMove,
  type PuzzleAction,
  type PuzzleState,
} from './puzzleMachine';
import type { SetProgress } from './setProgress';

export interface PuzzleSession {
  readonly set: PuzzleSet;
  /** The puzzle on the board; `set.puzzles.length` once the set is finished and its summary shows. */
  readonly index: number;
  readonly progress: SetProgress;
  /** Null on the summary. */
  readonly puzzle: PuzzleState | null;
  /** How many moves of "Play out" (his game's move and the punishing line) are on the board, or null. */
  readonly replay: number | null;
  /** The finished attempt still to be saved and posted. */
  readonly pendingAttempt: AttemptRequest | null;
}

/** Piece placement and side to move: what makes two positions the same one. */
export const samePlace = (a: string, b: string) => a.split(' ', 2).join(' ') === b.split(' ', 2).join(' ');

/** Notes on the device what already counts in the puzzle on the board, so leaving it does not wipe it. */
function noteStarted(progress: SetProgress, puzzle: PuzzleState): SetProgress {
  if (isFinished(puzzle)) return progress.started ? { ...progress, started: null } : progress;
  const { mistakes, hints, revealed, good, wrongMoves } = puzzle;
  if (mistakes === 0 && hints === 0 && !revealed && !good) return progress;
  return { ...progress, started: { id: puzzle.puzzle.id, mistakes, hints, revealed, good, wrongMoves } };
}

function withResult(progress: SetProgress, puzzle: PuzzleState, { puzzle_id: id, result, first_try: firstTry, mistakes, hints }: AttemptRequest): SetProgress {
  const own = ownOf(puzzle);
  return { ...progress, results: { ...progress.results, [id]: { result, firstTry, mistakes, hints, revealed: puzzle.revealed, at: puzzle.finishedAt!, ...(own ? { own } : {}) } } };
}

/** The same with how a puzzle stands that was played on another device, where its results are noted. */
export function noteElsewhere(progress: SetProgress, puzzle: PuzzleState, set: string): SetProgress {
  if (progress.results[puzzle.puzzle.id]) return progress;
  const attempt = isFinished(puzzle) ? attemptPayload(puzzle, set) : null;
  return noteStarted(attempt ? withResult(progress, puzzle, attempt) : progress, puzzle);
}

/** The session at puzzle `index`: a fresh attempt, or the finished one he left. */
export function sessionAt(
  base: Pick<PuzzleSession, 'set' | 'progress'> & { readonly pendingAttempt?: AttemptRequest | null },
  index: number,
  now: number,
): PuzzleSession {
  const puzzle = base.set.puzzles[index];
  const known = puzzle ? base.progress.results[puzzle.id] : undefined;
  const left = puzzle && base.progress.started?.id === puzzle.id ? base.progress.started : null;
  const fresh = puzzle && !known ? createPuzzleState(puzzle, now) : null;
  return {
    set: base.set,
    index,
    progress: base.progress,
    puzzle: puzzle && known ? restoreFinished(puzzle, known, now) : fresh && left ? carryOn(fresh, left) : fresh,
    replay: null,
    pendingAttempt: base.pendingAttempt ?? null,
  };
}

/** Runs a puzzle action, and notes the attempt when it finishes the puzzle. */
export function actOnSession(session: PuzzleSession, action: PuzzleAction): PuzzleSession {
  if (!session.puzzle) return session;
  const before = session.puzzle;
  const puzzle = puzzleReducer(before, action);
  if (puzzle === before) return session;
  let { progress, pendingAttempt } = session;
  // Playing one again that has a result is for practice only.
  if (progress.results[puzzle.puzzle.id]) return { ...session, puzzle };
  if (!isFinished(before) && isFinished(puzzle)) {
    const attempt = attemptPayload(puzzle, session.set.id);
    if (attempt) {
      pendingAttempt = attempt;
      progress = withResult(progress, puzzle, attempt);
    }
  }
  return { ...session, puzzle, progress: noteStarted(progress, puzzle), pendingAttempt };
}

/** Whether a line plays a move the player still has to find, from the position it is to be found in. */
function givesAway({ puzzle, ply }: PuzzleState, start: string, line: readonly Pick<PlayedMove, 'uci' | 'fen'>[]): boolean {
  const toFind = puzzle.kind === 'tactic' ? [] : puzzle.acceptable.map((move) => ({ fen: puzzle.fen, uci: move.uci }));
  let fen = puzzle.fen;
  for (const [index, move] of (puzzle.kind === 'tactic' ? puzzle.solution : []).entries()) {
    if (index % 2 === 0 && index >= ply) toFind.push({ fen, uci: move.uci });
    fen = playUci(fen, move.uci)?.fen ?? fen;
  }
  return line.some((move, index) => {
    const before = index === 0 ? start : line[index - 1]!.fen;
    return toFind.some((one) => one.uci === move.uci && samePlace(one.fen, before));
  });
}

/**
 * The unfinished puzzle behind what is shown on the board. Asking about it is free, and so is seeing why a
 * try fails; only a line that plays the answer counts, as the solution being shown.
 */
export function overlook(session: PuzzleSession, start: string, line: readonly Pick<PlayedMove, 'uci' | 'fen'>[]): PuzzleSession {
  const { puzzle } = session;
  if (!puzzle || puzzle.revealed || isFinished(puzzle) || !givesAway(puzzle, start, line)) return session;
  const shown = { ...puzzle, revealed: true };
  return { ...session, puzzle: shown, progress: noteStarted(session.progress, shown) };
}

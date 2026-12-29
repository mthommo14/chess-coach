// The rules of solving one puzzle, separate from the UI. Pure: every action returns a new
// state, and chess.js decides legality, checkmate and the resulting position.
//
// - tactic: the solver must play solution[0]; the app then plays solution[1] for the
//   opponent, and so on. A different solver move that gives checkmate also solves it.
// - safe_move: one move, correct if its uci is in `acceptable`.
// A wrong move counts as a mistake and the solver tries again. Show solution plays the
// rest out and the puzzle counts as failed.
//
// Where somebody can say what a move does to the solver's chances (`weigh`), one that is not
// the answer stands on the board until they have. A right one solves the puzzle, a good one
// leaves the solver the choice to play on or to look for the better one, and a bad one is wrong.
import { Chess } from 'chess.js';

import type { AttemptRequest, AttemptResult, LastMoveBefore, Move, MoveBy, Puzzle, WrongMove } from '@/api/types';
import { fields, text } from '@/lib/check';

import { goodName, worthOf, type Chances } from './worth';

type PuzzlePhase =
  | 'intro' // showing fen_before_lead_in, about to play the lead-in
  | 'solving' // the solver to move
  | 'replying' // a correct move was played; the opponent's reply is pending
  | 'revealing' // Show solution is playing the moves out
  | 'weighing' // another move than the answer is on the board, and is looked at
  | 'choosing' // it is a good one: play on from here, or look for the better one
  | 'refuted' // it is a bad one, and stands for a moment longer before it goes back
  | 'solved'
  | 'good' // over with a good move that was not the answer
  | 'failed'
  | 'skipped';

export interface LastMove {
  readonly from: string;
  readonly to: string;
}

/** A move on the board, with who played it and the position after it. */
export interface PlayedMove extends Move {
  readonly by: MoveBy;
  readonly fen: string;
  readonly note: string | null;
}

/** A move that was not the answer, with the position it was tried in and what it did, where that is known. */
export interface Tried extends WrongMove {
  readonly chances?: Chances;
  /** The best answer to it. */
  readonly reply?: string;
}

export interface PuzzleState {
  readonly puzzle: Puzzle;
  readonly phase: PuzzlePhase;
  /** The position the board starts from: before the lead-in when there is one. */
  readonly startFen: string;
  /** Every move on the board since `startFen`: the lead-in, his moves, the replies, a shown solution. */
  readonly played: readonly PlayedMove[];
  /** The moves he tried that were not the answer, with the position he tried each in. */
  readonly wrongMoves: readonly Tried[];
  /** The move that is on the board in place of the answer, and after that the last one that was good or as right as the answer. */
  readonly other: Tried | null;
  /** The solver has found a good move, so whatever comes after it, this puzzle did not fail. */
  readonly good: boolean;
  readonly fen: string;
  readonly lastMove: LastMove | null;
  /** How many solution moves have been played. The solver is to move when it is even. */
  readonly ply: number;
  readonly mistakes: number;
  readonly hints: number;
  /** The coach has said in words what to look for. */
  readonly clued: boolean;
  readonly hintSquare: string | null;
  readonly revealed: boolean;
  /** Moves still to play automatically: the opponent's reply, or the rest of a reveal. */
  readonly queue: readonly Move[];
  /** Bumps on every wrong move, so the board can shake. */
  readonly wrongCount: number;
  readonly openedAt: number;
  readonly startedAt: number | null;
  readonly finishedAt: number | null;
}

export type PuzzleAction =
  | { readonly type: 'lead_in_played'; readonly now: number }
  /** With `weigh` a move that is not the answer waits for `weighed`. */
  | { readonly type: 'move'; readonly uci: string; readonly now: number; readonly weigh?: boolean }
  /** What the move on the board does. Null when nobody could find out, and then only the answer counts. */
  | { readonly type: 'weighed'; readonly chances: Chances | null; readonly reply?: string | null; readonly now: number }
  /** The numbers of the full look for a good move that a short one has settled. What it is worth and called stays. */
  | { readonly type: 'numbered'; readonly chances: Chances }
  | { readonly type: 'keep'; readonly now: number }
  | { readonly type: 'better' }
  | { readonly type: 'taken_back' }
  | { readonly type: 'auto_move_played'; readonly now: number }
  | { readonly type: 'clue' }
  | { readonly type: 'hint' }
  | { readonly type: 'told' }
  | { readonly type: 'reveal'; readonly now: number }
  | { readonly type: 'skip'; readonly now: number };

export function moveFromUci(uci: string): LastMove {
  return { from: uci.slice(0, 2), to: uci.slice(2, 4) };
}

/** Plays a UCI move on a FEN; returns null if it is illegal. */
export function playUci(fen: string, uci: string): { fen: string; san: string; checkmate: boolean } | null {
  const chess = new Chess(fen);
  let san: string;
  try {
    san = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), ...(uci.length > 4 ? { promotion: uci[4] } : {}) }).san;
  } catch {
    return null;
  }
  return { fen: chess.fen(), san, checkmate: chess.isCheckmate() };
}

function played(uci: string, by: MoveBy, after: { fen: string; san: string }): PlayedMove {
  return { uci, san: after.san, by, fen: after.fen, note: null };
}

export function createPuzzleState(puzzle: Puzzle, now: number): PuzzleState {
  const hasLeadIn = puzzle.lead_in !== null && puzzle.fen_before_lead_in !== null;
  const startFen = hasLeadIn ? puzzle.fen_before_lead_in! : puzzle.fen;
  return {
    puzzle,
    phase: hasLeadIn ? 'intro' : 'solving',
    startFen,
    played: [],
    wrongMoves: [],
    other: null,
    good: false,
    fen: startFen,
    lastMove: null,
    ply: 0,
    mistakes: 0,
    hints: 0,
    clued: false,
    hintSquare: null,
    revealed: false,
    queue: [],
    wrongCount: 0,
    openedAt: now,
    startedAt: hasLeadIn ? null : now,
    finishedAt: null,
  };
}

/** What counts in a puzzle whichever way it goes on. */
export type Counted = Pick<PuzzleState, 'mistakes' | 'hints' | 'revealed' | 'good' | 'wrongMoves'>;

/** A puzzle opened again keeps what already counted in it; the position starts afresh. */
export const carryOn = (state: PuzzleState, { mistakes, hints, revealed, good, wrongMoves }: Counted): PuzzleState => ({ ...state, mistakes, hints, revealed, good, wrongMoves });

/** How a position of the puzzle came about. Null for one that it begins with. */
export function ledTo({ startFen, played }: Pick<PuzzleState, 'startFen' | 'played'>, fen: string): LastMoveBefore | null {
  const at = played.findIndex((move) => move.fen === fen);
  return at < 0 ? null : { lead_in: played[at]!.uci, fen_before_lead_in: played[at - 1]?.fen ?? startFen };
}

/** The move the solver is expected to play next, for hints and reveals. */
export function expectedMove(state: PuzzleState): Move | null {
  if (state.puzzle.kind === 'tactic') return state.puzzle.solution[state.ply] ?? null;
  return state.puzzle.acceptable[0] ?? null;
}

export function isFinished(state: Pick<PuzzleState, 'phase'>): boolean {
  return state.phase === 'solved' || state.phase === 'good' || state.phase === 'failed' || state.phase === 'skipped';
}

/** A move that is not the answer stands on the board, and it is not settled what comes of it. */
export const isOnTrial = ({ phase }: Pick<PuzzleState, 'phase'>): boolean => phase === 'weighing' || phase === 'choosing' || phase === 'refuted';

/** Back to the position the move was tried in. */
function takenBack(state: PuzzleState): PuzzleState {
  if (!isOnTrial(state)) return state;
  const kept = state.played.slice(0, -1);
  const last = kept.at(-1);
  return { ...state, phase: 'solving', played: kept, fen: state.other!.fen, lastMove: last ? moveFromUci(last.uci) : null };
}

export function puzzleReducer(state: PuzzleState, action: PuzzleAction): PuzzleState {
  switch (action.type) {
    case 'lead_in_played': {
      if (state.phase !== 'intro' || !state.puzzle.lead_in) return state;
      const lead = state.puzzle.lead_in;
      return {
        ...state,
        phase: 'solving',
        played: [{ uci: lead.uci, san: lead.san, by: 'puzzle', fen: state.puzzle.fen, note: null }],
        fen: state.puzzle.fen,
        lastMove: moveFromUci(state.puzzle.lead_in.uci),
        startedAt: action.now,
      };
    }

    case 'move':
      return state.phase === 'solving' ? applySolverMove(state, action.uci, action.now, action.weigh ?? false) : state;

    case 'weighed': {
      if (state.phase !== 'weighing') return state;
      const { chances, reply, now } = action;
      const worth = chances ? worthOf(chances, state.puzzle) : 'bad';
      const other: Tried = { ...state.other!, ...(chances ? { chances } : {}), ...(reply ? { reply } : {}) };
      if (worth === 'bad') return wrong({ ...state, phase: 'refuted', other }, other);
      const found = { ...state, other, clued: false, hintSquare: null };
      return worth === 'right' ? { ...found, phase: 'solved', finishedAt: now } : { ...found, phase: 'choosing', good: true };
    }

    case 'numbered': {
      const { phase, other } = state;
      if (phase !== 'choosing' || !other?.chances?.rough) return state;
      return { ...state, other: { ...other, chances: { ...action.chances, called: goodName(other.chances) } } };
    }

    case 'keep':
      return state.phase === 'choosing' ? { ...state, phase: 'good', finishedAt: action.now } : state;

    // The move is no mistake, and is remembered until there is another.
    case 'better':
      return state.phase === 'choosing' ? takenBack(state) : state;

    case 'taken_back':
      return state.phase === 'refuted' ? { ...takenBack(state), other: null } : state;

    case 'auto_move_played': {
      const [next, ...rest] = state.queue;
      if (!next || (state.phase !== 'replying' && state.phase !== 'revealing')) return state;
      const after = playUci(state.fen, next.uci);
      if (!after) return state;
      const moved: PuzzleState = {
        ...state,
        played: [...state.played, played(next.uci, 'puzzle', after)],
        fen: after.fen,
        lastMove: moveFromUci(next.uci),
        ply: state.ply + 1,
        queue: rest,
      };
      if (state.phase === 'replying') return { ...moved, phase: 'solving' };
      return rest.length === 0 ? { ...moved, phase: 'failed', finishedAt: action.now } : moved;
    }

    // Words of the coach for the move that is looked for now. Asked for twice they count once.
    case 'clue':
      return state.phase === 'solving' && !state.clued && state.hintSquare === null ? { ...state, hints: state.hints + 1, clued: true } : state;

    // The coach has shown the answer. The puzzle can still be played, and counts as shown.
    case 'told':
      return isFinished(state) || state.revealed ? state : { ...state, revealed: true };

    case 'hint': {
      if (state.phase !== 'solving') return state;
      const expected = expectedMove(state);
      if (!expected) return state;
      const square = expected.uci.slice(0, 2);
      // A second tap on Hint while the hint is showing does not count again.
      if (state.hintSquare === square) return state;
      return { ...state, hints: state.hints + 1, hintSquare: square };
    }

    case 'reveal': {
      const from = takenBack(state);
      if (from.phase !== 'solving' && from.phase !== 'replying') return state;
      const remaining =
        state.puzzle.kind === 'tactic'
          ? state.puzzle.solution.slice(state.ply)
          : state.puzzle.acceptable.slice(0, 1);
      return {
        ...from,
        phase: remaining.length > 0 ? 'revealing' : 'failed',
        revealed: true,
        other: null,
        hintSquare: null,
        queue: remaining,
        startedAt: state.startedAt ?? action.now,
        finishedAt: remaining.length > 0 ? null : action.now,
      };
    }

    case 'skip':
      if (isFinished(state)) return state;
      // Whoever goes on from a good move has left it at that.
      if (state.phase === 'choosing') return puzzleReducer(state, { type: 'keep', now: action.now });
      return {
        ...takenBack(state),
        phase: 'skipped',
        other: null,
        hintSquare: null,
        queue: [],
        startedAt: state.startedAt ?? action.now,
        finishedAt: action.now,
      };
  }
}

const wrong = (state: PuzzleState, tried: Tried): PuzzleState => ({
  ...state,
  mistakes: state.mistakes + 1,
  wrongCount: state.wrongCount + 1,
  wrongMoves: [...state.wrongMoves, tried],
});

function applySolverMove(state: PuzzleState, uci: string, now: number, weigh: boolean): PuzzleState {
  const after = playUci(state.fen, uci);
  if (!after) return state; // Illegal moves never reach here from the board; ignore them.
  const { puzzle } = state;
  const correct = after.checkmate || (puzzle.kind === 'tactic' ? puzzle.solution[state.ply]?.uci === uci : puzzle.acceptable.some((move) => move.uci === uci));
  const tried: Tried = { fen: state.fen, uci, san: after.san };
  if (!correct && !weigh) return wrong({ ...state, other: null }, tried);

  const onBoard = { ...state, played: [...state.played, played(uci, 'me', after)], fen: after.fen, lastMove: moveFromUci(uci) };
  if (!correct) return { ...onBoard, phase: 'weighing', other: tried };

  const moved: PuzzleState = {
    ...onBoard,
    ply: state.ply + 1,
    other: null,
    clued: false,
    hintSquare: null,
  };
  const done = puzzle.kind === 'safe_move' || after.checkmate || moved.ply >= puzzle.solution.length;
  if (done) return { ...moved, phase: 'solved', finishedAt: now };
  return { ...moved, phase: 'replying', queue: [puzzle.solution[moved.ply]!] };
}

export function attemptResult({ phase, good }: PuzzleState): AttemptResult | null {
  if (phase === 'solved' || phase === 'good') return phase;
  if (phase === 'failed' || phase === 'skipped') return good ? 'good' : phase;
  return null;
}

/** Solved with no wrong move, no hint and no look at the solution. */
export function isFirstTry(state: PuzzleState): boolean {
  return state.phase === 'solved' && state.mistakes === 0 && state.hints === 0 && !state.revealed;
}

/** The most the server takes for the time (docs/api.md). A page can stay open on a puzzle for days. */
const MOST_MS = 86_400_000;

/** The body for POST /api/attempts once the puzzle is finished. */
export function attemptPayload(state: PuzzleState, setId: string | null): AttemptRequest | null {
  const result = attemptResult(state);
  if (!result) return null;
  const started = state.startedAt ?? state.openedAt;
  return {
    // Two windows can play the end of the same try, such as the answer that is shown, and it counts once.
    id: `att_${state.puzzle.id}_${started}`,
    set_id: setId,
    puzzle_id: state.puzzle.id,
    result,
    first_try: isFirstTry(state),
    mistakes: state.mistakes,
    hints: state.hints,
    ms: Math.min(MOST_MS, Math.max(0, Math.round((state.finishedAt ?? started) - started))),
  };
}

const RESULTS: readonly unknown[] = ['solved', 'good', 'failed', 'skipped'] satisfies readonly AttemptResult[];
export const isResult = (value: unknown): value is AttemptResult => RESULTS.includes(value);

/** That body as it comes back out of storage, or null when it is none. The server checks the rest of it. */
export function readAttempt(value: unknown): AttemptRequest | null {
  const { puzzle_id: puzzle, result } = fields(value);
  return text(puzzle) !== null && isResult(result) ? (value as AttemptRequest) : null;
}

/** The solver's own move that ended a puzzle, where that was not the answer: after how many moves of it, and what it did. */
interface Own {
  readonly ply: number;
  readonly uci: string;
  readonly chances?: Chances;
}

export function ownOf({ phase, ply, other }: PuzzleState): Own | null {
  if ((phase !== 'solved' && phase !== 'good') || !other) return null;
  return { ply, uci: other.uci, ...(other.chances ? { chances: other.chances } : {}) };
}

/** What is kept of a finished puzzle. */
export interface Ended {
  readonly result: AttemptResult;
  readonly mistakes: number;
  readonly hints: number;
  /** The solution was shown, by the button or by the coach. */
  readonly revealed?: boolean;
  readonly own?: Own;
}

/**
 * A finished puzzle as it ended, rebuilt from the result kept on the device, for when the app
 * reopens on a puzzle he had already finished. His wrong tries are not kept, so none are shown.
 */
export function restoreFinished(puzzle: Puzzle, result: Ended, now: number): PuzzleState {
  let state = createPuzzleState(puzzle, now);
  if (state.phase === 'intro') state = puzzleReducer(state, { type: 'lead_in_played', now });
  const { own } = result;
  // One that was given up after a good move ends without a move of his own.
  if (result.result === 'skipped' || (result.result === 'good' && !own)) return { ...state, phase: 'skipped', good: result.result === 'good', finishedAt: now, hints: result.hints };
  const answer: readonly Move[] = puzzle.kind === 'tactic' ? puzzle.solution : puzzle.acceptable.slice(0, 1);
  const line: readonly Pick<Move, 'uci'>[] = own ? [...answer.slice(0, own.ply), own] : answer;
  const by: MoveBy = result.result === 'failed' ? 'puzzle' : 'me';
  for (let index = 0; index < line.length; index++) {
    const move = line[index]!;
    const after = playUci(state.fen, move.uci);
    if (!after) break;
    const mover: MoveBy = index % 2 === 0 ? by : 'puzzle';
    const isOwn = own !== undefined && index === own.ply;
    state = {
      ...state,
      ...(isOwn ? { other: { fen: state.fen, san: after.san, uci: own.uci, ...(own.chances ? { chances: own.chances } : {}) } } : {}),
      played: [...state.played, played(move.uci, mover, after)],
      fen: after.fen,
      lastMove: moveFromUci(move.uci),
      ply: isOwn ? state.ply : state.ply + 1,
    };
  }
  return {
    ...state,
    phase: result.result,
    good: result.result === 'good',
    mistakes: result.mistakes,
    hints: result.hints,
    revealed: result.revealed ?? result.result === 'failed',
    finishedAt: now,
  };
}

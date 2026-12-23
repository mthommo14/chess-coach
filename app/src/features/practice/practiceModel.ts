// The Practice pane's board: what it is being used for, what has been played on it, and what the
// coach has already seen. Pure, so every rule is unit tested without any UI.
//
// One history serves every use. `start` is where the current use began and `moves` are what has
// been played from there, each with who played it; `cursor` is how many of them are on screen.
// Moving from an earlier position replaces what came after it. A puzzle keeps its grading in the
// puzzle machine, and its moves are copied into the same history.
import type { AttemptRequest, BoardAnswer, BoardEvent, BoardGame, BoardState, Color, PuzzleSet } from '@/api/types';
import {
  attemptPayload,
  carryOn,
  createPuzzleState,
  isFinished,
  moveFromUci,
  playUci,
  puzzleReducer,
  restoreFinished,
  type LastMove,
  type PlayedMove,
  type PuzzleAction,
  type PuzzleState,
} from '@/features/puzzle/puzzleMachine';
import { restartedProgress, resumeIndex, type SetProgress } from '@/features/puzzle/setProgress';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export interface FindTry {
  readonly uci: string;
  readonly san: string;
  readonly correct: boolean;
}

/** A puzzle set playing on the board. */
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

export type Activity =
  /** `label` says where a position came from, such as "23.Qxd5 against Alex", and `game` which reviewed game that is. */
  | { readonly kind: 'free'; readonly id: string; readonly label?: string; readonly game?: BoardGame }
  | { readonly kind: 'position' | 'line'; readonly id: string; readonly event: BoardEvent }
  | { readonly kind: 'find_move'; readonly id: string; readonly event: BoardEvent; readonly tries: readonly FindTry[] }
  | { readonly kind: 'puzzle'; readonly id: string; readonly session: PuzzleSession };

export interface PracticeState {
  readonly version: 1;
  readonly activity: Activity;
  readonly orientation: Color;
  readonly start: string;
  readonly moves: readonly PlayedMove[];
  readonly cursor: number;
  /** A coach's line is playing itself out, one move at a time. */
  readonly autoplay: boolean;
  /** What the coach has already seen of this activity's moves. */
  readonly seen: { readonly activityId: string; readonly ucis: readonly string[] } | null;
  /** His answer to a find-the-move, still to be sent to the coach. */
  readonly pendingAnswer: BoardAnswer | null;
  /** A set the coach interrupted by putting something on the board, so he can go back to it. */
  readonly suspended: PuzzleSession | null;
}

export const INITIAL_PRACTICE: PracticeState = {
  version: 1,
  activity: { kind: 'free', id: 'free' },
  orientation: 'white',
  start: START_FEN,
  moves: [],
  cursor: 0,
  autoplay: false,
  seen: null,
  pendingAnswer: null,
  suspended: null,
};

export type PracticeAction =
  | { readonly type: 'hydrate'; readonly state: PracticeState; readonly now: number }
  | { readonly type: 'move'; readonly uci: string; readonly now: number }
  | { readonly type: 'step'; readonly delta: number }
  | { readonly type: 'go'; readonly ply: number }
  | { readonly type: 'reset' }
  | { readonly type: 'flip' }
  | { readonly type: 'autoplay_step' }
  | { readonly type: 'stop_autoplay' }
  | { readonly type: 'clear'; readonly id: string }
  /** Puts any position on the free board, for example one from a game review. */
  | { readonly type: 'free_position'; readonly fen: string; readonly orientation: Color; readonly id: string; readonly label?: string; readonly game?: BoardGame }
  | { readonly type: 'board_event'; readonly event: BoardEvent; readonly id: string }
  | {
      readonly type: 'open_set';
      readonly set: PuzzleSet;
      readonly progress: SetProgress;
      readonly restart: boolean;
      readonly id: string;
      readonly now: number;
    }
  | { readonly type: 'puzzle'; readonly action: PuzzleAction }
  | { readonly type: 'next_puzzle'; readonly id: string; readonly now: number }
  /** Back to a puzzle of the set that is already finished, or on to the one still to do. */
  | { readonly type: 'open_puzzle'; readonly index: number; readonly id: string; readonly now: number }
  | { readonly type: 'play_again'; readonly id: string; readonly now: number }
  | { readonly type: 'attempt_saved' }
  | { readonly type: 'replay'; readonly on: boolean }
  | { readonly type: 'replay_step' }
  | { readonly type: 'resume_set'; readonly id: string; readonly now: number }
  | { readonly type: 'mark_seen' }
  | { readonly type: 'answer_sent' };

// ---------- reading the state ----------

/** The position on screen. */
export function shownFen(state: PracticeState): string {
  return state.cursor === 0 ? state.start : (state.moves[state.cursor - 1]?.fen ?? state.start);
}

export function shownLastMove(state: PracticeState): LastMove | null {
  const move = state.cursor > 0 ? state.moves[state.cursor - 1] : undefined;
  return move ? moveFromUci(move.uci) : null;
}

/** The move whose note shows under a coach's line, if the move on screen has one. */
export function shownNote(state: PracticeState): string | null {
  if (state.activity.kind !== 'line' || state.cursor === 0) return null;
  return state.moves[state.cursor - 1]?.note ?? null;
}

/** The coach's arrows and highlights belong to its starting position only. */
export function showsEventMarks(state: PracticeState): boolean {
  const kind = state.activity.kind;
  return (kind === 'position' || kind === 'line' || kind === 'find_move') && state.cursor === 0;
}

function puzzleMoves(session: PuzzleSession): number {
  return session.puzzle?.played.length ?? 0;
}

/** Whether a piece can be moved on the board now. */
export function canMove(state: PracticeState): boolean {
  const { activity } = state;
  if (activity.kind !== 'puzzle') return true;
  const { session } = activity;
  if (!session.puzzle || session.replay !== null) return false;
  if (session.puzzle.phase === 'solving') return state.cursor === state.moves.length;
  // After the puzzle he may play on from where it ended, but not rewrite the puzzle itself.
  return isFinished(session.puzzle) && state.cursor >= puzzleMoves(session);
}

/** Whether Reset has anything to undo or anywhere to go. */
export function canReset(state: PracticeState): boolean {
  return state.cursor !== resetTarget(state).cursor || state.moves.length !== resetTarget(state).moves.length;
}

/** How far a coach's line plays by itself: to the move that makes its point, or to its end when it does not say. */
function playsUntil(state: PracticeState): number {
  const point = state.activity.kind === 'line' ? state.activity.event.point : null;
  return Math.min(state.moves.length, point ?? state.moves.length);
}

/** Whether the line has stopped where it makes its point, with moves still to come. */
export function atPoint(state: PracticeState): boolean {
  return state.activity.kind === 'line' && !state.autoplay && state.cursor > 0 && state.cursor === playsUntil(state) && state.cursor < state.moves.length;
}

export function findSolved(state: PracticeState): boolean {
  return state.activity.kind === 'find_move' && state.activity.tries.some((attempt) => attempt.correct);
}

// ---------- what the board is about ----------

/** Piece placement and side to move: what makes two positions the same one. */
const samePlace = (a: string, b: string) => a.split(' ', 2).join(' ') === b.split(' ', 2).join(' ');

/** "Move 14, White to play"; null for the start of a game, which is about nothing. */
export function placeName(fen: string): string | null {
  if (samePlace(fen, START_FEN)) return null;
  const [, turn, , , , number] = fen.split(' ');
  return `Move ${number ?? 1}, ${turn === 'b' ? 'Black' : 'White'} to play`;
}

/** What is on the board, in a few words, for a message that is sent with it. */
export function aboutBoard(state: PracticeState): string | null {
  const { activity } = state;
  if (activity.kind === 'puzzle') {
    const { set, index, puzzle } = activity.session;
    return puzzle ? `Puzzle ${index + 1} of ${set.puzzles.length}, ${set.title}` : set.title;
  }
  if (activity.kind !== 'free') return activity.event.caption;
  return activity.label ?? placeName(shownFen(state));
}

/** Whether a position is still one of those on the board, or its puzzle is the one there. */
export function isOnBoard(state: PracticeState, of: { readonly fen: string; readonly puzzleId: string | null }): boolean {
  const { activity } = state;
  if (of.puzzleId !== null && activity.kind === 'puzzle' && activity.session.puzzle?.puzzle.id === of.puzzleId) return true;
  return [state.start, ...state.moves.map((move) => move.fen)].some((fen) => samePlace(fen, of.fen));
}

// ---------- the board the coach is told about ----------

function puzzleStatus(puzzle: PuzzleState | null) {
  if (!puzzle) return 'summary' as const;
  if (puzzle.phase === 'solved' || puzzle.phase === 'failed' || puzzle.phase === 'skipped') return puzzle.phase;
  return puzzle.phase === 'revealing' ? ('failed' as const) : ('solving' as const);
}

/**
 * The board as the app sends it with a message (`BoardState` in docs/api.md). The moves are the
 * ones played since the coach last saw this activity: after the longest run it has already seen.
 */
export function boardForCoach(state: PracticeState, answer: BoardAnswer | null = null): BoardState {
  const { activity } = state;
  let seen = 0;
  if (state.seen && state.seen.activityId === activity.id) {
    const ucis = state.seen.ucis;
    while (seen < ucis.length && seen < state.moves.length && ucis[seen] === state.moves[seen]!.uci) seen += 1;
  }
  const start = seen === 0 ? state.start : state.moves[seen - 1]!.fen;
  const session = activity.kind === 'puzzle' ? activity.session : null;
  return {
    mode: activity.kind,
    event_id: activity.kind === 'position' || activity.kind === 'line' || activity.kind === 'find_move' ? activity.event.id : null,
    puzzle: session
      ? {
          set_id: session.set.id,
          puzzle_id: session.puzzle?.puzzle.id ?? null,
          index: session.index,
          status: puzzleStatus(session.puzzle),
          wrong_moves: session.puzzle?.wrongMoves ?? [],
          hints: session.puzzle?.hints ?? 0,
          revealed: session.puzzle?.revealed ?? false,
        }
      : null,
    game: (activity.kind === 'free' && activity.game) || null,
    orientation: state.orientation,
    start_fen: start,
    moves: state.moves.slice(seen).map(({ uci, san, by }) => ({ uci, san, by })),
    fen: shownFen(state),
    answer,
  };
}

// ---------- changing the state ----------

function freeBoard(id: string, orientation: Color, suspended: PuzzleSession | null): PracticeState {
  return { ...INITIAL_PRACTICE, activity: { kind: 'free', id }, orientation, suspended };
}

/** A coach's line as moves on the board; empty for the other kinds of event. */
function eventLine(event: BoardEvent): PlayedMove[] {
  const line: PlayedMove[] = [];
  let fen = event.fen;
  if (event.kind !== 'line') return line;
  for (const move of event.moves) {
    const after = playUci(fen, move.uci);
    if (!after) break;
    line.push({ uci: move.uci, san: move.san, by: 'coach', fen: after.fen, note: move.note });
    fen = after.fen;
  }
  return line;
}

/** Notes on the device what already counts in the puzzle on the board, so leaving it does not wipe it. */
function noteStarted(progress: SetProgress, puzzle: PuzzleState): SetProgress {
  if (isFinished(puzzle)) return progress.started ? { ...progress, started: null } : progress;
  const { mistakes, hints, revealed, wrongMoves } = puzzle;
  if (mistakes === 0 && hints === 0 && !revealed) return progress;
  return { ...progress, started: { id: puzzle.puzzle.id, mistakes, hints, revealed, wrongMoves } };
}

/** Whether a line plays a move the player still has to find, from the position it is to be found in. */
function givesAway({ puzzle, ply }: PuzzleState, start: string, line: readonly PlayedMove[]): boolean {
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
 * The unfinished puzzle behind what the coach puts on the board. Asking about it is free, and so is
 * seeing why a try fails; only a line that plays the answer counts, as the solution being shown.
 */
function overlook(session: PuzzleSession, event: BoardEvent, line: readonly PlayedMove[]): PuzzleSession {
  const { puzzle } = session;
  if (!puzzle || puzzle.revealed || isFinished(puzzle) || !givesAway(puzzle, event.fen, line)) return session;
  const shown = { ...puzzle, revealed: true };
  return { ...session, puzzle: shown, progress: noteStarted(session.progress, shown) };
}

/** The coach knows what it put on the board, so the event's own moves count as seen. */
function fromEvent(state: PracticeState, event: BoardEvent, id: string): PracticeState {
  const line = eventLine(event);
  const activity: Activity =
    event.kind === 'find_move' ? { kind: 'find_move', id, event, tries: [] } : { kind: event.kind, id, event };
  const left = state.activity.kind === 'puzzle' ? state.activity.session : state.suspended;
  const interrupted = left && overlook(left, event, line);
  return {
    ...state,
    activity,
    orientation: event.orientation,
    start: event.fen,
    moves: line,
    cursor: 0,
    autoplay: event.kind === 'line' && line.length > 0,
    seen: { activityId: id, ucis: line.map((move) => move.uci) },
    suspended: interrupted && interrupted.index < interrupted.set.puzzles.length ? interrupted : null,
  };
}

/** The board for puzzle `index` of a session: a fresh attempt, or the finished one he left. */
function puzzleBoard(
  state: PracticeState,
  base: Omit<PuzzleSession, 'puzzle' | 'replay' | 'pendingAttempt'> & { pendingAttempt?: AttemptRequest | null },
  id: string,
  now: number,
): PracticeState {
  const puzzle = base.set.puzzles[base.index];
  const known = puzzle ? base.progress.results[puzzle.id] : undefined;
  const left = puzzle && base.progress.started?.id === puzzle.id ? base.progress.started : null;
  const fresh = puzzle && !known ? createPuzzleState(puzzle, now) : null;
  const puzzleState = puzzle && known ? restoreFinished(puzzle, known, now) : fresh && left ? carryOn(fresh, left) : fresh;
  const session: PuzzleSession = { ...base, puzzle: puzzleState, replay: null, pendingAttempt: base.pendingAttempt ?? null };
  // On the summary the board keeps the position it had, or shows the set's last puzzle.
  const lastPuzzle = base.set.puzzles[base.set.puzzles.length - 1];
  const lastFen = state.activity.kind === 'puzzle' ? shownFen(state) : (lastPuzzle?.fen ?? START_FEN);
  return {
    ...state,
    activity: { kind: 'puzzle', id, session },
    orientation: puzzle?.orientation ?? (state.activity.kind === 'puzzle' ? state.orientation : (lastPuzzle?.orientation ?? state.orientation)),
    start: puzzleState?.startFen ?? lastFen,
    moves: puzzleState?.played ?? [],
    cursor: puzzleState?.played.length ?? 0,
    autoplay: false,
    suspended: null,
  };
}

function resetTarget(state: PracticeState): { cursor: number; moves: readonly PlayedMove[] } {
  const { activity } = state;
  if (activity.kind === 'line') {
    // Back to the line as the coach played it, even if he branched off it.
    const line = eventLine(activity.event);
    const same = line.length === state.moves.length && line.every((move, index) => move.uci === state.moves[index]!.uci);
    return { cursor: 0, moves: same ? state.moves : line };
  }
  if (activity.kind === 'puzzle') {
    const moves = activity.session.puzzle?.played ?? state.moves;
    return { cursor: moves.length, moves };
  }
  return { cursor: 0, moves: [] };
}

/** Plays his move from the position on screen, replacing whatever came after it. */
function playOn(state: PracticeState, uci: string): PracticeState | null {
  const fen = shownFen(state);
  const next = state.moves[state.cursor];
  if (next && next.uci === uci) return { ...state, cursor: state.cursor + 1, autoplay: false };
  const after = playUci(fen, uci);
  if (!after) return null;
  const moves = [...state.moves.slice(0, state.cursor), { uci, san: after.san, by: 'me' as const, fen: after.fen, note: null }];
  return { ...state, moves, cursor: moves.length, autoplay: false };
}

function withSession(state: PracticeState, session: PuzzleSession): PracticeState {
  if (state.activity.kind !== 'puzzle') return state;
  return { ...state, activity: { ...state.activity, session } };
}

/** Runs a puzzle action and copies the puzzle's moves into the board's history. */
function applyPuzzle(state: PracticeState, action: PuzzleAction): PracticeState {
  if (state.activity.kind !== 'puzzle') return state;
  const { session } = state.activity;
  if (!session.puzzle) return state;
  const before = session.puzzle;
  const puzzle = puzzleReducer(before, action);
  if (puzzle === before) return state;
  let progress = session.progress;
  let pendingAttempt = session.pendingAttempt;
  if (!isFinished(before) && isFinished(puzzle)) {
    const attempt = attemptPayload(puzzle, session.set.id);
    if (attempt) {
      pendingAttempt = attempt;
      progress = {
        ...progress,
        results: {
          ...progress.results,
          [attempt.puzzle_id]: {
            result: attempt.result,
            firstTry: attempt.first_try,
            mistakes: attempt.mistakes,
            hints: attempt.hints,
            revealed: puzzle.revealed,
          },
        },
      };
    }
  }
  progress = noteStarted(progress, puzzle);
  const atEnd = state.cursor >= state.moves.length;
  const moves = puzzle.played;
  return {
    ...withSession(state, { ...session, puzzle, progress, pendingAttempt }),
    moves,
    // A move arriving while he looks back at an earlier one leaves him where he is.
    cursor: atEnd ? moves.length : Math.min(state.cursor, moves.length),
  };
}

function normaliseHydrated(stored: PracticeState, now: number): PracticeState {
  const state: PracticeState = { ...INITIAL_PRACTICE, ...stored, autoplay: false };
  if (state.activity.kind !== 'puzzle') return { ...state, cursor: Math.min(state.cursor, state.moves.length) };
  const { session } = state.activity;
  // A puzzle that was half played when the app closed starts again; a finished one stays finished.
  if (session.puzzle && !isFinished(session.puzzle)) {
    return puzzleBoard(state, session, state.activity.id, now);
  }
  return { ...state, activity: { ...state.activity, session: { ...session, replay: null } } };
}

export function practiceReducer(state: PracticeState, action: PracticeAction): PracticeState {
  switch (action.type) {
    case 'hydrate':
      return action.state.version === 1 ? normaliseHydrated(action.state, action.now) : state;

    case 'move': {
      if (!canMove(state)) return state;
      const { activity } = state;
      if (activity.kind === 'puzzle' && activity.session.puzzle?.phase === 'solving') {
        return applyPuzzle(state, { type: 'move', uci: action.uci, now: action.now });
      }
      if (activity.kind === 'find_move' && state.cursor === 0 && !findSolved(state)) {
        const played = playOn({ ...state, moves: [] }, action.uci);
        if (!played) return state;
        const move = played.moves[0]!;
        const correct = activity.event.answers.some((answer) => answer.uci === action.uci);
        return {
          ...played,
          activity: { ...activity, tries: [...activity.tries, { uci: move.uci, san: move.san, correct }] },
          pendingAnswer: { event_id: activity.event.id, uci: move.uci, san: move.san },
        };
      }
      return playOn(state, action.uci) ?? state;
    }

    case 'step': {
      const cursor = Math.max(0, Math.min(state.moves.length, state.cursor + action.delta));
      return cursor === state.cursor ? state : { ...state, cursor, autoplay: false };
    }

    case 'go': {
      const cursor = Math.max(0, Math.min(state.moves.length, action.ply));
      return { ...state, cursor, autoplay: false };
    }

    case 'reset': {
      const target = resetTarget(state);
      const session = state.activity.kind === 'puzzle' ? state.activity.session : null;
      const reset = { ...state, ...target, autoplay: false };
      return session ? withSession(reset, { ...session, replay: null }) : reset;
    }

    case 'flip':
      return { ...state, orientation: state.orientation === 'white' ? 'black' : 'white' };

    case 'autoplay_step':
      if (!state.autoplay) return state;
      return { ...state, cursor: Math.min(state.moves.length, state.cursor + 1), autoplay: state.cursor + 1 < playsUntil(state) };

    case 'stop_autoplay':
      return state.autoplay ? { ...state, autoplay: false } : state;

    case 'clear':
      return freeBoard(action.id, state.orientation, state.activity.kind === 'puzzle' ? state.activity.session : state.suspended);

    case 'free_position': {
      const cleared = freeBoard(action.id, action.orientation, state.activity.kind === 'puzzle' ? state.activity.session : state.suspended);
      return { ...cleared, activity: { kind: 'free', id: action.id, ...(action.label ? { label: action.label } : {}), ...(action.game ? { game: action.game } : {}) }, start: action.fen };
    }

    case 'board_event':
      return fromEvent(state, action.event, action.id);

    case 'open_set': {
      const progress = action.restart ? restartedProgress(action.now) : action.progress;
      const index = resumeIndex(action.set, progress);
      return puzzleBoard(state, { set: action.set, index, progress }, action.id, action.now);
    }

    case 'puzzle':
      return applyPuzzle(state, action.action);

    case 'next_puzzle': {
      if (state.activity.kind !== 'puzzle') return state;
      const { session } = state.activity;
      const index = Math.min(session.index + 1, session.set.puzzles.length);
      return puzzleBoard(state, { ...session, index }, action.id, action.now);
    }

    case 'open_puzzle': {
      if (state.activity.kind !== 'puzzle') return state;
      const { session } = state.activity;
      const wanted = session.set.puzzles[action.index];
      const open = wanted && (session.progress.results[wanted.id] || action.index === resumeIndex(session.set, session.progress));
      return open ? puzzleBoard(state, { ...session, index: action.index }, action.id, action.now) : state;
    }

    case 'play_again': {
      if (state.activity.kind !== 'puzzle') return state;
      const { session } = state.activity;
      return puzzleBoard(state, { ...session, index: 0, progress: restartedProgress(action.now) }, action.id, action.now);
    }

    case 'attempt_saved': {
      if (state.activity.kind === 'puzzle' && state.activity.session.pendingAttempt) {
        return withSession(state, { ...state.activity.session, pendingAttempt: null });
      }
      return state;
    }

    case 'replay': {
      if (state.activity.kind !== 'puzzle') return state;
      return withSession(state, { ...state.activity.session, replay: action.on ? 0 : null });
    }

    case 'replay_step': {
      if (state.activity.kind !== 'puzzle' || state.activity.session.replay === null) return state;
      const total = replayLine(state.activity.session).length;
      const replay = Math.min(total, state.activity.session.replay + 1);
      return withSession(state, { ...state.activity.session, replay });
    }

    case 'resume_set': {
      if (!state.suspended) return state;
      const left = state.suspended;
      const board = puzzleBoard(state, left, action.id, action.now);
      // Back to the puzzle as he left it, with his tries, unless it was already over.
      if (!left.puzzle || isFinished(left.puzzle)) return board;
      return {
        ...withSession(board, { ...left, replay: null }),
        orientation: left.puzzle.puzzle.orientation,
        start: left.puzzle.startFen,
        moves: left.puzzle.played,
        cursor: left.puzzle.played.length,
      };
    }

    case 'mark_seen':
      return { ...state, seen: { activityId: state.activity.id, ucis: state.moves.map((move) => move.uci) } };

    case 'answer_sent':
      return {
        ...state,
        pendingAnswer: null,
        seen: { activityId: state.activity.id, ucis: state.moves.map((move) => move.uci) },
      };
  }
}

// ---------- "Play out": his game's move and the punishing line ----------

/** The moves "Play out" shows for a safe-move puzzle: what he played, then the engine's punishment. */
export function replayLine(session: PuzzleSession) {
  const puzzle = session.puzzle?.puzzle;
  if (!puzzle || !puzzle.played) return [];
  return [puzzle.played, ...puzzle.refutation];
}

/** The position and last move "Play out" shows, or null when it is not showing. */
export function replayBoard(session: PuzzleSession): { fen: string; lastMove: LastMove | null } | null {
  if (session.replay === null || !session.puzzle) return null;
  let fen = session.puzzle.puzzle.fen;
  let lastMove: LastMove | null = null;
  for (const move of replayLine(session).slice(0, session.replay)) {
    const after = playUci(fen, move.uci);
    if (!after) break;
    fen = after.fen;
    lastMove = moveFromUci(move.uci);
  }
  return { fen, lastMove };
}

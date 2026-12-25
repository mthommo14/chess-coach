// The two layers a board can have over its line: moves tried out, and a line played by the coach. Pure.
// Nothing under a layer is touched, so going back is dropping it.
import type { BoardEvent, MoveBy, TriedMove } from '@/api/types';
import { overlook } from '@/features/puzzle/session';

import { gradeOf, isBest } from '../reviewModel';
import { extend, hold, lineFrom, placeIn, shownFen } from './line';
import type { Board, Show, ShowStep, Trial } from './model';

// ---------- trying a move ----------

/** Starts trying moves from the position on the board. */
export function startTrial(board: Board, set: Partial<Trial> = {}): Board {
  if (board.trial && !board.show) return board;
  const from = board.show ? null : (board.line.moves[board.line.cursor - 1] ?? null);
  const trial: Trial = {
    line: { start: shownFen(board), moves: [], cursor: 0 },
    before: from,
    retryOf: board.show ? null : board.retry,
    judged: null,
    find: null,
    lead: 0,
    ...set,
  };
  return { ...hold(board), trial, show: null, revealed: false };
}

/** Plays a move in the trial, starting one when there is none. */
export function tryMove(board: Board, uci: string, by: MoveBy = 'me'): Board {
  // Who moves while the coach still plays up to a question has not heard it, so the move answers nothing.
  const trying = !board.show && board.trial && isLeading(board.trial) ? { ...board, trial: { ...board.trial, find: null, lead: 0 } } : startTrial(board);
  const trial = trying.trial!;
  const line = extend(trial.line, uci, by);
  if (!line) return board;
  const first = trial.line.cursor === trial.lead;
  return { ...trying, trial: { ...trial, line, judged: first ? null : trial.judged } };
}

/** The first move the player tried, after what led up to it. */
export const triedFirst = (trial: Trial) => trial.line.moves[trial.lead] ?? null;

/** Whether the coach's question is on the board and nothing has been tried yet. */
export const isAsked = (trial: Trial): boolean => trial.find !== null && trial.line.moves.length === trial.lead && trial.line.cursor === trial.lead;

/** Whether the moves that lead up to the coach's question are still being played. */
export const isLeading = (trial: Trial): boolean => trial.line.moves.length === trial.lead && trial.line.cursor < trial.lead;

/** The next of those moves, played by itself. */
export const playLead = (board: Board): Board =>
  board.trial && isLeading(board.trial) ? { ...board, trial: { ...board.trial, line: { ...board.trial.line, cursor: board.trial.line.cursor + 1 } } } : board;

/** From now on the better move of this moment is no secret. */
export function tellBetter(board: Board, ply: number): Board {
  const { subject } = board;
  return subject.kind !== 'game' || subject.told?.includes(ply) ? board : { ...board, subject: { ...subject, told: [...(subject.told ?? []), ply] } };
}

/** What the review says of the first move tried. A move tried since makes it nobody's answer. */
export function judge(board: Board, judged: TriedMove): Board {
  const { trial } = board;
  if (!trial || triedFirst(trial)?.uci !== judged.uci) return board;
  const known = trial.retryOf !== null && isBest(gradeOf(judged)) ? tellBetter(board, trial.retryOf) : board;
  return { ...known, trial: { ...trial, judged } };
}

/** One press takes back every move tried. */
export const endTrial = (board: Board): Board => (board.trial ? { ...board, trial: null } : board);

// ---------- a line played by the coach ----------

/** A demonstration ends by itself after this many moves; the rest is there to step through. */
const MOST_STEPS = 6;
const FIRST_MS = 700;
const HOLD_MS = 2000;
/** A move that attacks two things at once is what the player is meant to see. */
const LONG_HOLD_MS = 3000;

export type ShowPlan = Pick<Show, 'kind' | 'title' | 'start'> &
  Partial<Pick<Show, 'ask' | 'startCp' | 'opening' | 'arrows' | 'highlights' | 'event' | 'until'>> & {
    readonly steps: readonly Omit<ShowStep, 'fen'>[];
  };

/** A line ready to be shown: the moves as far as they are legal, each with the position after it. */
export function makeShow(plan: ShowPlan, playing: boolean): Show {
  const line = lineFrom(plan.start, plan.steps, 'coach');
  const steps = line.moves.map((move, index) => ({ ...plan.steps[index]!, fen: move.fen }));
  return {
    kind: plan.kind,
    title: plan.title,
    ask: plan.ask ?? null,
    start: plan.start,
    startCp: plan.startCp ?? null,
    opening: plan.opening ?? null,
    arrows: plan.arrows ?? [],
    highlights: plan.highlights ?? [],
    steps,
    at: 0,
    playing: playing && steps.length > 0,
    until: Math.min(steps.length, plan.until ?? MOST_STEPS),
    event: plan.event ?? null,
  };
}

/** Hands the board to the coach for one demonstration. A line that plays a puzzle's answer counts as having seen it. */
export function startShow(board: Board, show: Show): Board {
  const { subject } = board;
  const session = subject.kind === 'puzzles' && subject.session ? overlook(subject.session, show.start, show.steps) : null;
  return {
    ...hold(board),
    ...(session ? { subject: { ...(subject as Extract<typeof subject, { kind: 'puzzles' }>), session } } : {}),
    show,
  };
}

/** How long the step on the board stays before the next, or before the board is handed back. */
export function holdFor(show: Show): number {
  // The arrows of a plan are there to be read before its first move is played.
  if (show.at === 0) return show.arrows.length > 1 ? HOLD_MS : FIRST_MS;
  return (showStepAt(show)?.attacks.length ?? 0) > 1 ? LONG_HOLD_MS : HOLD_MS;
}

const showStepAt = (show: Show) => show.steps[show.at - 1];

/** The next step of a demonstration that is playing, or the hand-back after its last. */
export function playNext(board: Board): Board {
  const { show } = board;
  if (!show?.playing) return board;
  if (show.at < show.until) return { ...board, show: { ...show, at: show.at + 1 } };
  // It stops at its point, for the player to play on or to step.
  return pointOf(show) !== null ? { ...board, show: { ...show, playing: false } } : endShow(board);
}

/** How far into a line its point is, where it stops by itself with more to come. Null for one that is played whole. */
export const pointOf = ({ kind, until, steps }: Show): number | null => (kind === 'line' && until < steps.length ? until : null);

/** Plays on from here, from the start again when it has reached the end. */
export function playShow(board: Board): Board {
  const { show } = board;
  if (!show || show.steps.length === 0) return board;
  const at = show.at >= show.until ? (show.at < show.steps.length && show.at > 0 ? show.at : 0) : show.at;
  return { ...board, show: { ...show, at, playing: true, until: at >= show.until ? show.steps.length : show.until } };
}

export const pauseShow = (board: Board): Board => (board.show?.playing ? { ...board, show: { ...board.show, playing: false } } : board);

/** Gives the board back as it was. After a mistake that is the position before it, for another go. */
export function endShow(board: Board): Board {
  const { show, subject } = board;
  if (!show) return board;
  const back = { ...board, show: null };
  if (show.kind === 'line' && show.steps.length === 0) return back;
  if (subject.kind !== 'game' || board.trial) return back;
  const ply = plyOf(board, show);
  return ply === null ? back : retryMove(back, ply);
}

/** The move of the game a demonstration is about. */
function plyOf(board: Board, show: Show): number | null {
  if (show.kind === 'line') return null;
  const at = placeIn(board.line, show.start);
  return at === -1 ? null : at + 1;
}

/** Another go at a move of the game, from the position before it. */
export function retryMove(board: Board, ply: number): Board {
  return { ...board, show: null, trial: null, retry: ply, revealed: false, line: { ...board.line, cursor: ply - 1 } };
}

/** Leaves the demonstration for what it was about, with nothing to have another go at. */
export function leaveShow(board: Board): Board {
  const ply = board.show ? plyOf(board, board.show) : board.retry;
  const back = { ...board, show: null, retry: null };
  return board.subject.kind === 'game' && ply !== null ? { ...back, line: { ...board.line, cursor: ply } } : back;
}

/** The coach is moving the pieces here: a line plays, or the moves up to a question do. */
export const isShowing = ({ show, trial }: Board): boolean => (show ? show.playing : trial !== null && isLeading(trial));

/**
 * What goes on here is over, because the next thing is on a board beside this one. It stays at the position that the words
 * were about: as far along its own line as the demonstration went with it, at the point of one that has nothing to do with
 * that line, or at the question that the moves led up to.
 */
export function rest(board: Board): Board {
  const { show, trial, line } = board;
  if (show) {
    const from = placeIn(line, show.start);
    if (from === -1) return { ...hold(board), show: { ...show, at: show.until, playing: false } };
    const way = show.steps.slice(0, show.until);
    const apart = way.findIndex((step, index) => step.uci !== line.moves[from + index]?.uci);
    return { ...hold(board), show: null, retry: null, line: { ...line, cursor: from + (apart === -1 ? way.length : apart) } };
  }
  if (trial && isLeading(trial)) return { ...board, trial: { ...trial, line: { ...trial.line, cursor: trial.lead } } };
  return hold(board);
}

/** One thing less over the board: a demonstration, or the player's own moves with the try at a move of the game they began as. */
export const outOf = (board: Board): Board => (board.show && board.trial ? { ...board, show: null } : leaveShow(endTrial(board)));

/** White's evaluation of a step, once the engine has it. A number already there stays, so nothing on screen changes twice. */
export function scoreStep(board: Board, fen: string, cp: number): Board {
  const { show } = board;
  if (!show) return board;
  const at = show.steps.findIndex((step) => step.fen === fen && step.cp === null);
  const start = show.start === fen && show.startCp === null;
  if (at === -1 && !start) return board;
  const steps = show.steps.map((step, index) => (index === at ? { ...step, cp } : step));
  return { ...board, show: { ...show, steps, startCp: start ? cp : show.startCp } };
}

// ---------- what the coach puts on the board ----------

/** Something the coach shows in the chat, as a layer over the board it was asked about. */
export function showEvent(board: Board, event: BoardEvent, playing: boolean): Board {
  if (event.kind === 'find_move') {
    const { lead } = event;
    const line = lead ? lineFrom(lead.fen, lead.moves, 'coach') : { start: event.fen, moves: [], cursor: 0 };
    const cursor = playing ? 0 : line.moves.length;
    const trial: Trial = { line: { ...line, cursor }, before: null, retryOf: null, judged: null, find: event, lead: line.moves.length };
    return { ...hold(board), show: null, trial, revealed: false };
  }
  const show = makeShow(
    {
      kind: 'line',
      title: event.caption,
      start: event.fen,
      opening: event.caption,
      arrows: event.arrows,
      highlights: event.highlights,
      event: event.id,
      steps: event.moves.map((move) => ({ uci: move.uci, san: move.san, says: move.note, attacks: [], cp: null })),
      // Without a point it is played whole (docs/api.md).
      until: event.point ?? event.moves.length,
    },
    playing,
  );
  return startShow(board, show);
}

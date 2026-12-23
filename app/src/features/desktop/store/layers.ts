// The two layers a board can have over its line: moves tried out, and a line played by the coach. Pure.
// Nothing under a layer is touched, so going back is dropping it.
import type { BoardEvent, MoveBy, TriedMove } from '@/api/types';
import { overlook } from '@/features/puzzle/session';

import { extend, fenAt, lineFrom, shownFen } from './line';
import type { Show, ShowStep, Tab, Trial } from './model';

// ---------- trying a move ----------

/** Starts trying moves from the position on the board. */
export function startTrial(tab: Tab, set: Partial<Trial> = {}): Tab {
  if (tab.trial && !tab.show) return tab;
  const from = tab.show ? null : (tab.line.moves[tab.line.cursor - 1] ?? null);
  const trial: Trial = {
    line: { start: shownFen(tab), moves: [], cursor: 0 },
    before: from,
    retryOf: tab.show ? null : tab.retry,
    judged: null,
    find: null,
    ...set,
  };
  return { ...tab, trial, show: null, note: null, revealed: false };
}

/** Plays a move in the trial, starting one when there is none. */
export function tryMove(tab: Tab, uci: string, by: MoveBy = 'me'): Tab {
  const trying = startTrial(tab);
  const trial = trying.trial!;
  const line = extend(trial.line, uci, by);
  if (!line) return tab;
  const first = trial.line.cursor === 0;
  return { ...trying, trial: { ...trial, line, judged: first ? null : trial.judged } };
}

/** What the review says of the first move tried. A move tried since makes it nobody's answer. */
export const judge = (tab: Tab, judged: TriedMove): Tab =>
  tab.trial && tab.trial.line.moves[0]?.uci === judged.uci ? { ...tab, trial: { ...tab.trial, judged } } : tab;

/** One press takes back every move tried. */
export const endTrial = (tab: Tab): Tab => (tab.trial ? { ...tab, trial: null, note: null } : tab);

// ---------- a line played by the coach ----------

/** A demonstration ends by itself after this many moves; the rest is there to step through. */
export const MOST_STEPS = 6;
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
export function startShow(tab: Tab, show: Show): Tab {
  const { subject } = tab;
  const session = subject.kind === 'puzzles' && subject.session ? overlook(subject.session, show.start, show.steps) : null;
  return {
    ...tab,
    ...(session ? { subject: { ...(subject as Extract<typeof subject, { kind: 'puzzles' }>), session } } : {}),
    show,
    last: show,
    note: null,
    coachUp: true,
  };
}

/** How long the step on the board stays before the next, or before the board is handed back. */
export function holdFor(show: Show): number {
  if (show.at === 0) return FIRST_MS;
  return (showStepAt(show)?.attacks.length ?? 0) > 1 ? LONG_HOLD_MS : HOLD_MS;
}

const showStepAt = (show: Show) => show.steps[show.at - 1];

/** The next step of a demonstration that is playing, or the hand-back after its last. */
export function playNext(tab: Tab): Tab {
  const { show } = tab;
  if (!show?.playing) return tab;
  if (show.at < show.until) return { ...tab, show: { ...show, at: show.at + 1 } };
  // A line that goes on past its point stops there, for the player to step on.
  return show.until < show.steps.length && show.kind === 'line' ? { ...tab, show: { ...show, playing: false } } : endShow(tab);
}

/** Plays on from here, from the start again when it has reached the end. */
export function playShow(tab: Tab): Tab {
  const { show } = tab;
  if (!show || show.steps.length === 0) return tab;
  const at = show.at >= show.until ? (show.at < show.steps.length && show.at > 0 ? show.at : 0) : show.at;
  return { ...tab, show: { ...show, at, playing: true, until: at >= show.until ? show.steps.length : show.until } };
}

export const pauseShow = (tab: Tab): Tab => (tab.show?.playing ? { ...tab, show: { ...tab.show, playing: false } } : tab);

/** Gives the board back as it was. After a mistake that is the position before it, for another go. */
export function endShow(tab: Tab): Tab {
  const { show, subject } = tab;
  if (!show) return tab;
  const back = { ...tab, show: null };
  if (show.kind === 'line' && show.steps.length === 0) return back;
  const note = { title: 'Back to you.', text: null };
  if (subject.kind !== 'game' || tab.trial) return { ...back, note };
  const ply = plyOf(tab, show);
  return ply === null ? { ...back, note } : retryMove({ ...back, note }, ply);
}

/** The move of the game a demonstration is about. */
function plyOf(tab: Tab, show: Show): number | null {
  if (show.kind === 'line') return null;
  const at = [tab.line.start, ...tab.line.moves.map((move) => move.fen)].indexOf(show.start);
  return at === -1 ? null : at + 1;
}

/** Another go at a move of the game, from the position before it. */
export function retryMove(tab: Tab, ply: number): Tab {
  return { ...tab, show: null, trial: null, retry: ply, line: { ...tab.line, cursor: ply - 1 } };
}

/** Leaves the demonstration for what it was about, with nothing to have another go at. */
export function leaveShow(tab: Tab): Tab {
  const ply = tab.show ? plyOf(tab, tab.show) : tab.retry;
  const back = { ...tab, show: null, retry: null, note: null };
  return tab.subject.kind === 'game' && ply !== null ? { ...back, line: { ...tab.line, cursor: ply } } : back;
}

/** The player takes the pieces where the demonstration is, as a trial. */
export const takeOver = (tab: Tab): Tab => (tab.show ? { ...startTrial(tab), coachUp: false } : tab);

/** White's evaluation of a step, once the engine has it. A number already there stays, so nothing on screen changes twice. */
export function scoreStep(tab: Tab, fen: string, cp: number): Tab {
  const { show } = tab;
  if (!show) return tab;
  const at = show.steps.findIndex((step) => step.fen === fen && step.cp === null);
  const start = show.start === fen && show.startCp === null;
  if (at === -1 && !start) return tab;
  const steps = show.steps.map((step, index) => (index === at ? { ...step, cp } : step));
  const scored = { ...show, steps, startCp: start ? cp : show.startCp };
  return { ...tab, show: scored, last: scored };
}

// ---------- what the coach puts on the board ----------

/** Something the coach shows in the chat, as a layer over the board it was asked about. */
export function showEvent(tab: Tab, event: BoardEvent, playing: boolean): Tab {
  if (event.kind === 'find_move') {
    const asked = { ...tab, show: null, trial: null };
    const trial: Trial = { line: { start: event.fen, moves: [], cursor: 0 }, before: null, retryOf: null, judged: null, find: event };
    return { ...asked, trial, note: { title: null, text: event.prompt } };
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
      ...(event.point ? { until: event.point } : {}),
    },
    playing,
  );
  return startShow(tab, show);
}

export const trialFen = (trial: Trial): string => fenAt(trial.line);

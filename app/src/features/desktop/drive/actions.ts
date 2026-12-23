// Everything a press can do to a board. The rules are in the store's pure functions; this is where they meet the
// server, the clock and the player's settings.
import { api } from '@/api/client';
import type { GameSummary, LessonLine } from '@/api/types';
import { submitDrill } from '@/features/puzzle/attemptQueue';

import { answerCoach, stopTurn } from '../coach/turns';
import { drillTurn, type Drill } from '../drill';
import { engine } from '../engine/engine';
import { reducedMotion } from '../motion';
import { invalidate } from '../resource';
import { actOnPuzzle, beginDrill, drillHelp, drillOf, gameLoaded, gameTab, lessonTab, sessionOf, setTab } from '../store/subjects';
import { endTrial, judge, retryMove, startShow, startTrial, tryMove } from '../store/layers';
import { go, nameAt, shownFen, step } from '../store/line';
import { freePlay, type Show, type Tab } from '../store/model';
import { move } from '../store/moves';
import { coachMove, newGame, playAs, playFen, playFrom } from '../store/play';
import { closeTab, openSubject, openTab, reopenTab } from '../store/tabs';
import { newId, workspace } from '../store/workspace';
import { showToast } from '../toast';

const { change, update } = workspace;

/** A demonstration starts by itself, unless the player wants less movement: then each step waits for a press. */
export const plays = () => !reducedMotion();

export const show = (made: Show | null) => {
  if (made) change((tab) => startShow(tab, made));
};

/** The last demonstration once more. */
export const replay = () =>
  change((tab) => (tab.last ? startShow(tab, { ...tab.last, at: 0, playing: plays() && tab.last.steps.length > 0 }) : tab));

// ---------- opening boards ----------

export function openGame(game: Pick<GameSummary, 'id' | 'time_class' | 'outcome' | 'color'>, ply?: number) {
  update((space) => openSubject(space, gameTab(newId(), game)));
  // A game that is already open goes to the move that was asked for; one that is loading goes there when it has.
  const id = workspace.get().active;
  if (ply !== undefined) void api.game(game.id).then((review) => change((tab) => gameLoaded(tab, review, ply), id), () => undefined);
}

export const openSet = (id: string) => update((space) => openSubject(space, setTab(newId(), id)));

export const openLesson = (lesson: Parameters<typeof lessonTab>[1]) => update((space) => openSubject(space, lessonTab(newId(), lesson)));

export const openBoard = () => update((space) => openTab(space, freePlay(newId())));

export function closeBoard(id: string) {
  const used = workspace.tab(id);
  stopTurn(id);
  update((space) => closeTab(space, id, newId()));
  // An untouched board is no loss.
  if (used && (used.subject.kind !== 'play' || used.line.moves.length > 0 || used.chat.items.length > 0)) {
    showToast('Board closed', { action: { label: 'Undo', run: () => update(reopenTab) } });
  }
}

/** The position on the board, played on against Stockfish in a board of its own. */
export function playOn() {
  const from = workspace.active();
  const label = from.trial ? 'Trial' : (nameAt(from.line, from.line.cursor) ?? 'Position');
  update((space) => openTab(space, playFrom(newId(), from, shownFen(from), label)));
}

// ---------- moves ----------

/** A move by the player on the board on show. */
export function playOnBoard(uci: string) {
  const before = workspace.active();
  const drilled = drillOf(before);
  if (drilled && !before.trial && drillTurn(drilled) === 'you' && before.line.cursor === before.line.moves.length) {
    changeDrill((tab) => move(tab, uci, Date.now()), before.id);
    return;
  }
  change((tab) => move(tab, uci, Date.now()));
  const after = workspace.active();
  const { trial } = after;
  // Only the first move tried is an answer to anything.
  if (trial?.line.moves.length !== 1 || trial.line.cursor !== 1) return;
  if (trial.find) answerCoach(after.id);
  else if (trial.retryOf !== null && after.subject.kind === 'game') {
    api.tryMove(after.subject.id, trial.retryOf, uci).then(
      (judged) => change((tab) => judge(tab, judged), after.id),
      // Stockfish in the browser still says what the move is worth.
      () => undefined,
    );
  }
}

export const tryAMove = () => change((tab) => startTrial(tab));
export const goBack = () => change(endTrial);
export const seek = (ply: number) => change((tab) => go({ ...tab, trial: null, show: null }, ply));
export const stepBy = (delta: number) => change((tab) => step(tab, delta));
export const retry = (ply: number) => change((tab) => retryMove(tab, ply));

export const stepTo = (at: number) => change((tab) => go(tab, at));

// ---------- a game against Stockfish ----------

/** Changes the game on the board, with a way back when there was one going. */
function startOver(how: (tab: Tab) => Tab) {
  const before = workspace.active();
  change(how);
  if (before.line.moves.length > 0) {
    showToast('New game', { action: { label: 'Undo', run: () => change((tab) => ({ ...tab, subject: before.subject, line: before.line, side: before.side, orientation: before.orientation }), before.id) } });
  }
}
export const startNewGame = () => startOver(newGame);
export const chooseSide = (side: Tab['side']) => startOver((tab) => (tab.side === side && tab.line.moves.length === 0 ? tab : playAs(tab, side)));

/** One move for the player by the coach: the lesson's next, the puzzle's answer, or what Stockfish would play. */
export function playForMe() {
  const tab = workspace.active();
  if (!tab.shared || tab.show) return;
  const session = sessionOf(tab);
  if (!tab.trial && session?.puzzle?.phase === 'solving') return reveal();
  if (!tab.trial && drillOf(tab)) return changeDrill(drillHelp, tab.id);
  if (!tab.trial && tab.subject.kind === 'lesson') return stepBy(1);
  const playing = tab.subject.kind === 'play' && !tab.trial;
  const fen = playing ? playFen(tab) : shownFen(tab);
  engine.play(fen, null, (uci) => {
    change((now) => {
      if (!now.shared) return now;
      if (playing) return coachMove(now, fen, uci);
      return shownFen(now) === fen && !now.show ? tryMove(now, uci, 'coach') : now;
    }, tab.id);
  });
}

// ---------- puzzles ----------

export const reveal = () => change((tab) => actOnPuzzle(tab, { type: 'reveal', now: Date.now() }));
export const hint = () => change((tab) => actOnPuzzle(tab, { type: 'hint' }));
export const skip = () => change((tab) => actOnPuzzle(tab, { type: 'skip', now: Date.now() }));

// ---------- lessons ----------

/** Applies a rule to a lesson's drill, and sends the result when that finished it. */
export function changeDrill(how: (tab: Tab) => Tab, id: string) {
  const before = workspace.tab(id);
  change(how, id);
  const after = workspace.tab(id);
  if (!before || after?.subject.kind !== 'lesson') return;
  const [was, now] = [drillOf(before), drillOf(after)];
  if (was && now && drillTurn(was) !== 'done' && drillTurn(now) === 'done') sendDrill(after.subject.id, now);
}

function sendDrill(lesson: string, drill: Drill) {
  void submitDrill({ lesson_id: lesson, line_id: drill.line.id, mistakes: drill.mistakes, completed: true }).then(() => invalidate('lesson'));
}

export const drillLine = (line: LessonLine) => change((tab) => beginDrill(tab, line));

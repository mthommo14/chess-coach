// Lessons on the board, step by step. The server has the steps and judges the moves; this asks it, puts what comes back
// on the board and into the talk, and offers what can be pressed. It works without the coach.
import { api, ApiError } from '@/api/client';
import type { BoardState, Walk, WalkGo, WalkReply, WalkRequest } from '@/api/types';
import type { TranscriptItem } from '@/features/chat/chatReducer';
import { localId } from '@/lib/ids';

import { reducedMotion } from '../motion';
import { fenAt, moveName } from '../store/line';
import type { Board, Thread, WalkSubject } from '../store/model';
import { positionBoard } from '../store/play';
import { homeOf, isLooking, putBoard } from '../store/threads';
import { isToCome, openStep, phaseOf, untried, walkBoard, walkCame, walkGoing, walkHelped, walkStep, walkTried } from '../store/walk';
import { asChoices, say, sayStep, sayWords } from '../store/words';
import { newId, workspace } from '../store/workspace';
import { invalidate, provide, reload } from '../resource';
import { showToast } from '../toast';

/** Lessons whose next step is being asked for: a second press waits for the first. */
const busy = new Set<string>();

export const messageOf = (error: unknown) => (error instanceof ApiError ? error.message : 'That did not work. Try it again.');

/**
 * Says what went wrong. The bar of a phone has two small lines for it, and what to do comes last in it. `before` is a
 * sentence that comes first: what was not done. Those lines have no room for the reason as well then, only for what to do.
 */
export function showFailure(error: unknown, before?: string) {
  const short = error instanceof ApiError ? error.short : null;
  if (before === undefined) return showToast(messageOf(error), { tone: 'error', short });
  const again = short !== null || !(error instanceof ApiError);
  showToast(`${before} ${messageOf(error)}`, { tone: 'error', short: again ? `${before} Try again.` : null });
}

/** Whether something put on this board plays by itself: it is what the player looks at, and movement is welcome. */
export function plays(board: string): boolean {
  const space = workspace.get();
  return !isLooking(space) && space.library === null && workspace.onShow().id === board && !reducedMotion();
}

/** Says what went wrong. A lesson that the server no longer has is asked for again, so that its board says so. */
function failed(error: unknown, lesson: string) {
  showFailure(error);
  if (error instanceof ApiError && error.code === 'not_found') reload(`walk:${lesson}`);
}

const words = (text: string) => sayWords(localId('s'), text, new Date().toISOString());

/** What the app itself says in a thread, in the coach's words. */
export const tell = (thread: string, items: readonly TranscriptItem[], set: Partial<Thread> = {}) =>
  workspace.changeThread((now) => ({ ...now, ...set, chat: say(now, items) }), thread);

export const tellWords = (thread: string, text: string, set: Partial<Thread> = {}, about: BoardState | null = null) =>
  tell(thread, text.trim() ? [{ ...words(text), board: about }] : [], set);

const choicesOf = ({ choices }: Pick<Walk | WalkReply, 'choices'>, board: string) => choices && asChoices(choices, board);
const lessonOf = (board: Board | null) => (board?.subject.kind === 'walk' ? (board.subject as WalkSubject) : null);

/** Puts a step on its board and into the talk. */
export function showWalk(board: string, walk: Walk, again = false) {
  const home = homeOf(workspace.get(), board);
  if (!home) return;
  provide(`walk:${walk.id}`, walk);
  for (const kind of ['walks', 'path']) invalidate(kind);
  workspace.change((now) => walkStep(now, walk, { plays: plays(board), again }), board);
  const step = sayStep(home.chat.items, walk, localId('s'), new Date().toISOString());
  tell(home.id, step ? [step] : [], { choices: choicesOf(walk, board) });
}

/** Begins a lesson in a thread, on the board that waits for it when there is one. */
export async function beginWalk(thread: string, request: WalkRequest) {
  const waits = workspace.thread(thread)?.boards.find(isToCome)?.id;
  try {
    const walk = await api.startWalk({ ...request, session_id: workspace.thread(thread)?.chat.sessionId ?? null });
    if (waits !== undefined) {
      workspace.change((board) => walkCame(board, walk), waits);
      return showWalk(waits, walk);
    }
    const board = walkBoard(newId(), walk);
    workspace.update((space) => putBoard(space, thread, board));
    showWalk(board.id, walk);
  } catch (error) {
    // Nothing comes there now, and the player can go on with the position.
    if (waits !== undefined) workspace.change(({ id, line, orientation }) => positionBoard(id, line.start, { orientation, side: orientation }), waits);
    throw error;
  }
}

/** The same. False when the server could not, and then the player has been told why. */
export async function startWalk(thread: string, request: WalkRequest): Promise<boolean> {
  try {
    await beginWalk(thread, request);
    return true;
  } catch (error) {
    showFailure(error);
    return false;
  }
}

export async function goWalk(id: string, go: WalkGo) {
  const lesson = lessonOf(workspace.board(id));
  if (!lesson?.id || busy.has(lesson.id)) return;
  busy.add(lesson.id);
  try {
    let walk = await api.goWalk(lesson.id, go);
    // The first "next" after a pause that the server knows of only ends the pause.
    if (go.to === 'next' && lesson.walk?.status === 'paused' && walk.board.id === lesson.walk.board.id && walk.status === 'going') walk = await api.goWalk(lesson.id, go);
    showWalk(id, walk, go.to === 'again' || go.to === 'start');
  } catch (error) {
    failed(error, lesson.id);
  } finally {
    busy.delete(lesson.id);
  }
}

/** On with the lesson from wherever it is: the rest of a step that was stopped, or the next one. */
export function nextInWalk(id: string) {
  const board = workspace.board(id);
  const phase = board && phaseOf(board);
  if (!phase || phase === 'loading' || phase === 'looking' || phase === 'done') return;
  if (board.line.cursor < board.line.moves.length) workspace.change(walkGoing, id);
  else void goWalk(id, { to: 'next' });
}

// Another step can come while the server is still answering about this one: the player goes to a chapter, or the coach
// goes on. Whatever the answer is, it is about a position that is no longer asked about, so nothing is done with it.

/** The move the player has just played for the lesson's question, which is on the board already. */
export async function tryInWalk(id: string) {
  const board = workspace.board(id);
  const lesson = lessonOf(board);
  const home = homeOf(workspace.get(), id);
  if (!board || !lesson?.trying || !home) return;
  const { trying, walk } = lesson;
  const { line } = board;
  const move = moveName(fenAt({ ...line, cursor: line.moves.length - 1 }), line.moves.at(-1)!.san);
  const isLate = () => {
    const now = lessonOf(workspace.board(id));
    return now?.trying !== trying || now.walk?.board.id !== walk?.board.id;
  };
  try {
    const reply = await api.tryInWalk(lesson.id, trying);
    if (isLate()) return;
    workspace.change((now) => walkTried(now, trying, reply), id);
    const now = new Date().toISOString();
    const mine: TranscriptItem = { kind: 'user', id: localId('u'), text: '', createdAt: now, answer: { move, correct: reply.result === 'right' } };
    tell(home.id, [mine, ...(reply.says.trim() ? [words(reply.says)] : [])], { choices: choicesOf(reply, id) });
  } catch (error) {
    if (isLate()) return;
    workspace.change(untried, id);
    failed(error, lesson.id);
  }
}

/** A clue for the move that is asked for, or the move itself. */
export async function helpInWalk(id: string, show: boolean) {
  const board = workspace.board(id);
  const lesson = lessonOf(board);
  const home = homeOf(workspace.get(), id);
  const step = board && openStep(board);
  if (!lesson || !home || !step) return;
  const isLate = () => {
    const now = workspace.board(id);
    return !now || openStep(now) !== step;
  };
  try {
    const reply = await api.helpInWalk(lesson.id, show);
    if (isLate()) return;
    workspace.change((now) => walkHelped(now, reply), id);
    tellWords(home.id, reply.says, { choices: choicesOf(reply, id) });
  } catch (error) {
    if (!isLate()) failed(error, lesson.id);
  }
}

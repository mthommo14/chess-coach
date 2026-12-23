// Lessons on the board, step by step. The server has the steps and judges the moves; this asks it, puts what comes back
// on the board and into the talk, and offers what can be pressed. It works without the coach.
import { api, ApiError } from '@/api/client';
import type { BoardState, Walk, WalkGo, WalkReply, WalkRequest } from '@/api/types';
import type { AssistantItem, TranscriptItem } from '@/features/chat/chatReducer';
import { localId } from '@/lib/ids';

import { reducedMotion } from '../motion';
import { fenAt, moveName } from '../store/line';
import type { Board, Thread, WalkSubject } from '../store/model';
import { homeOf, isLooking, putBoard } from '../store/threads';
import { phaseOf, untried, walkBoard, walkGoing, walkHelped, walkStep, walkTried } from '../store/walk';
import { asChoices, say } from '../store/words';
import { newId, workspace } from '../store/workspace';
import { invalidate, provide } from '../resource';
import { showToast } from '../toast';

/** Lessons whose next step is being asked for: a second press waits for the first. */
const busy = new Set<string>();

export const messageOf = (error: unknown) => (error instanceof ApiError ? error.message : 'That did not work. Try it again.');

/** Whether something put on this board plays by itself: it is what the player looks at, and movement is welcome. */
export function plays(board: string): boolean {
  const space = workspace.get();
  return !isLooking(space) && space.library === null && workspace.onShow().id === board && !reducedMotion();
}

const words = (id: string, text: string): AssistantItem => ({ kind: 'assistant', id, createdAt: new Date().toISOString(), status: 'done', parts: [{ kind: 'text', id: `${id}:t`, text }] });

/** What the app itself says in a thread, in the coach's words. */
export const tell = (thread: string, items: readonly TranscriptItem[], set: Partial<Thread> = {}) =>
  workspace.changeThread((now) => ({ ...now, ...set, chat: say(now, items) }), thread);

export const tellWords = (thread: string, text: string, set: Partial<Thread> = {}, about: BoardState | null = null) =>
  tell(thread, text.trim() ? [{ ...words(localId('s'), text), board: about }] : [], set);

/** A step keeps the id of its event, so one that is shown again is not said twice. */
function stepItem({ board, says }: Walk): AssistantItem {
  const item = words(board.id, says);
  return { ...item, parts: [{ kind: 'board', id: `${board.id}:b`, event: board }, ...(says.trim() ? item.parts : [])] };
}

const lessonOf = (board: Board | null) => (board?.subject.kind === 'walk' ? (board.subject as WalkSubject) : null);

/** Puts a step on its board and into the talk. */
export function showWalk(board: string, walk: Walk, again = false) {
  const home = homeOf(workspace.get(), board);
  if (!home) return;
  provide(`walk:${walk.id}`, walk);
  for (const kind of ['walks', 'path']) invalidate(kind);
  workspace.change((now) => walkStep(now, walk, { plays: plays(board), again }), board);
  // The coach can have said it already, in an answer.
  const said = home.chat.items.some((item) => item.kind === 'assistant' && item.id !== walk.board.id && item.parts.some((part) => part.kind === 'board' && part.event.id === walk.board.id));
  tell(home.id, said ? [] : [stepItem(walk)], { choices: walk.choices && asChoices(walk.choices) });
}

/** Starts a lesson in a thread. False when the server could not. */
export async function startWalk(thread: string, request: WalkRequest): Promise<boolean> {
  try {
    const walk = await api.startWalk({ ...request, session_id: workspace.thread(thread)?.chat.sessionId ?? null });
    const board = walkBoard(newId(), walk);
    workspace.update((space) => putBoard(space, thread, board));
    showWalk(board.id, walk);
    return true;
  } catch (error) {
    showToast(messageOf(error), { tone: 'error' });
    return false;
  }
}

export async function goWalk(id: string, go: WalkGo) {
  const lesson = lessonOf(workspace.board(id));
  if (!lesson || busy.has(lesson.id)) return;
  busy.add(lesson.id);
  try {
    let walk = await api.goWalk(lesson.id, go);
    // The first "next" after a pause that the server knows of only ends the pause.
    if (go.to === 'next' && lesson.walk?.status === 'paused' && walk.board.id === lesson.walk.board.id && walk.status === 'going') walk = await api.goWalk(lesson.id, go);
    showWalk(id, walk, go.to === 'again' || go.to === 'start');
  } catch (error) {
    showToast(messageOf(error), { tone: 'error' });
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

/** The move the player has just played for the lesson's question, which is on the board already. */
export async function tryInWalk(id: string) {
  const board = workspace.board(id);
  const lesson = lessonOf(board);
  const home = homeOf(workspace.get(), id);
  if (!board || !lesson?.trying || !home) return;
  const { trying } = lesson;
  const { line } = board;
  const move = moveName(fenAt({ ...line, cursor: line.moves.length - 1 }), line.moves.at(-1)!.san);
  try {
    const reply = await api.tryInWalk(lesson.id, trying);
    workspace.change((now) => walkTried(now, trying, reply), id);
    const now = new Date().toISOString();
    const mine: TranscriptItem = { kind: 'user', id: localId('u'), text: '', createdAt: now, answer: { move, correct: reply.result === 'right' } };
    tell(home.id, [mine, ...(reply.says.trim() ? [words(localId('s'), reply.says)] : [])], { choices: choicesOf(reply) });
  } catch (error) {
    workspace.change(untried, id);
    showToast(messageOf(error), { tone: 'error' });
  }
}

const choicesOf = (reply: WalkReply) => reply.choices && asChoices(reply.choices);

/** A clue for the move that is asked for, or the move itself. */
export async function helpInWalk(id: string, show: boolean) {
  const lesson = lessonOf(workspace.board(id));
  const home = homeOf(workspace.get(), id);
  if (!lesson || !home) return;
  try {
    const reply = await api.helpInWalk(lesson.id, show);
    workspace.change((now) => walkHelped(now, reply), id);
    tellWords(home.id, reply.says, { choices: choicesOf(reply) });
  } catch (error) {
    showToast(messageOf(error), { tone: 'error' });
  }
}

// Talking to the coach from a board. Each board has a conversation of its own; a turn belongs to the board it was asked
// on, and moves with a lesson that opens on a new one. Whatever the coach shows never takes the board on show away
// from a player who has gone somewhere else.
import { api } from '@/api/client';
import type { BoardEvent, ChatEvent, LessonSummary } from '@/api/types';
import { canStop, chatReducer, INITIAL_CHAT_STATE, type ChatAction, type ChatState, type UserItem } from '@/features/chat/chatReducer';
import { runTurn } from '@/features/chat/runTurn';
import { localId } from '@/lib/ids';

import { resumeJobs } from '../jobs';
import { reducedMotion } from '../motion';
import { invalidate } from '../resource';
import { boardForCoach } from '../store/forCoach';
import { showEvent } from '../store/layers';
import { moveName } from '../store/line';
import type { Tab } from '../store/model';
import { contextOf } from '../store/status';
import { lessonTab } from '../store/subjects';
import { findTab, focusTab, openSubject, openTab, shortOpening } from '../store/tabs';
import { newId, workspace } from '../store/workspace';
import { showToast } from '../toast';
import { splitTurn } from './work';

/** The server is given this long to end a turn it was asked to stop. */
const STOP_GRACE_MS = 4000;
/** How often an answer that goes on without this page is asked after, and for how long. */
const READ_MS = 3000;
const LONGEST_TURN_MS = 6 * 60_000;

interface Turn {
  /** The board whose conversation it is in. */
  home: string;
  controller: AbortController | null;
}

const turns = new Set<Turn>();
/** Boards where a move the coach asked for was played before it had finished speaking. */
const answered = new Set<string>();

const { change, update } = workspace;
const turnOn = (id: string) => [...turns].find((turn) => turn.home === id) ?? null;
const reduce = (id: string, action: ChatAction) => change((tab) => ({ ...tab, chat: chatReducer(tab.chat, action) }), id);
const isOnShow = (id: string) => workspace.get().active === id;
const goTo = (id: string) => () => update((space) => focusTab(space, id));

function start(id: string, user: UserItem, retry: boolean) {
  const turn: Turn = { home: id, controller: null };
  turns.add(turn);
  void runTurn(
    {
      sessionId: () => workspace.tab(turn.home)?.chat.sessionId ?? null,
      dispatch: (action) => reduce(turn.home, action),
      onStart: (controller) => {
        turn.controller = controller;
      },
      onEvent: (event) => onEvent(turn, event),
    },
    user,
    retry,
  ).finally(() => {
    end(turn);
    void readBack(turn.home);
  });
}

function end(turn: Turn) {
  turns.delete(turn);
  if (answered.delete(turn.home)) answerCoach(turn.home);
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The server finishes an answer even when the page that asked has gone or lost its connection. This looks there for the
 * answer that was cut off here. When there is none, the message keeps its Retry.
 */
async function readBack(id: string) {
  const chat = workspace.tab(id)?.chat;
  if (chat?.error?.kind !== 'dropped' || !chat.sessionId || turnOn(id)) return;
  const { sessionId } = chat;
  const user = chat.items.find((item): item is UserItem => item.kind === 'user' && item.id === chat.error?.retryOf);
  if (!user) return;
  const turn: Turn = { home: id, controller: new AbortController() };
  const { signal } = turn.controller!;
  const until = Date.now() + LONGEST_TURN_MS;
  turns.add(turn);
  try {
    for (let first = true; ; first = false) {
      const last = (await api.chat(sessionId, signal)).at(-1);
      if (last?.message !== user.text || last.board?.answer?.event_id !== user.board?.answer?.event_id) return;
      if (first) {
        if (workspace.tab(id)?.chat !== chat) return;
        reduce(id, { type: 'turn_started', user, assistantId: localId('a'), now: new Date().toISOString(), retry: true });
      }
      if (last.status !== 'running') {
        if (last.status === 'stopped') reduce(id, { type: 'stop_requested' });
        const events: ChatEvent[] = last.status === 'failed' ? [...last.events] : [...last.events, { event: 'done', data: {} }];
        for (const event of events) {
          reduce(turn.home, { type: 'event', event, partId: localId('p') });
          onEvent(turn, event);
        }
        return;
      }
      if (Date.now() > until) return;
      await wait(READ_MS);
    }
  } catch {
    // Not reachable, or a server that keeps no answers.
  } finally {
    reduce(turn.home, { type: 'stream_closed_early' });
    end(turn);
  }
}

/** Looks for every answer that was cut off: when the page opens, when it is seen again and when the connection is back. */
export function readAnswersBack() {
  const look = () => {
    if (document.visibilityState === 'visible') for (const tab of workspace.get().tabs) void readBack(tab.id);
  };
  look();
  window.addEventListener('online', look);
  document.addEventListener('visibilitychange', look);
  return () => {
    window.removeEventListener('online', look);
    document.removeEventListener('visibilitychange', look);
  };
}

function onEvent(turn: Turn, event: ChatEvent) {
  switch (event.event) {
    case 'board':
      return onBoard(turn, event.data);
    case 'lesson':
      return onLesson(turn, event.data.lesson);
    case 'puzzle_set':
      return invalidate('sets');
    case 'done':
      // It can have made sets and lessons, saved a note or started an analysis on the way.
      for (const kind of ['sets', 'lesson', 'progress']) invalidate(kind);
      resumeJobs();
      if (!isOnShow(turn.home) && workspace.tab(turn.home)) showToast('The coach has answered', { action: { label: 'Open', run: goTo(turn.home) } });
      return;
    default:
  }
}

function onBoard(turn: Turn, event: BoardEvent) {
  const plays = isOnShow(turn.home) && workspace.get().library === null && !reducedMotion();
  change((tab) => showEvent(tab, event, plays), turn.home);
}

/** A lesson that was asked for opens on a board of its own, with the rest of the coach's turn beside it. */
function onLesson(turn: Turn, lesson: LessonSummary) {
  invalidate('lessons');
  const from = workspace.tab(turn.home);
  if (!from) return;
  const open = () => update((space) => openSubject(space, lessonTab(newId(), lesson)));
  if (!isOnShow(turn.home) || findTab(workspace.get(), { kind: 'lesson', id: lesson.id, name: null, branch: null, drill: null })) {
    showToast(`${shortOpening(lesson.opening.name)} is ready`, { action: { label: 'Open', run: open } });
    return;
  }
  const { left, moved } = splitTurn(from.chat);
  const tab: Tab = { ...lessonTab(newId(), lesson), chat: moved, opponent: from.opponent, lines: from.lines, arrows: from.arrows };
  change((now) => ({ ...now, chat: left }), from.id);
  turn.home = tab.id;
  update((space) => openTab(space, tab));
}

// ---------- what the player does ----------

/** Asks about what is on a board now, wherever the player goes afterwards. False while the coach is still answering. */
export function ask(id: string, text: string): boolean {
  const tab = workspace.tab(id);
  const words = text.trim();
  if (!tab || !words || tab.chat.turn.status !== 'idle') return false;
  const user: UserItem = { kind: 'user', id: localId('u'), text: words, createdAt: new Date().toISOString(), board: boardForCoach(tab), about: contextOf(tab) };
  change((now) => ({ ...now, draft: '', note: null, coachUp: true }), id);
  start(id, user, false);
  return true;
}

/** Tells the coach the move that was played for it to judge. */
export function answerCoach(id: string) {
  const tab = workspace.tab(id);
  const find = tab?.trial?.find;
  const played = tab?.trial?.line.moves[0];
  if (!tab || !find || !played) return;
  if (tab.chat.turn.status !== 'idle') {
    answered.add(id);
    return;
  }
  const { uci, san } = played;
  const user: UserItem = {
    kind: 'user',
    id: localId('u'),
    text: '',
    createdAt: new Date().toISOString(),
    board: boardForCoach(tab, { event_id: find.id, uci, san }),
    about: contextOf(tab),
    answer: { move: moveName(find.fen, san), correct: find.answers.some((answer) => answer.uci === uci) },
  };
  change((now) => ({ ...now, note: null, coachUp: true }), id);
  start(id, user, false);
}

/** Sends the message of a failed turn again, with the board as it was. */
export function retryTurn(id: string) {
  const chat = workspace.tab(id)?.chat;
  const user = chat?.items.find((item): item is UserItem => item.kind === 'user' && item.id === chat.error?.retryOf);
  if (chat?.turn.status === 'idle' && user) start(id, user, true);
}

export function stopTurn(id: string) {
  const turn = turnOn(id);
  const chat = workspace.tab(id)?.chat;
  if (!turn || !chat || !canStop(chat.turn, Date.now())) return;
  reduce(id, { type: 'stop_requested' });
  const { controller } = turn;
  if (!chat.sessionId) {
    controller?.abort();
    return;
  }
  api.interrupt(chat.sessionId).catch(() => controller?.abort());
  setTimeout(() => {
    if (turns.has(turn) && turn.controller === controller) controller?.abort();
  }, STOP_GRACE_MS);
}

export const write = (id: string, draft: string) => change((tab) => (tab.draft === draft ? tab : { ...tab, draft }), id);

const hasWords = (chat: ChatState) => chat.items.length > 0;

/** A clean conversation about the same board. The one before stays under History. */
export const newChat = (id: string) =>
  change((tab) => {
    if (tab.chat.turn.status !== 'idle') return tab;
    return { ...tab, chat: INITIAL_CHAT_STATE, past: hasWords(tab.chat) ? [tab.chat, ...tab.past] : tab.past, note: null };
  }, id);

/** Goes back to an earlier conversation. The one on show takes its place in the history. */
export const openChat = (id: string, chat: ChatState) =>
  change((tab) => {
    if (tab.chat.turn.status !== 'idle') return tab;
    const others = tab.past.filter((one) => one !== chat);
    return { ...tab, chat, past: hasWords(tab.chat) ? [tab.chat, ...others] : others };
  }, id);

/** Shows again what the coach put on the board. */
export const showAgain = (id: string, event: BoardEvent) => change((tab) => showEvent(tab, event, !reducedMotion()), id);

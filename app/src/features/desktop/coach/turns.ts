// Talking to the coach. Each thread has a conversation of its own, and a turn belongs to the thread it was asked in and to
// the board it was asked about. The words live on the server and are read from there. Whatever the coach shows never takes
// the board on show away from a player who has gone somewhere else.
import { api, ApiError } from '@/api/client';
import { coachIs } from '@/api/server';
import type { BoardEvent, ChatEvent, ChatSummary, ChatTurn, Heard, PlayStart } from '@/api/types';
import { canStop, chatReducer, INITIAL_CHAT_STATE, type AssistantItem, type ChatAction, type ChatState, type TranscriptItem, type UserItem } from '@/features/chat/chatReducer';
import { runTurn } from '@/features/chat/runTurn';
import { localId } from '@/lib/ids';

import { setAppearance } from '../appearance';
import { clockOf } from '../board/play/clock';
import { setAside } from '../drive/aside';
import { messageOf, plays } from '../drive/walks';
import { resumeJobs } from '../jobs';
import { invalidate } from '../resource';
import { isThreadColor } from '../threads';
import { showToast, toastNow } from '../toast';
import { boardForCoach } from '../store/forCoach';
import { besideWhat, boardWith, facing, laidAlready } from '../store/laid';
import { isShowing, rest, showEvent, triedFirst } from '../store/layers';
import { lineFrom, moveName } from '../store/line';
import type { Board, Thread, Workspace } from '../store/model';
import { laidName } from '../store/names';
import { gameFrom, isPlaying, onOwnBoard, positionBoard } from '../store/play';
import { besideStanding, standing } from '../store/standing';
import { contextOf } from '../store/status';
import { givesAway, helpedWith, lessonBoard, setBoard, tells } from '../store/subjects';
import { boardOf, changeThread, layBeside, openThread, putBoard, showBoard, threadOf, touch } from '../store/threads';
import { walkBoard, walkOfEvent, walkStep } from '../store/walk';
import { asChoices, choicesFrom, keptItems, pendingOf, settled, together, waitingFor, wordsFrom } from '../store/words';
import { newId, workspace } from '../store/workspace';
import { boardLines, readAhead } from './context';
import { isAsking, myTurn } from './oneAtATime';
import { perFrame } from './perFrame';

/** The server is given this long to end a turn it was asked to stop. */
const STOP_GRACE_MS = 4000;
/** A first question that was stopped waits this long for the server to say which conversation it is in, so that it can be stopped there. */
const SESSION_MS = 15_000;
/** The conversations are read a hundred at a time, and no more pages than this. */
const MOST_PAGES = 10;
/** How often an answer that goes on without this page is asked after. */
const READ_MS = 3000;
/** An answer that this page did not see to its end can be on show in another window. That one goes first with what the answer does to the board. */
const OTHERS_FIRST_MS = 1500;
/** The clocks of two computers are not quite the same. */
const CLOCKS_MS = 60_000;
const DONE: ChatEvent = { event: 'done', data: {} };
/** In place of the words of a thread that neither the server nor this page has. */
const GONE = 'The coach no longer has what was said here before.';

interface Turn {
  readonly thread: string;
  /** The board it is about: the one the player asked at, or the one the coach has put beside it since. */
  board: string;
  /** The second board that this answer has made. */
  second: string | null;
  /** The server's number for the answer, once it has said it. */
  number: number | null;
  /** How many of its events were acted on. */
  events: number;
  controller: AbortController | null;
  /** Another window is asking in the thread, and this question goes out after that one. */
  waits: boolean;
  /** The conversation it is in, once the server has said so. Null when the answer ended before that. */
  readonly session: Promise<string | null>;
  readonly found: (session: string | null) => void;
}

function turnIn(thread: string, board: string, set: Partial<Turn> = {}): Turn {
  let found!: Turn['found'];
  const session = new Promise<string | null>((resolve) => (found = resolve));
  return { thread, board, second: null, number: null, events: 0, controller: null, waits: false, session, found, ...set };
}

const turns = new Set<Turn>();
/** Boards where a move the coach asked for was played before it had finished speaking, by their thread. */
const answered = new Map<string, string>();
/** Threads whose question reached nobody. This window asked it, so it alone sends it again when the server is back. */
const unsent = new Set<string>();
/** Threads whose words are being read. */
const reading = new Map<string, Promise<void>>();
/** Threads with a question that goes out as soon as their words are here. */
const asking = new Set<string>();
/** Threads whose conversation is being brought back. Until then the server says that it has none. */
const restoring = new Map<string, Promise<unknown>>();

const { change, update } = workspace;
const turnOn = (id: string) => [...turns].find((turn) => turn.thread === id) ?? null;
const reduce = (id: string, action: ChatAction) => workspace.changeThread((thread) => ({ ...thread, chat: chatReducer(thread.chat, action) }), id);
const isOnShow = (id: string, space: Workspace = workspace.get()) => space.active === id && space.library === null;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Waits for the other windows that ask in this thread, and puts the question after theirs. Gives what lets the next one ask. */
async function lineUp(turn: Turn, user: UserItem, signal: AbortSignal): Promise<() => void> {
  const { thread: id } = turn;
  turn.waits = true;
  const { waited, done } = await myTurn(id, signal).finally(() => (turn.waits = false));
  workspace.hearSession(id);
  const session = workspace.thread(id)?.chat.sessionId;
  // Without them the question goes out all the same.
  const found = waited && session ? await api.chat(session).catch(() => null) : null;
  if (found && session) {
    workspace.changeThread((thread) => {
      const { chat } = thread;
      const { assistantId, startedAt } = chat.turn;
      if (assistantId === null || startedAt === null) return thread;
      return { ...thread, chat: { ...waitingFor(wordsFrom(session, found, keptItems(chat), user.id), user, { assistantId, startedAt }), turn: chat.turn } };
    }, id);
  }
  return done;
}

function start(id: string, board: string, user: UserItem) {
  unsent.delete(id);
  const turn = turnIn(id, board);
  let done: (() => void) | null = null;
  turns.add(turn);
  void runTurn(
    {
      sessionId: () => workspace.thread(id)?.chat.sessionId ?? null,
      dispatch: perFrame((action) => reduce(id, action)),
      ready: async (signal) => {
        done = await lineUp(turn, user, signal);
      },
      onStart: (controller) => {
        turn.controller = controller;
      },
      onEvent: (event) => onEvent(turn, event),
    },
    user,
    false,
  ).finally(() => {
    turns.delete(turn);
    turn.found(null);
    // Whoever is next goes on from what this one has written down.
    workspace.keepNow();
    done?.();
    const failed = workspace.thread(id)?.chat.error?.kind;
    if (failed === 'unreachable') unsent.add(id);
    if (failed === 'signed_out') coachIs('unavailable');
    const waiting = answered.get(id);
    answered.delete(id);
    // The move can have been taken back since, and then there is nothing to ask about it.
    if (waiting !== undefined && answerCoach(waiting)) return;
    // The server finishes an answer even when the page that asked has lost its connection.
    if (!sendLater(id)) void readWords(id);
  });
}

// ---------- the words, from the server ----------

/** Whether a thread's words are still to be read: they never were, or the last answer was cut off here. */
const isShort = ({ words, chat }: Thread) => words !== 'here' || chat.error?.kind === 'dropped';

/** Reads the words of a thread, when they are not here, and an answer that goes on without this page until it is whole. */
export function readWords(id: string): Promise<void> {
  const thread = workspace.thread(id);
  if (!thread || !isShort(thread) || turnOn(id)) return Promise.resolve();
  const going = reading.get(id);
  if (going) return going;
  const run = read(id).finally(() => {
    reading.delete(id);
    sendLater(id);
  });
  reading.set(id, run);
  return run;
}

/** A question whose page closed before its conversation had an id is found by its words. */
async function sessionOf(thread: Thread): Promise<string | null> {
  const question = thread.chat.items.find((item): item is UserItem => item.kind === 'user' && item.id === (thread.cut ?? pendingOf(thread.chat)?.id));
  if (thread.chat.sessionId || !question?.text) return thread.chat.sessionId;
  const { chats } = await api.chats();
  const since = Date.parse(question.createdAt) - CLOCKS_MS;
  const taken = new Set(workspace.get().threads.map((one) => one.chat.sessionId));
  return chats.find((chat) => !taken.has(chat.session_id) && question.text.startsWith(chat.message.slice(0, 100)) && Date.parse(chat.started_at) > since)?.session_id ?? null;
}

async function read(id: string) {
  const first = workspace.thread(id)!;
  if (first.words !== 'here') workspace.changeThread((thread) => ({ ...thread, words: 'reading' }), id);
  /** The question whose answer is being waited for. */
  const asked = first.words === 'here' ? (pendingOf(first.chat)?.id ?? null) : first.cut;
  const question = first.chat.items.find((item) => item.id === asked);
  for (;;) {
    let found: readonly ChatTurn[] | null;
    let session: string | null;
    try {
      await restoring.get(id);
      session = await sessionOf(workspace.thread(id) ?? first);
      found = session ? await api.chat(session) : null;
    } catch (error) {
      if (!(error instanceof ApiError && error.code === 'not_found')) {
        workspace.changeThread((thread) => (thread.words === 'here' ? { ...thread, chat: chatReducer(thread.chat, { type: 'stream_closed_early' }) } : { ...thread, words: 'failed' }), id);
        return;
      }
      [session, found] = [null, null];
    }
    // Asked something in the meantime: that answer comes first, and the words are read after it.
    if (!workspace.thread(id) || turnOn(id)) return;
    const last = found?.at(-1);
    const mine = last !== undefined && question?.kind === 'user' && last.message === question.text;
    // The window it was asked in is still there, and sends it when it can.
    const later = !mine && question?.kind === 'user' && (await isAsking(id)) ? question : null;
    const chatOf = (thread: Thread) => {
      const kept = keptItems(thread.chat);
      const lost = thread.chat.sessionId !== null && session === null;
      if (found && session) return wordsFrom(session, found, kept, asked, thread.chat.error);
      return lost ? lostWords(thread, kept, asked) : together(INITIAL_CHAT_STATE, kept, asked, thread.chat.error);
    };
    const before = workspace.thread(id);
    if (!before || turnOn(id)) return;
    const said = chatOf(before);
    await readAhead(said.items, boardLines(before));
    if (!workspace.thread(id) || turnOn(id)) return;
    workspace.changeThread((thread) => {
      const chat = thread.chat === before.chat ? said : chatOf(thread);
      // What was said here after the newest answer has its own.
      const choices = found && chat.items.at(-1)?.local === undefined ? besideStanding(thread.choices, choicesFrom(found, thread.choices)) : thread.choices;
      if (later) return { ...thread, chat: waitingFor(chat, later, { assistantId: `${later.id}:a`, startedAt: later.createdAt }), words: 'here', cut: asked, choices };
      return { ...thread, chat, words: 'here', cut: mine ? asked : null, choices };
    }, id);
    if (later || last?.status === 'running') {
      await wait(READ_MS);
      if (!workspace.thread(id) || turnOn(id)) return;
      continue;
    }
    if (mine) await showRest(id, last, question);
    return;
  }
}

/** A conversation that the server no longer has. What stands on the page of it stays there, up to the question that is open. */
function lostWords({ chat, words, asked: first }: Thread, kept: readonly TranscriptItem[], asked: string | null): ChatState {
  const at = chat.items.findIndex((item) => item.id === asked);
  const now = new Date().toISOString();
  if (words === 'here' && at !== -1) {
    const { error } = chat;
    return { ...chatReducer({ ...chat, items: chat.items.slice(0, at + 1) }, { type: 'session_lost', noticeId: localId('n'), now }), error };
  }
  const question = chat.items[at];
  const more = first !== null && !(question?.kind === 'user' && question.text === first);
  return together(more ? chatReducer(INITIAL_CHAT_STATE, { type: 'said', items: [{ kind: 'notice', id: localId('n'), text: GONE, createdAt: now }] }) : INITIAL_CHAT_STATE, kept, asked, chat.error);
}

/** What an answer that was not seen to its end does besides its words, from where this browser has got to with it. */
async function showRest(id: string, answer: ChatTurn, question: UserItem) {
  await wait(OTHERS_FIRST_MS);
  const thread = workspace.thread(id);
  // Another window has shown it, and this one has taken that over.
  if (thread?.cut !== question.id || turnOn(id)) return;
  workspace.changeThread((now) => ({ ...now, cut: null }), id);
  const { board, second, events } = thread.acted?.turn === answer.id ? thread.acted : { board: question.at ?? thread.active, second: null, events: 0 };
  const turn = turnIn(id, board, { second, number: answer.id, events });
  for (const event of [...answer.events.filter(isCounted).slice(events), DONE]) onEvent(turn, event);
}

/** Reads the words of the thread on show, and every answer that was cut off. */
export function readAll() {
  const space = workspace.get();
  for (const thread of space.threads) if (thread.id === space.active || thread.cut !== null || thread.chat.error?.kind === 'dropped') void readWords(thread.id);
}

/**
 * The conversations the server has. One that went on somewhere else is read again, and a name or a colour given
 * somewhere else is taken over, unless the server has yet to take the one that was given here. The first hundred are in
 * the list at once, and the older ones as they come.
 */
export async function readKnown() {
  let chats: readonly ChatSummary[] = [];
  let before: string | null = null;
  for (let pages = 1; pages <= MOST_PAGES; pages += 1) {
    const page = await api.chats(before);
    chats = [...chats, ...page.chats];
    before = page.next ?? null;
    takeKnown(chats, before !== null && pages < MOST_PAGES);
    for (const { id, unshared, chat } of workspace.get().threads) if (unshared && page.chats.some((one) => one.session_id === chat.sessionId)) shareName(id);
    if (before === null) return;
  }
}

/** `more` is whether older ones are still being read: until they are here, those that were known before stay. */
function takeKnown(chats: readonly ChatSummary[], more: boolean) {
  update((space) => {
    const by = new Map(chats.map((chat) => [chat.session_id, chat]));
    const threads = space.threads.map((thread) => {
      const chat = thread.chat.sessionId ? by.get(thread.chat.sessionId) : undefined;
      if (!chat) return thread;
      const usedAt = Date.parse(chat.used_at);
      const further = usedAt > thread.used + CLOCKS_MS && thread.chat.turn.status === 'idle';
      const next: Thread = {
        ...thread,
        ...(thread.unshared ? {} : { name: chat.name ?? thread.name, color: isThreadColor(chat.color) ? chat.color : thread.color }),
        ...(further ? { words: 'kept' as const, chat: { ...thread.chat, items: keptItems(thread.chat) }, used: usedAt } : {}),
      };
      return next.name === thread.name && next.color === thread.color && !further ? thread : next;
    });
    const known = more ? [...chats, ...space.known.filter((chat) => !by.has(chat.session_id))] : chats;
    return { ...space, known, threads: threads.every((thread, index) => thread === space.threads[index]) ? space.threads : threads };
  });
}

// ---------- what an answer does ----------

/**
 * Puts a board beside the one the player asked at, or goes to it when the thread has it. Who has gone to another board of
 * the thread in the meantime stays there.
 */
function putBeside(turn: Turn, board: Board): string {
  let put = board.id;
  update((space) => {
    const before = threadOf(space, turn.thread);
    if (!before) return space;
    const next = putBoard(space, turn.thread, board);
    put = threadOf(next, turn.thread)!.active;
    return before.active === turn.board ? next : changeThread(next, turn.thread, (thread) => ({ ...thread, active: before.active }));
  });
  if (workspace.thread(turn.thread)?.active === put) turn.board = put;
  return put;
}

/** What the stream and the server's own record of an answer have the same number of: all but its frame, and words, which the server joins. */
const isCounted = ({ event }: ChatEvent) => event !== 'session' && event !== 'text_delta' && event !== 'done';

/** Acts on an event, and writes down how far the answer has got. */
function onEvent(turn: Turn, event: ChatEvent) {
  // Also for a thread that was deleted meanwhile: its conversation is deleted once it is known.
  if (event.event === 'session') turn.found(event.data.session_id);
  const thread = workspace.thread(turn.thread);
  if (!thread) return;
  if (!workspace.board(turn.board)) turn.board = thread.active;
  if (event.event === 'session') [turn.number, turn.events] = [event.data.turn, 0];
  if (isCounted(event)) turn.events += 1;
  try {
    act(turn, thread, event);
  } finally {
    const { number, events, board, second } = turn;
    if (number !== null && (isCounted(event) || event.event === 'session')) workspace.changeThread((now) => ({ ...now, acted: { turn: number, events, board, second } }), turn.thread);
  }
}

function act(turn: Turn, thread: Thread, event: ChatEvent) {
  switch (event.event) {
    case 'session':
      // From now on the server has it, so its colour and its name are kept there too.
      api.changeChat(event.data.session_id, { color: thread.color, ...(thread.name ? { name: thread.name } : {}) }).catch(() => undefined);
      return;
    case 'tool_start':
      return change((board) => helpedWith(board, event.data.name), turn.board);
    case 'board':
      return event.data.walk ? onStep(turn, event.data) : onBoard(turn, thread, event.data);
    case 'play':
      return onPlay(turn, event.data);
    case 'choices': {
      const kind = workspace.board(turn.board)?.subject.kind;
      const choices = asChoices(event.data, kind === 'puzzles' || kind === 'walk' ? turn.board : undefined);
      return workspace.changeThread((now) => ({ ...now, choices: besideStanding(now.choices, choices) }), turn.thread);
    }
    case 'watch':
      // What was said yes or no to in words is the setting under You as well.
      setAppearance({ speaksUp: event.data.on });
      return workspace.changeThread((now) => ({ ...now, watch: { ...now.watch, asked: event.data.on } }), turn.thread);
    case 'level':
      for (const kind of ['strength', 'player', 'brilliant']) invalidate(kind);
      return;
    case 'lesson':
      invalidate('lessons');
      putBeside(turn, lessonBoard(newId(), event.data.lesson));
      return;
    case 'puzzle_set':
      invalidate('sets');
      putBeside(turn, setBoard(newId(), event.data.set.id, event.data.set.title));
      return;
    case 'done':
      return onDone(turn);
    default:
  }
}

/** The question asked last, and the words of its answer. */
function lastWords({ chat: { items } }: Thread): { readonly asked: string; readonly says: string } {
  const at = items.findLastIndex((item) => item.kind === 'user');
  const question = items[at];
  const parts = items.slice(at + 1).flatMap((item) => (item.kind === 'assistant' && item.local === undefined ? item.parts : []));
  return { asked: question?.kind === 'user' ? question.text : '', says: parts.flatMap((part) => (part.kind === 'text' ? [part.text] : [])).join(' ') };
}

function onDone({ thread: id, board: about }: Turn) {
  coachIs('ready');
  const thread = workspace.thread(id);
  if (thread) {
    const { asked, says } = lastWords(thread);
    change((board) => tells(board, says, asked), about);
  }
  // It can have made sets and lessons, saved a note or started an analysis on the way.
  for (const kind of ['sets', 'lesson', 'progress', 'walks', 'path', 'kept']) invalidate(kind);
  resumeJobs();
  // An answer that failed is no answer: the talk says what went wrong when the player comes to it.
  if (isOnShow(id) || !thread || thread.chat.error) return;
  workspace.changeThread((now) => ({ ...now, unread: true }), id);
  showToast('The coach has answered', { action: { label: 'Open', run: () => update((space) => openThread(space, id)) } });
}

/** What the coach has shown on a board in the answer that is being written. */
const isFromAnswer = ({ chat: { items } }: Thread, shown: string): boolean =>
  items.slice(items.findLastIndex((item) => item.kind === 'user') + 1).some((item) => item.kind === 'assistant' && item.parts.some((part) => part.kind === 'board' && part.event.id === shown));

/** Lays a board beside the one the player asked at. The one that has the same on it already is used again. */
function onSecond(turn: Turn, thread: Thread, event: BoardEvent) {
  const fen = event.lead?.fen ?? event.fen;
  // Its line is its own, where the demonstration leaves it: under that lies nothing else to go back to.
  const line = event.kind === 'line' ? lineFrom(event.fen, event.moves, 'coach') : { start: fen, moves: [], cursor: 0 };
  const cursor = Math.min(event.point ?? Infinity, line.moves.length);
  const made = turn.second === null ? null : workspace.board(turn.second);
  const known = made ? null : laidAlready(thread.boards, line);
  const id = made?.id ?? known?.id ?? newId();
  // Two boards that are to be compared are seen from the same side. The coach's own word for it is often only whose move it is.
  const { side, orientation } = boardWith(thread.boards.filter((one) => one.id !== id), fen) ?? { side: event.orientation, orientation: event.orientation };
  const base: Board = known
    ? { ...known, trial: null, show: null, line: { ...(known.line.moves.length > line.moves.length ? known.line : line), cursor } }
    : positionBoard(id, fen, { name: laidName(event.caption), side, orientation, line: { ...line, cursor } });
  if (made) change(() => base, id);
  else {
    const first = turn.board;
    const beside = besideWhat(thread, first, id, fen);
    // What this answer has shown on the board before is over with the next thing.
    const isOver = (board: Board) => isShowing(board) || Boolean(board.show?.event && isFromAnswer(thread, board.show.event));
    change((board) => (isOver(board) ? rest(board) : facing(board, line)), first);
    if (beside !== null && beside !== first) change((board) => facing(board, line), beside);
    if (known) {
      change(() => base, id);
      if (thread.active === first) turn.board = id;
    } else putBeside(turn, base);
    turn.second = id;
    // It lies beside the one it is to be seen with, unless the player has gone to another board in the meantime.
    if (turn.board === id && beside !== null) update((space) => layBeside(showBoard(space, beside), id));
  }
  change((board) => showEvent(board, event, plays(id)), id);
}

function onBoard(turn: Turn, thread: Thread, event: BoardEvent) {
  if (event.place === 'second') return onSecond(turn, thread, event);
  const board = workspace.board(turn.board);
  if (board && event.place === 'here' && event.kind === 'position') setAside(board);
  change((board) => (event.place === 'here' ? onOwnBoard(board, event) : null) ?? showEvent(givesAway(board, event), event, plays(turn.board)), turn.board);
}

/** A step of a lesson, which has a board of its own. The words come with the answer; the chapters are read after it. */
function onStep(turn: Turn, event: BoardEvent) {
  const place = event.walk!;
  const id = putBeside(turn, walkBoard(newId(), place));
  const step = (known: Board) => walkOfEvent(event, known.subject.kind === 'walk' ? known.subject.walk : null)!;
  change((board) => walkStep(board, step(board), { plays: plays(id), again: true }), id);
  api.walk(place.id).then(
    (walk) => change((board) => (board.subject.kind === 'walk' && board.subject.walk?.board.id === walk.board.id ? walkStep(board, walk, { plays: false }) : board), id),
    () => undefined,
  );
}

function onPlay(turn: Turn, start_: PlayStart) {
  const asked = workspace.board(turn.board);
  const game = { ...start_, clock: start_.clock && clockOf(start_.clock) };
  if (start_.place === 'here' && asked && isPlaying(asked)) {
    setAside(asked);
    change((board) => gameFrom(board.id, game), asked.id);
  } else putBeside(turn, gameFrom(newId(), game));
}

// ---------- what the player does ----------

const userItem = (board: Board, thread: Thread, set: Partial<UserItem>): UserItem => ({
  kind: 'user',
  id: localId('u'),
  text: '',
  createdAt: new Date().toISOString(),
  board: boardForCoach(board, thread),
  at: board.id,
  about: contextOf(board),
  ...set,
});

/**
 * The question goes out as soon as the words before it are here, so that it stands after them. Words of the player's own are
 * an answer to all that was open, and a button that was `pressed` only to what it was about.
 */
function send(id: string, board: string, user: UserItem, pressed = false) {
  const begin = () => {
    asking.delete(id);
    if (!workspace.thread(id)) return;
    update((space) => {
      const asked = changeThread(space, id, (thread) => ({ ...thread, chat: settled(thread.chat), choices: pressed ? standing(thread.choices) : null, unread: false, asked: thread.asked ?? (user.text || null) }));
      return touch(asked, id, Date.now());
    });
    start(id, board, user);
  };
  const thread = workspace.thread(id)!;
  if (thread.words === 'here') return begin();
  asking.add(id);
  void readWords(id).then(begin);
}

const isBusy = (thread: Thread) => thread.chat.turn.status !== 'idle' || turnOn(thread.id) !== null || asking.has(thread.id);

/** Asks about a board of a thread, wherever the player goes afterwards. False while another question is on its way or being answered. */
export function askIn(id: string, text: string, pressed = false): boolean {
  const thread = workspace.thread(id);
  const words = text.trim();
  if (!thread || !words || isBusy(thread)) return false;
  const board = boardOf(thread);
  workspace.changeThread((now) => ({ ...now, draft: '' }), id);
  send(id, board.id, userItem(board, thread, { text: words }), pressed);
  if (board.drawn) change((now) => ({ ...now, drawn: now.drawn && { ...now.drawn, asked: true } }), board.id);
  return true;
}

/** What is in the box goes out when the coach has finished. */
export const askLater = (id: string) => workspace.changeThread((thread) => ({ ...thread, later: true }), id);

/** Sends what was written while the coach was answering. After an answer that failed it stays in the box. */
function sendLater(id: string): boolean {
  const thread = workspace.thread(id);
  if (!thread?.later || isBusy(thread)) return false;
  workspace.changeThread((now) => ({ ...now, later: false }), id);
  return thread.chat.error === null && askIn(id, thread.draft);
}

/** Tells the coach the move that was played for it to judge. False when that has to wait, or when no move is there. */
export function answerCoach(boardId: string): boolean {
  const board = workspace.board(boardId);
  const thread = workspace.get().threads.find((one) => one.boards.some((it) => it.id === boardId));
  const find = board?.trial?.find;
  const played = board?.trial && triedFirst(board.trial);
  if (!board || !thread || !find || !played) return false;
  if (isBusy(thread)) {
    answered.set(thread.id, boardId);
    return false;
  }
  const { uci, san } = played;
  const user = userItem(board, thread, {
    board: boardForCoach(board, thread, { event_id: find.id, uci, san }),
    answer: { move: moveName(find.fen, san), correct: find.answers.some((answer) => answer.uci === uci) },
  });
  send(thread.id, boardId, user);
  return true;
}

/** Sends the message of a failed turn again, with the board as it was and about the one it was asked at. */
export function retryIn(id: string) {
  const thread = workspace.thread(id);
  if (!thread || isBusy(thread)) return;
  const { chat } = thread;
  const at = chat.items.findIndex((item) => item.id === chat.error?.retryOf);
  const user = chat.items[at];
  if (user?.kind !== 'user') return;
  // What there was of the answer goes, and the question stands last again.
  const items = chat.items.filter((item, index) => index !== at && !(index === at + 1 && item.kind === 'assistant' && item.local === undefined));
  workspace.changeThread((now) => ({ ...now, chat: { ...chat, items, error: null }, choices: standing(now.choices) }), id);
  start(id, user.at ?? thread.active, user);
}

/** The server is back: what could not be sent goes out now. */
export function sendUnsent() {
  for (const id of [...unsent]) {
    unsent.delete(id);
    if (workspace.thread(id)?.chat.error?.kind === 'unreachable') retryIn(id);
  }
}

export function stopIn(id: string) {
  const turn = turnOn(id);
  const chat = workspace.thread(id)?.chat;
  if (!chat || !canStop(chat.turn, Date.now())) return;
  reduce(id, { type: 'stop_requested' });
  const controller = turn?.controller;
  const end = () => controller?.abort();
  const endAfter = (ms: number) => {
    if (turn) setTimeout(() => turns.has(turn) && turn.controller === controller && end(), ms);
  };
  const stop = (session: string) => {
    api.interrupt(session).catch(end);
    endAfter(STOP_GRACE_MS);
  };
  if (turn?.waits) end();
  else if (chat.sessionId) stop(chat.sessionId);
  else if (turn) {
    // A first question is in no conversation until the server has named one, and can only be stopped there after that.
    void turn.session.then((session) => session !== null && stop(session));
    endAfter(SESSION_MS);
  }
}

/** What the player says about an answer. It stands there at once, and goes again when the server cannot keep it. */
export function hearIn(id: string, turn: number, heard: Heard | null) {
  const chat = workspace.thread(id)?.chat;
  const answer = chat?.items.find((item): item is AssistantItem => item.kind === 'assistant' && item.turn === turn);
  if (!chat?.sessionId || !answer) return;
  reduce(id, { type: 'heard', turn, heard });
  api.hear(chat.sessionId, turn, heard).catch((error) => {
    reduce(id, { type: 'heard', turn, heard: answer.heard ?? null });
    showToast(messageOf(error), { tone: 'error' });
  });
}

// ---------- on the server ----------

/** A name or a colour is the same on every device. The thread remembers that the server has yet to take it, and `readKnown` sends it again. */
export function shareName(id: string) {
  const thread = workspace.thread(id);
  if (!thread?.chat.sessionId) return;
  const { name, color } = thread;
  workspace.changeThread((now) => ({ ...now, unshared: true }), id);
  api.changeChat(thread.chat.sessionId, { name, color }).then(
    // Unless it was given another one in the meantime.
    () => workspace.changeThread((now) => (now.name === name && now.color === color ? { ...now, unshared: false } : now), id),
    () => undefined,
  );
}

/**
 * The name of a conversation that only the server has: its id is the one in the list of threads. It stands there at once,
 * and goes again when the server cannot keep it.
 */
export function renameAway(id: string, name: string | null) {
  const before = workspace.get().known.find((chat) => chat.session_id === id)?.name ?? null;
  const show = (given: string | null) => update((space) => ({ ...space, known: space.known.map((chat) => (chat.session_id === id ? { ...chat, name: given } : chat)) }));
  show(name);
  api.changeChat(id, { name }).catch((error) => {
    show(before);
    showToast(messageOf(error), { tone: 'error' });
  });
}

/** Puts a conversation into the list of those the server has, or takes it out. */
function list(chat: ChatSummary | undefined, there: boolean) {
  if (!chat) return;
  update((space) => {
    const others = space.known.filter((one) => one.session_id !== chat.session_id);
    return { ...space, known: there ? [...others, chat] : others };
  });
}

/** The Undo that is open for what was deleted here last, by its thread or its conversation. */
const undos = new Map<string, { over: boolean }>();

/**
 * Deletes a conversation on the server, once it is known which one it is. `show` takes it out of what is on show here,
 * and puts it back with a word about it when the server could not delete it. What comes back is the Undo: it shows the
 * conversation again at once, and the server brings it back after that, as soon as it has deleted it. `wait` gets that
 * work, for whoever reads the conversation again. When the server cannot bring it back, the conversation goes once more.
 * An Undo is over when the same conversation is deleted again, and when the server no longer had it: then there is
 * nothing to bring back, so the Undo is not offered any longer, and what it showed again goes with a word about it.
 */
function deleteOn(key: string, session: Promise<string | null>, show: (there: boolean) => void, wait: (restored: Promise<void>) => void = () => undefined): () => void {
  const open = { over: false };
  const before = undos.get(key);
  if (before) before.over = true;
  undos.set(key, open);
  let undone = false;
  const fail = (what: string, there: boolean) => (error: unknown) => {
    // What was deleted once more since then is that delete's to show and to tell of.
    if (undos.get(key) !== open) return false;
    show(there);
    showToast(`${what} ${messageOf(error)}`, { tone: 'error' });
    return false;
  };
  show(false);
  const deleted = session
    .then((id) => id !== null && api.deleteChat(id).then(() => true))
    .catch((error: unknown) => {
      if (!(error instanceof ApiError && error.code === 'not_found')) return fail('Not deleted.', true)(error);
      if (undone) fail('Not brought back.', false)(error);
      else if (toastNow()?.action?.run === undo) showToast('Deleted.');
      open.over = true;
      return false;
    });
  const restore = async () => {
    // Only what the server has deleted is brought back, and only after that.
    const [id, was] = await Promise.all([session, deleted]);
    if (id !== null && was && !open.over) await api.restoreChat(id).catch(fail('Not brought back.', false));
  };
  const undo = () => {
    if (open.over) return;
    undone = true;
    wait(restore());
    show(true);
  };
  return undo;
}

/** Deletes a conversation that only the server has: its id is the one in the list of threads. */
export function deleteAway(id: string) {
  const gone = workspace.get().known.find((chat) => chat.session_id === id);
  const undo = deleteOn(id, Promise.resolve(id), (there) => list(gone, there));
  showToast('Deleted.', { action: { label: 'Undo', run: undo } });
}

/**
 * Deletes the words of a thread. `show` closes the thread and opens it again. What comes back is for Undo. A question
 * that the server has not yet put into a conversation is deleted as soon as it has.
 */
export function deleteWords(thread: Thread, show: (there: boolean) => void): () => void {
  const { id, chat } = thread;
  const turn = turnOn(id);
  const gone = workspace.get().known.find((one) => one.session_id === chat.sessionId);
  const session = Promise.resolve(chat.sessionId ?? turn?.session ?? null);
  // What an answer still does is read again if the thread comes back.
  if (chat.sessionId) turn?.controller?.abort();
  else void session.then(() => turn?.controller?.abort());
  const both = (there: boolean) => {
    list(gone, there);
    show(there);
  };
  return deleteOn(id, session, both, (restored) => restoring.set(id, restored.finally(() => restoring.delete(id))));
}

/** A thread that was deleted on another device is brought back here, and its conversation with it. It is read once the server has it again. */
export function restoreWords(id: string, session: string) {
  const restored = api.restoreChat(session).then(
    () => undefined,
    (error: unknown) => showToast(`Its conversation was not brought back. ${messageOf(error)}`, { tone: 'error' }),
  );
  restoring.set(id, restored.finally(() => restoring.delete(id)));
}

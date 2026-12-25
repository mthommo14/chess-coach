// The words of a conversation. The server keeps them, so they are read from there; beside them stands what only this
// browser knows: the steps of a lesson, a move played in it, a remark of the coach that watches, and a question that has
// not arrived. Each of those says how many of the server's questions it comes after. Pure.
import type { ApiChoices, ChatEvent, ChatTurn, Walk } from '@/api/types';
import { chatReducer, CLOSED_MESSAGE, INITIAL_CHAT_STATE, type AssistantItem, type ChatState, type TranscriptItem, type TurnError, type UserItem } from '@/features/chat/chatReducer';

import { moveName } from './line';
import type { Choices, Thread } from './model';

/** What is kept here of one conversation. The words from the server are not part of it. */
const MOST_SAID = 60;
/** The words have not been read yet, so what is said now comes after all of them. */
const AFTER_ALL = Number.MAX_SAFE_INTEGER;
/** Kept by the version before, which kept the answers beside the questions: both go when the server has them. */
export const FROM_BEFORE = -1;
/** The clocks of two computers are not quite the same. */
const CLOCKS_MS = 60_000;
/** What the coach says of an answer that the server lost, for example because it was stopped in the middle of it. */
export const LOST_MESSAGE = 'I lost my answer before it was whole. Ask me again.';
const LOST: ChatEvent = { event: 'error', data: { code: 'internal', message: LOST_MESSAGE } };

const isLocal = (item: TranscriptItem): boolean => item.local !== undefined;

/** How many questions of the conversation the server has. */
export const askedOf = (chat: ChatState): number => chat.items.filter((item) => item.kind === 'user' && !isLocal(item)).length;

/** Adds what was said without asking the server, or puts it right when it is there already. */
export function say({ chat, words }: Pick<Thread, 'chat' | 'words'>, items: readonly TranscriptItem[]): ChatState {
  const local = words === 'here' || chat.sessionId === null ? askedOf(chat) : AFTER_ALL;
  const before = new Map(chat.items.map((item) => [item.id, item.local]));
  return chatReducer(chat, { type: 'said', items: items.map((item) => ({ ...item, local: before.get(item.id) ?? local })) });
}

/** What the app itself says, in the coach's words. */
export const sayWords = (id: string, text: string, now: string): AssistantItem => ({ kind: 'assistant', id, createdAt: now, status: 'done', parts: [{ kind: 'text', id: `${id}:t`, text }] });

const stepIn = (item: TranscriptItem, event: string) => item.kind === 'assistant' && item.parts.some((part) => part.kind === 'board' && part.event.id === event);

/**
 * A step of a lesson, as it is said. One that was said already keeps its place, so that Back and on again say nothing
 * twice; once the player has said or played something since, it is said anew where the talk is. Null when the coach has
 * just said it, in an answer.
 */
export function sayStep(items: readonly TranscriptItem[], { board, says }: Walk, id: string, now: string): AssistantItem | null {
  const at = items.findLastIndex((item) => stepIn(item, board.id));
  const before = items.slice(at + 1).some(({ kind }) => kind === 'user') ? undefined : items[at];
  if (before && !isLocal(before)) return null;
  const item = sayWords(before?.id ?? id, says, now);
  return { ...item, parts: [{ kind: 'board', id: `${item.id}:b`, event: board }, ...(says.trim() ? item.parts : [])] };
}

/** The question that is being answered, or whose answer never came whole. */
export function pendingOf(chat: ChatState): UserItem | null {
  const id = chat.error?.retryOf;
  const last = chat.items.findLast((item): item is UserItem => item.kind === 'user' && !isLocal(item));
  if (chat.turn.status !== 'idle') return last ?? null;
  return last && last.id === id ? last : null;
}

/** Before something else is asked: a question that never arrived is only known here. */
export function settled(chat: ChatState): ChatState {
  const last = chat.items.at(-1);
  if (chat.turn.status !== 'idle' || last?.kind !== 'user' || isLocal(last)) return chat;
  const local = askedOf(chat) - 1;
  return { ...chat, items: [...chat.items.slice(0, -1), { ...last, local }], error: null };
}

/** What this browser keeps of a conversation, with the question whose answer has not come whole. */
export function keptItems(chat: ChatState): readonly TranscriptItem[] {
  const pending = pendingOf(chat);
  const before = pending ? askedOf(chat) - 1 : 0;
  const items = chat.items.flatMap((item) => (item === pending ? [{ ...item, local: before }] : isLocal(item) ? [item] : []));
  return items.length > MOST_SAID ? items.slice(-MOST_SAID) : items;
}

/** What was said in two places, each at the question it came after and in the order in which it was said. */
export function withItems(items: readonly TranscriptItem[], more: readonly TranscriptItem[]): readonly TranscriptItem[] {
  const all = [...items];
  let at = 0;
  for (const item of more) {
    const known = all.findIndex((one) => one.id === item.id);
    if (known === -1) {
      while (at < all.length && all[at]!.createdAt <= item.createdAt && !more.some((one) => one.id === all[at]!.id)) at += 1;
      all.splice(at, 0, item);
    } else at = known;
    at += 1;
  }
  return all.sort((a, b) => (a.local ?? 0) - (b.local ?? 0));
}

// ---------- from the server ----------

const sameAnswer = (a: UserItem['board'], b: ChatTurn['board']) => (a?.answer?.event_id ?? null) === (b?.answer?.event_id ?? null);

/** A question that is kept here and that the server turns out to have goes away here, with its answer. */
function onlyHere(items: readonly TranscriptItem[], turns: readonly ChatTurn[]): TranscriptItem[] {
  const free = [...turns];
  const out: TranscriptItem[] = [];
  let known = false;
  for (const item of items) {
    if (item.kind === 'user') {
      const at = item.answer && item.text === '' && !item.board ? -1 : free.findIndex((turn) => turn.message === item.text && sameAnswer(item.board, turn.board) && Date.parse(turn.created_at) > Date.parse(item.createdAt) - CLOCKS_MS);
      known = at !== -1;
      if (known) free.splice(0, at + 1);
    }
    // What the app itself said after an answer is not part of the answer.
    if (!known || (item.kind !== 'user' && item.local !== FROM_BEFORE)) out.push(item);
  }
  return out;
}

/** The turns to show. One that failed and was asked again is there once. */
const shown = (turns: readonly ChatTurn[]) => turns.filter((turn, index) => turn.status !== 'failed' || turns[index + 1]?.message !== turn.message);

function answerOf(turn: ChatTurn, turns: readonly ChatTurn[]): UserItem['answer'] {
  const answer = turn.board?.answer;
  if (!answer) return null;
  const asked = turns.flatMap((one) => one.events).find((event) => event.event === 'board' && event.data.id === answer.event_id);
  if (asked?.event !== 'board') return { move: answer.san, correct: false };
  return { move: moveName(asked.data.fen, answer.san), correct: asked.data.answers.some((one) => one.uci === answer.uci) };
}

function addTurn(state: ChatState, turn: ChatTurn, id: string, turns: readonly ChatTurn[], at?: UserItem['at']): ChatState {
  const user: UserItem = { kind: 'user', id, text: turn.message, createdAt: turn.created_at, board: turn.board, at, answer: answerOf(turn, turns) };
  let next = chatReducer(state, { type: 'turn_started', user, assistantId: `${id}:a`, now: turn.created_at });
  next = chatReducer(next, { type: 'event', event: { event: 'session', data: { session_id: state.sessionId!, turn: turn.id } }, partId: id });
  next = chatReducer(next, { type: 'heard', turn: turn.id, heard: turn.heard });
  if (turn.status === 'running') return next;
  if (turn.status === 'stopped') next = chatReducer(next, { type: 'stop_requested' });
  // An answer that failed without a word about it was lost by the server, which no reading again brings back.
  const events: ChatEvent[] = [...turn.events, turn.status === 'failed' ? LOST : { event: 'done', data: {} }];
  for (const [index, event] of events.entries()) next = chatReducer(next, { type: 'event', event, partId: `${id}:${index}` });
  return chatReducer(next, { type: 'stream_closed_early' });
}

/**
 * The conversation as the server has it, with what only this browser knows at its place. `cut` is the question whose
 * answer was not seen to its end: when the server never got it, it can be sent again. When the server has it, it can have
 * failed there, so it keeps the board that it was asked at.
 */
export function wordsFrom(session: string, turns: readonly ChatTurn[], kept: readonly TranscriptItem[], cut: string | null, error: TurnError | null = null): ChatState {
  const asked = kept.find((item): item is UserItem => item.kind === 'user' && item.id === cut);
  const atOf = (turn: ChatTurn) => (turn === turns.at(-1) && turn.message === asked?.text ? asked.at : undefined);
  const whole = shown(turns).reduce<ChatState>((state, turn, index) => addTurn(state, turn, `${session}:${index}`, turns, atOf(turn)), { ...INITIAL_CHAT_STATE, sessionId: session });
  return together(whole, onlyHere(kept, turns), cut, error);
}

/** Puts what only this browser knows into a conversation. `error` is why the question that is cut has no answer, when that is known. */
export function together(whole: ChatState, kept: readonly TranscriptItem[], cut: string | null, error: TurnError | null = null): ChatState {
  const items: TranscriptItem[] = [];
  const rest = [...kept];
  const upTo = (asked: number) => {
    while (rest.length > 0 && rest[0]!.local! <= asked) items.push(rest.shift()!);
  };
  let asked = 0;
  for (const item of whole.items) {
    if (item.kind === 'user') upTo(asked++);
    items.push(item);
  }
  // The question that never arrived stands last, and is the server's again as soon as it is sent.
  const unsent = whole.turn.status === 'idle' ? kept.find((item): item is UserItem => item.kind === 'user' && item.id === cut) : undefined;
  items.push(...rest.map((item) => ({ ...item, local: Math.min(item.local!, asked) })));
  if (!unsent) return { ...whole, items };
  const { local: _, ...question } = unsent;
  return { ...whole, items: [...items.filter((item) => item.id !== cut), question], error: error ?? { kind: 'dropped', message: CLOSED_MESSAGE, retryOf: question.id } };
}

/** The question that waits to be sent stands last again, with its answer still to come. */
export const waitingFor = (chat: ChatState, user: UserItem, { assistantId, startedAt }: { readonly assistantId: string; readonly startedAt: string }): ChatState =>
  chatReducer({ ...chat, items: chat.items.filter((item) => item.id !== user.id) }, { type: 'turn_started', user, assistantId, now: startedAt });

/**
 * The answers to press that belong to the newest words, or null once something was said after them. The server does not
 * know the board of this browser that they are about, so that stays as it was `before`.
 */
export function choicesFrom(turns: readonly ChatTurn[], before: Choices | null = null): Choices | null {
  const event = turns.at(-1)?.events.findLast((one) => one.event === 'choices');
  return event?.event === 'choices' ? asChoices(event.data, before?.at) : null;
}

/** `at` is the board of the puzzle or the lesson that they are about. */
export const asChoices = (choices: ApiChoices, at?: string): Choices => ({
  prompt: choices.prompt,
  options: choices.options.map(({ label, message, open }) => ({ label, message, detail: null, start: null, ...(open ? { open } : {}) })),
  ...(at === undefined ? {} : { at }),
});

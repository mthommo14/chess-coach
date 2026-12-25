// The chat transcript and turn state, driven by the API's server-sent events.
// Pure, so it is unit tested without any UI.

import type { BoardEvent, BoardState, ChatEvent, ErrorCode, Heard, LessonSummary, PuzzleSetSummary } from '@/api/types';

import { failureKind } from './turnError';

export type ToolStatus = 'running' | 'ok' | 'failed' | 'stopped';

export type AssistantPart =
  | { readonly kind: 'text'; readonly id: string; readonly text: string }
  | {
      readonly kind: 'tool';
      readonly id: string;
      readonly toolId: string;
      readonly name: string;
      readonly label: string;
      readonly status: ToolStatus;
      readonly summary: string | null;
    }
  | { readonly kind: 'puzzle_set'; readonly id: string; readonly set: PuzzleSetSummary }
  | { readonly kind: 'lesson'; readonly id: string; readonly lesson: LessonSummary }
  | { readonly kind: 'board'; readonly id: string; readonly event: BoardEvent };

/** His answer to a move the coach asked him to find, played on the board instead of typed. */
export interface BoardAnswerNote {
  /** The move with its number, such as "12...Qxf5". */
  readonly move: string;
  readonly correct: boolean;
}

/** Set on what only this browser knows and the server does not: how many of the server's questions it comes after. */
type Local = number;

export interface UserItem {
  readonly kind: 'user';
  readonly id: string;
  /** Empty for an answer played on the board. */
  readonly text: string;
  readonly createdAt: string;
  /** The board as it was sent with the message, so Retry sends the same one. */
  readonly board?: BoardState | null;
  /** The id of that board, where a conversation has several, so that Retry is about the same one. The server does not know it. */
  readonly at?: string | null;
  /** What was on that board, in a few words. */
  readonly about?: string | null;
  readonly answer?: BoardAnswerNote | null;
  readonly local?: Local;
}

export type AssistantStatus = 'streaming' | 'done' | 'stopped' | 'failed';

export interface AssistantItem {
  readonly kind: 'assistant';
  readonly id: string;
  readonly parts: readonly AssistantPart[];
  readonly createdAt: string;
  readonly status: AssistantStatus;
  /** Set on what the app itself said without being asked: the board it was about. */
  readonly board?: BoardState | null;
  /** The number the server has for the question and this answer. */
  readonly turn?: number;
  /** What the player has said about it. */
  readonly heard?: Heard | null;
  readonly local?: Local;
}

/** A line from the app itself in the transcript, such as a conversation starting over. */
export interface NoticeItem {
  readonly kind: 'notice';
  readonly id: string;
  readonly text: string;
  readonly createdAt: string;
  readonly local?: Local;
}

export type TranscriptItem = UserItem | AssistantItem | NoticeItem;

export type TurnErrorKind = 'failed' | 'signed_out' | 'conflict' | 'unreachable' | 'dropped';

export interface TurnError {
  readonly kind: TurnErrorKind;
  readonly message: string;
  /** The user message to send again on Retry. */
  readonly retryOf: string | null;
}

export interface TurnState {
  readonly status: 'idle' | 'running' | 'stopping';
  readonly startedAt: string | null;
  readonly assistantId: string | null;
}

export interface ChatState {
  readonly sessionId: string | null;
  readonly items: readonly TranscriptItem[];
  readonly turn: TurnState;
  readonly error: TurnError | null;
}

export const IDLE_TURN: TurnState = { status: 'idle', startedAt: null, assistantId: null };

export const INITIAL_CHAT_STATE: ChatState = {
  sessionId: null,
  items: [],
  turn: IDLE_TURN,
  error: null,
};

export const DROPPED_MESSAGE = 'The connection to the coach dropped before the reply finished.';
export const CLOSED_MESSAGE = 'The app closed before this reply finished.';
/**
 * Stop sits where Send was, so the second tap of a double tap on Send would stop the turn it
 * just started. Taps on Stop this soon after sending are ignored.
 */
export const STOP_GUARD_MS = 700;

export function canStop(turn: TurnState, now: number): boolean {
  if (turn.status !== 'running') return false;
  return turn.startedAt === null || now - Date.parse(turn.startedAt) >= STOP_GUARD_MS;
}
export const SESSION_LOST_MESSAGE =
  'The coach no longer has the conversation above, so a new one starts here.';

export type ChatAction =
  | {
      readonly type: 'turn_started';
      readonly user: UserItem;
      readonly assistantId: string;
      readonly now: string;
      /** Set when retrying: the user item is already in the transcript. */
      readonly retry?: boolean;
    }
  | { readonly type: 'event'; readonly event: ChatEvent; readonly partId: string }
  | { readonly type: 'stop_requested' }
  | { readonly type: 'stream_closed_early' }
  | {
      readonly type: 'turn_failed';
      readonly code: ErrorCode;
      readonly message: string;
    }
  /**
   * The backend does not know the saved conversation (`404` for its `session_id`), for example
   * after its state was reset. The turn that hit it is resent as a new conversation.
   */
  | { readonly type: 'session_lost'; readonly noticeId: string; readonly now: string }
  /**
   * What is said outside a turn: a step of a lesson on the board, the move played for it, a remark while the player
   * solves. An item that is there already is put right where it stands.
   */
  | { readonly type: 'said'; readonly items: readonly TranscriptItem[] }
  /** What the player says about an answer, or null when they take it back. */
  | { readonly type: 'heard'; readonly turn: number; readonly heard: Heard | null }
  | { readonly type: 'dismiss_error' }
  | { readonly type: 'new_chat' }
  | { readonly type: 'hydrate'; readonly sessionId: string | null; readonly items: readonly TranscriptItem[] };

function updateAssistant(
  state: ChatState,
  update: (item: AssistantItem) => AssistantItem,
): readonly TranscriptItem[] {
  const id = state.turn.assistantId;
  if (id === null) return state.items;
  return state.items.map((item) => (item.kind === 'assistant' && item.id === id ? update(item) : item));
}

function settleTools(parts: readonly AssistantPart[], status: ToolStatus): readonly AssistantPart[] {
  return parts.map((part) =>
    part.kind === 'tool' && part.status === 'running' ? { ...part, status } : part,
  );
}

function lastUserId(state: ChatState): string | null {
  for (let index = state.items.length - 1; index >= 0; index--) {
    const item = state.items[index]!;
    if (item.kind === 'user') return item.id;
  }
  return null;
}

function failTurn(state: ChatState, kind: TurnErrorKind, message: string): ChatState {
  return {
    ...state,
    items: updateAssistant(state, (item) => ({
      ...item,
      status: 'failed',
      parts: settleTools(item.parts, 'failed'),
    })),
    turn: IDLE_TURN,
    error: { kind, message, retryOf: lastUserId(state) },
  };
}

export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case 'turn_started': {
      const assistant: AssistantItem = {
        kind: 'assistant',
        id: action.assistantId,
        parts: [],
        createdAt: action.now,
        status: 'streaming',
      };
      let items = state.items;
      if (action.retry) {
        // Drop the failed reply (and anything after the retried message) before trying again.
        const index = items.findIndex((item) => item.id === action.user.id);
        items = index === -1 ? [...items, action.user] : items.slice(0, index + 1);
      } else {
        items = [...items, action.user];
      }
      return {
        ...state,
        items: [...items, assistant],
        turn: { status: 'running', startedAt: action.now, assistantId: action.assistantId },
        error: null,
      };
    }

    case 'event':
      return applyEvent(state, action.event, action.partId);

    case 'stop_requested':
      return state.turn.status === 'running'
        ? { ...state, turn: { ...state.turn, status: 'stopping' } }
        : state;

    case 'stream_closed_early':
      if (state.turn.status === 'stopping') return finishTurn(state);
      return state.turn.status === 'idle' ? state : failTurn(state, 'dropped', DROPPED_MESSAGE);

    case 'turn_failed': {
      // The turn never started: remove its empty reply and keep the user's message for Retry.
      const id = state.turn.assistantId;
      const items = state.items.filter((item) => item.id !== id);
      const kind: TurnErrorKind =
        action.code === 'conflict' ? 'conflict' : action.code === 'unavailable' ? 'unreachable' : failureKind(action.code, action.message);
      const next = { ...state, items };
      return { ...next, turn: IDLE_TURN, error: { kind, message: action.message, retryOf: lastUserId(next) } };
    }

    case 'session_lost': {
      // Drop the empty reply and mark where the new conversation begins: before the message being resent.
      const items = state.items.filter((item) => item.id !== state.turn.assistantId);
      const userId = lastUserId({ ...state, items });
      const at = userId === null ? items.length : items.findIndex((item) => item.id === userId);
      const notice: NoticeItem = { kind: 'notice', id: action.noticeId, text: SESSION_LOST_MESSAGE, createdAt: action.now };
      return {
        ...state,
        sessionId: null,
        // Nothing is lost where the message is the first one, or the first of the new conversation.
        items: at === 0 || items[at - 1]!.kind === 'notice' ? items : [...items.slice(0, at), notice, ...items.slice(at)],
        turn: IDLE_TURN,
        error: null,
      };
    }

    case 'said': {
      const known = new Map(action.items.map((item) => [item.id, item]));
      const items = state.items.map((item) => known.get(item.id) ?? item);
      const added = action.items.filter((item) => !state.items.some((one) => one.id === item.id));
      // An answer that is still being written keeps the last place.
      const end = items.at(-1);
      const writing = end !== undefined && end.id === state.turn.assistantId;
      return { ...state, items: writing ? [...items.slice(0, -1), ...added, end] : [...items, ...added] };
    }

    case 'heard':
      return { ...state, items: state.items.map((item) => (item.kind === 'assistant' && item.turn === action.turn ? { ...item, heard: action.heard } : item)) };

    case 'dismiss_error':
      return { ...state, error: null };

    case 'new_chat':
      return state.turn.status === 'idle' ? INITIAL_CHAT_STATE : state;

    case 'hydrate': {
      // A reply that was streaming when the app closed can never finish now: the backend stops a
      // turn whose app went away. Say so and offer to send the message again, rather than
      // marking it "Stopped" as if the player had stopped it.
      // A message with no reply at all was refused, for example because the sign-in had run out.
      const cut = action.items.some((item) => item.kind === 'assistant' && item.status === 'streaming') || action.items.at(-1)?.kind === 'user';
      const items = action.items.map((item) =>
        item.kind === 'assistant' && item.status === 'streaming'
          ? { ...item, status: 'failed' as const, parts: settleTools(item.parts, 'stopped') }
          : item,
      );
      const next: ChatState = { ...INITIAL_CHAT_STATE, sessionId: action.sessionId, items };
      return cut ? { ...next, error: { kind: 'dropped', message: CLOSED_MESSAGE, retryOf: lastUserId(next) } } : next;
    }
  }
}

function finishTurn(state: ChatState): ChatState {
  const stopped = state.turn.status === 'stopping';
  return {
    ...state,
    items: updateAssistant(state, (item) => ({
      ...item,
      status: item.status === 'streaming' ? (stopped ? 'stopped' : 'done') : item.status,
      parts: settleTools(item.parts, stopped ? 'stopped' : 'failed'),
    })),
    turn: IDLE_TURN,
  };
}

function applyEvent(state: ChatState, event: ChatEvent, partId: string): ChatState {
  if (state.turn.status === 'idle' && event.event !== 'session') return state;
  switch (event.event) {
    case 'session':
      return { ...state, sessionId: event.data.session_id, items: updateAssistant(state, (item) => ({ ...item, turn: event.data.turn })) };

    case 'text_delta':
      return {
        ...state,
        items: updateAssistant(state, (item) => {
          const last = item.parts[item.parts.length - 1];
          if (last?.kind === 'text') {
            return {
              ...item,
              parts: [...item.parts.slice(0, -1), { ...last, text: last.text + event.data.text }],
            };
          }
          return { ...item, parts: [...item.parts, { kind: 'text', id: partId, text: event.data.text }] };
        }),
      };

    case 'tool_start':
      return {
        ...state,
        items: updateAssistant(state, (item) => ({
          ...item,
          parts: [
            ...item.parts,
            {
              kind: 'tool',
              id: partId,
              toolId: event.data.id,
              name: event.data.name,
              label: event.data.label,
              status: 'running',
              summary: null,
            },
          ],
        })),
      };

    case 'tool_end': {
      // A tool call that ends unsuccessfully after Stop was cut off by it; it did not fail.
      const status: ToolStatus = event.data.ok ? 'ok' : state.turn.status === 'stopping' ? 'stopped' : 'failed';
      return {
        ...state,
        items: updateAssistant(state, (item) => ({
          ...item,
          parts: item.parts.map((part) =>
            part.kind === 'tool' && part.toolId === event.data.id ? { ...part, status, summary: event.data.summary } : part,
          ),
        })),
      };
    }

    case 'puzzle_set':
      return {
        ...state,
        items: updateAssistant(state, (item) => ({
          ...item,
          parts: [...item.parts, { kind: 'puzzle_set', id: partId, set: event.data.set }],
        })),
      };

    case 'lesson':
      return {
        ...state,
        items: updateAssistant(state, (item) => ({
          ...item,
          parts: [...item.parts, { kind: 'lesson', id: partId, lesson: event.data.lesson }],
        })),
      };

    case 'board':
      return {
        ...state,
        items: updateAssistant(state, (item) => ({
          ...item,
          parts: [...item.parts, { kind: 'board', id: partId, event: event.data }],
        })),
      };

    case 'error':
      return failTurn(state, failureKind(event.data.code, event.data.message), event.data.message);

    // What these start is beside the words: the board, the answers to press and the player's settings.
    case 'choices':
    case 'play':
    case 'watch':
    case 'level':
      return state;

    case 'done':
      return state.error ? { ...state, turn: IDLE_TURN } : finishTurn(state);
  }
}


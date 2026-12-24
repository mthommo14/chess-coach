import {
  createContext,
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { api, ApiError } from '@/api/client';
import type { BoardEvent, BoardState, Profile } from '@/api/types';
import { haptics } from '@/lib/haptics';
import { localId } from '@/lib/ids';
import { readJson, writeJson } from '@/lib/storage';

import {
  canStop,
  chatReducer,
  INITIAL_CHAT_STATE,
  type BoardAnswerNote,
  type ChatState,
  type TranscriptItem,
  type UserItem,
} from './chatReducer';
import { readItem } from './readItem';
import { runTurn } from './runTurn';
import { shouldTickStreamHaptic, STREAM_HAPTICS_ENABLED, type StreamingMark } from './streamHaptics';

const STORAGE_KEY = 'chess-coach.chat.v1';
const SAVE_DELAY_MS = 400;
/** If the stream has not ended this long after Stop, drop it locally. */
const STOP_GRACE_MS = 5000;

interface StoredChat {
  readonly version: 1;
  readonly sessionId: string | null;
  readonly items: readonly TranscriptItem[];
}

export type Connection = 'checking' | 'ok' | 'unreachable';

interface ChatContextValue {
  readonly state: ChatState;
  readonly hydrated: boolean;
  /** Transcript items restored at launch; only newer items animate in. */
  readonly initialIds: ReadonlySet<string>;
  readonly connection: Connection;
  readonly profile: Profile | null;
  readonly draft: string;
  readonly setDraft: (text: string) => void;
  /** Sends a message with the board and what is on it. Returns false when a turn is already running. */
  readonly send: (text: string, board?: BoardState | null, about?: string | null) => boolean;
  /** Sends his answer to a find-the-move, played on the board. Returns false when a turn is running. */
  readonly sendAnswer: (board: BoardState, note: BoardAnswerNote, about: string | null) => boolean;
  /** Calls `listener` for every board event the coach sends. */
  readonly subscribeBoardEvents: (listener: (event: BoardEvent) => void) => () => void;
  readonly stop: () => void;
  readonly retry: () => void;
  readonly newChat: () => void;
  readonly dismissError: () => void;
  readonly refreshConnection: () => void;
}

const Context = createContext<ChatContextValue | null>(null);

export function ChatProvider({ children }: { readonly children: ReactNode }) {
  const [state, dispatch] = useReducer(chatReducer, INITIAL_CHAT_STATE);
  const [hydrated, setHydrated] = useState(false);
  const [initialIds, setInitialIds] = useState<ReadonlySet<string>>(() => new Set());
  const [connection, setConnection] = useState<Connection>('checking');
  const [profile, setProfile] = useState<Profile | null>(null);
  const [draft, setDraft] = useState('');
  const boardListeners = useRef(new Set<(event: BoardEvent) => void>());

  const stateRef = useRef(state);
  useLayoutEffect(() => {
    stateRef.current = state;
  }, [state]);
  const abortRef = useRef<AbortController | null>(null);
  const profileRef = useRef<Profile | null>(null);
  useLayoutEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  // Restore the transcript and session from the last run.
  useEffect(() => {
    let cancelled = false;
    void readJson<StoredChat>(STORAGE_KEY).then((stored) => {
      if (cancelled) return;
      if (stored?.version === 1 && Array.isArray(stored.items)) {
        const items = stored.items.flatMap((item) => readItem(item) ?? []);
        dispatch({ type: 'hydrate', sessionId: stored.sessionId, items });
        setInitialIds(new Set(items.map((item) => item.id)));
      }
      setHydrated(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Save the transcript shortly after it changes.
  useEffect(() => {
    if (!hydrated) return;
    const timer = setTimeout(() => {
      const stored: StoredChat = { version: 1, sessionId: state.sessionId, items: state.items };
      void writeJson(STORAGE_KEY, stored);
    }, SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [hydrated, state.items, state.sessionId]);

  const loadProfile = useCallback(() => {
    api
      .profile()
      .then((next) => {
        setProfile(next);
        setConnection('ok');
      })
      .catch((error: unknown) => {
        setConnection(error instanceof ApiError && error.code !== 'unavailable' ? 'ok' : 'unreachable');
      });
  }, []);

  const refreshConnection = useCallback(() => {
    setConnection('checking');
    loadProfile();
  }, [loadProfile]);

  // The first check runs at launch, while the connection already reads 'checking'.
  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const startTurn = useCallback(
    (user: UserItem, retry: boolean) => {
      void runTurn(
        {
          sessionId: () => stateRef.current.sessionId,
          dispatch,
          onStart: (controller) => {
            abortRef.current = controller;
          },
          onEvent: (event) => {
            if (event.event === 'board') for (const listener of boardListeners.current) listener(event.data);
          },
          onReach: (reached) => {
            setConnection(reached ? 'ok' : 'unreachable');
            // The backend is back: fetch the profile if the launch check missed it.
            if (reached && profileRef.current === null) loadProfile();
          },
        },
        user,
        retry,
      ).finally(() => {
        abortRef.current = null;
      });
    },
    [loadProfile],
  );

  const send = useCallback(
    (text: string, board?: BoardState | null, about?: string | null) => {
      const trimmed = text.trim();
      if (!trimmed || stateRef.current.turn.status !== 'idle') return false;
      const user: UserItem = {
        kind: 'user',
        id: localId('u'),
        text: trimmed,
        createdAt: new Date().toISOString(),
        board: board ?? null,
        about: about ?? null,
      };
      startTurn(user, false);
      return true;
    },
    [startTurn],
  );

  const sendAnswer = useCallback(
    (board: BoardState, note: BoardAnswerNote, about: string | null) => {
      if (stateRef.current.turn.status !== 'idle') return false;
      const user: UserItem = {
        kind: 'user',
        id: localId('u'),
        text: '',
        createdAt: new Date().toISOString(),
        board,
        about,
        answer: note,
      };
      startTurn(user, false);
      return true;
    },
    [startTurn],
  );

  const subscribeBoardEvents = useCallback((listener: (event: BoardEvent) => void) => {
    boardListeners.current.add(listener);
    return () => {
      boardListeners.current.delete(listener);
    };
  }, []);

  const retry = useCallback(() => {
    const current = stateRef.current;
    const retryOf = current.error?.retryOf;
    if (!retryOf || current.turn.status !== 'idle') return;
    const user = current.items.find((item): item is UserItem => item.kind === 'user' && item.id === retryOf);
    if (user) startTurn(user, true);
  }, [startTurn]);

  const stop = useCallback(() => {
    const current = stateRef.current;
    if (!canStop(current.turn, Date.now())) return;
    dispatch({ type: 'stop_requested' });
    const controller = abortRef.current;
    const sessionId = current.sessionId;
    if (!sessionId) {
      controller?.abort();
      return;
    }
    api.interrupt(sessionId).catch(() => controller?.abort());
    setTimeout(() => {
      if (abortRef.current === controller) controller?.abort();
    }, STOP_GRACE_MS);
  }, []);

  const newChat = useCallback(() => {
    if (stateRef.current.turn.status !== 'idle') return;
    dispatch({ type: 'new_chat' });
    setDraft('');
  }, []);

  const dismissError = useCallback(() => dispatch({ type: 'dismiss_error' }), []);

  useStreamHaptics(state);

  const value = useMemo<ChatContextValue>(
    () => ({
      state,
      hydrated,
      initialIds,
      connection,
      profile,
      draft,
      setDraft,
      send,
      sendAnswer,
      subscribeBoardEvents,
      stop,
      retry,
      newChat,
      dismissError,
      refreshConnection,
    }),
    [state, hydrated, initialIds, connection, profile, draft, send, sendAnswer, subscribeBoardEvents, stop, retry, newChat, dismissError, refreshConnection],
  );

  return <Context value={value}>{children}</Context>;
}

export function useChat(): ChatContextValue {
  const value = use(Context);
  if (!value) throw new Error('useChat must be used inside ChatProvider');
  return value;
}

/** Ticks a selection haptic as a reply streams, following T3's throttle (off by default). */
function useStreamHaptics(state: ChatState) {
  const previous = useRef<StreamingMark | null>(null);
  const lastTickAt = useRef(0);
  useEffect(() => {
    const id = state.turn.assistantId;
    const item = id ? state.items.find((candidate) => candidate.id === id) : undefined;
    const latest: StreamingMark | null =
      item?.kind === 'assistant' && item.status === 'streaming'
        ? {
            id: item.id,
            textLength: item.parts.reduce((sum, part) => sum + (part.kind === 'text' ? part.text.length : 0), 0),
          }
        : null;
    const now = Date.now();
    if (
      shouldTickStreamHaptic({
        enabled: STREAM_HAPTICS_ENABLED,
        previous: previous.current,
        latest,
        lastTickAt: lastTickAt.current,
        now,
      })
    ) {
      lastTickAt.current = now;
      haptics.selection();
    }
    previous.current = latest;
  }, [state.items, state.turn.assistantId]);
}

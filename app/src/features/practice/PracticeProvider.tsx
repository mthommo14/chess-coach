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
import type { BoardEvent, BoardGame, Color } from '@/api/types';
import { useChat } from '@/features/chat/ChatProvider';
import { flushAttempts, submitAttempt } from '@/features/puzzle/attemptQueue';
import { formatLine } from '@/features/puzzle/moveText';
import type { PuzzleAction } from '@/features/puzzle/puzzleMachine';
import { coachSummaryMessage, loadProgress, mergeProgress, saveProgress } from '@/features/puzzle/setProgress';
import { localId } from '@/lib/ids';
import { readJson, writeJson } from '@/lib/storage';

import { aboutBoard, boardForCoach, INITIAL_PRACTICE, practiceReducer, type PracticeAction, type PracticeState } from './practiceModel';

const STORAGE_KEY = 'chess-coach.practice.v1';
const SAVE_DELAY_MS = 300;

export interface SetLoad {
  readonly setId: string;
  readonly status: 'loading' | 'failed';
  readonly message: string | null;
  /** The set no longer exists, so trying again cannot help. */
  readonly missing: boolean;
}

interface PracticeContextValue {
  readonly state: PracticeState;
  readonly hydrated: boolean;
  /** A puzzle set being fetched, or the reason it could not be. */
  readonly setLoad: SetLoad | null;
  /** The coach is answering, so nothing new can be sent yet. */
  readonly chatBusy: boolean;
  readonly dispatch: (action: PracticeAction) => void;
  readonly move: (uci: string) => void;
  readonly puzzle: (action: PuzzleAction) => void;
  readonly openSet: (setId: string, options?: { readonly restart?: boolean }) => void;
  readonly openEvent: (event: BoardEvent) => void;
  /** Starts the free board from a position, keeping a puzzle set that was open to go back to. */
  readonly openPosition: (fen: string, orientation: Color, options?: { readonly id?: string; readonly label?: string; readonly game?: BoardGame }) => void;
  readonly nextPuzzle: () => void;
  readonly openPuzzle: (index: number) => void;
  readonly playAgain: () => void;
  readonly resumeSet: () => void;
  readonly clear: () => void;
  /** Sends a message to the coach with the board as it is now, or without it when the message is not about the board. */
  readonly sendMessage: (text: string, withBoard?: boolean) => boolean;
  /** Sends the finished set's result to the coach. */
  readonly tellCoach: () => boolean;
}

const Context = createContext<PracticeContextValue | null>(null);

/** The board from the last run. Its puzzle set may have got further in another tab since. */
async function readBoard(): Promise<PracticeState | null> {
  const stored = await readJson<PracticeState>(STORAGE_KEY);
  if (stored?.version !== 1 || !stored.activity) return null;
  const { activity, suspended } = stored;
  const session = activity.kind === 'puzzle' ? activity.session : suspended;
  if (!session) return stored;
  const current = { ...session, progress: mergeProgress(await loadProgress(session.set.id), session.progress) };
  return activity.kind === 'puzzle' ? { ...stored, activity: { ...activity, session: current } } : { ...stored, suspended: current };
}

export function PracticeProvider({ children }: { readonly children: ReactNode }) {
  const chat = useChat();
  const [state, dispatch] = useReducer(practiceReducer, INITIAL_PRACTICE);
  const [hydrated, setHydrated] = useState(false);
  const [setLoad, setSetLoad] = useState<SetLoad | null>(null);
  const stateRef = useRef(state);
  useLayoutEffect(() => {
    stateRef.current = state;
  }, [state]);

  // Restore the board from the last run.
  useEffect(() => {
    let cancelled = false;
    void readBoard().then((stored) => {
      if (cancelled) return;
      if (stored) dispatch({ type: 'hydrate', state: stored, now: Date.now() });
      setHydrated(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Save it shortly after it changes.
  useEffect(() => {
    if (!hydrated) return;
    const timer = setTimeout(() => void writeJson(STORAGE_KEY, state), SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [hydrated, state]);

  // Whatever the coach puts on the board replaces what is there.
  const { subscribeBoardEvents } = chat;
  useEffect(
    () => subscribeBoardEvents((event) => dispatch({ type: 'board_event', event, id: localId('act') })),
    [subscribeBoardEvents],
  );

  // A finished puzzle is kept on the device and posted to the backend once.
  const session = state.activity.kind === 'puzzle' ? state.activity.session : state.suspended;
  const pendingAttempt = session?.pendingAttempt ?? null;
  const sessionSetId = session?.set.id ?? null;
  const sessionProgress = session?.progress ?? null;
  useEffect(() => {
    if (!hydrated || !sessionSetId || !sessionProgress) return;
    void saveProgress(sessionSetId, sessionProgress);
  }, [hydrated, sessionSetId, sessionProgress]);
  useEffect(() => {
    if (!hydrated || !pendingAttempt) return;
    dispatch({ type: 'attempt_saved' });
    void submitAttempt(pendingAttempt);
  }, [hydrated, pendingAttempt]);

  // His answer to a find-the-move goes to the coach by itself, as soon as the coach is free.
  const { sendAnswer } = chat;
  const turnIdle = chat.state.turn.status === 'idle';
  const pendingAnswer = state.pendingAnswer;
  useEffect(() => {
    if (!hydrated || !pendingAnswer || !turnIdle) return;
    const current = stateRef.current;
    if (current.activity.kind !== 'find_move') {
      dispatch({ type: 'answer_sent' });
      return;
    }
    const { event, tries } = current.activity;
    const correct = tries[tries.length - 1]?.correct ?? false;
    const sent = sendAnswer(boardForCoach(current, pendingAnswer), {
      move: formatLine(event.fen, [pendingAnswer]),
      correct,
    }, aboutBoard(current));
    if (sent) dispatch({ type: 'answer_sent' });
  }, [hydrated, pendingAnswer, turnIdle, sendAnswer]);

  const openSet = useCallback((setId: string, options?: { readonly restart?: boolean }) => {
    setSetLoad({ setId, status: 'loading', message: null, missing: false });
    void flushAttempts();
    Promise.all([api.puzzleSet(setId), loadProgress(setId)])
      .then(([set, progress]) => {
        dispatch({ type: 'open_set', set, progress, restart: options?.restart ?? false, id: localId('act'), now: Date.now() });
        setSetLoad(null);
      })
      .catch((error: unknown) => {
        setSetLoad({
          setId,
          status: 'failed',
          message: error instanceof ApiError ? error.message : 'The puzzle set could not be loaded.',
          missing: error instanceof ApiError && error.code === 'not_found',
        });
      });
  }, []);

  const { send } = chat;
  const sendMessage = useCallback(
    (text: string, withBoard = true) => {
      const current = stateRef.current;
      const sent = withBoard ? send(text, boardForCoach(current), aboutBoard(current)) : send(text);
      if (sent && withBoard) dispatch({ type: 'mark_seen' });
      return sent;
    },
    [send],
  );

  const tellCoach = useCallback(() => {
    const current = stateRef.current;
    if (current.activity.kind !== 'puzzle') return false;
    const { set, progress } = current.activity.session;
    const sent = send(coachSummaryMessage(set, progress), boardForCoach(current), aboutBoard(current));
    if (sent) dispatch({ type: 'mark_seen' });
    return sent;
  }, [send]);

  const value = useMemo<PracticeContextValue>(
    () => ({
      state,
      hydrated,
      setLoad,
      chatBusy: !turnIdle,
      dispatch,
      move: (uci) => dispatch({ type: 'move', uci, now: Date.now() }),
      puzzle: (action) => dispatch({ type: 'puzzle', action }),
      openSet,
      openEvent: (event) => {
        setSetLoad(null);
        dispatch({ type: 'board_event', event, id: localId('act') });
      },
      openPosition: (fen, orientation, options = {}) => {
        setSetLoad(null);
        dispatch({ type: 'free_position', fen, orientation, id: options.id ?? localId('act'), label: options.label, game: options.game });
      },
      nextPuzzle: () => dispatch({ type: 'next_puzzle', id: localId('act'), now: Date.now() }),
      openPuzzle: (index) => dispatch({ type: 'open_puzzle', index, id: localId('act'), now: Date.now() }),
      playAgain: () => dispatch({ type: 'play_again', id: localId('act'), now: Date.now() }),
      resumeSet: () => dispatch({ type: 'resume_set', id: localId('act'), now: Date.now() }),
      clear: () => {
        setSetLoad(null);
        dispatch({ type: 'clear', id: localId('act') });
      },
      sendMessage,
      tellCoach,
    }),
    [state, hydrated, setLoad, turnIdle, openSet, sendMessage, tellCoach],
  );

  return <Context value={value}>{children}</Context>;
}

export function usePractice(): PracticeContextValue {
  const value = use(Context);
  if (!value) throw new Error('usePractice must be used inside PracticeProvider');
  return value;
}

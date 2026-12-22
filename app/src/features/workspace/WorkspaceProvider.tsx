import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useWindowDimensions } from 'react-native';

import { useChat } from '@/features/chat/ChatProvider';
import { readJson, writeJson } from '@/lib/storage';

import { INITIAL_PANES, layoutFor, paneReducer, type Layout, type Pane, type PaneState } from './paneRules';

const STORAGE_KEY = 'chess-coach.workspace.v1';

interface StoredWorkspace {
  readonly version: 1;
  readonly active: Pane;
  readonly practiceWidth: number | null;
}

interface WorkspaceContextValue {
  readonly layout: Layout;
  readonly panes: PaneState;
  /** Shows a pane; on a wide screen both are already in view. */
  readonly select: (pane: Pane) => void;
  /** The width he dragged the Practice pane to, or null for the default. */
  readonly practiceWidth: number | null;
  readonly setPracticeWidth: (width: number) => void;
}

const Context = createContext<WorkspaceContextValue | null>(null);

/** Which pane is on screen, the dots for what he has not seen, and the divider's position. */
export function WorkspaceProvider({ children }: { readonly children: ReactNode }) {
  const { width } = useWindowDimensions();
  const layout = layoutFor(width);
  const chat = useChat();
  const [panes, dispatch] = useReducer(paneReducer, INITIAL_PANES);
  const [practiceWidth, setPracticeWidthState] = useState<number | null>(null);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void readJson<StoredWorkspace>(STORAGE_KEY).then((stored) => {
      if (cancelled) return;
      if (stored?.version === 1) {
        if (stored.active === 'practice') dispatch({ type: 'select', pane: 'practice' });
        if (typeof stored.practiceWidth === 'number') setPracticeWidthState(stored.practiceWidth);
      }
      setHydrated(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const stored: StoredWorkspace = { version: 1, active: panes.active, practiceWidth };
    void writeJson(STORAGE_KEY, stored);
  }, [hydrated, panes.active, practiceWidth]);

  useEffect(() => {
    dispatch({ type: 'layout', layout });
  }, [layout]);

  // The coach put something on the board.
  const layoutRef = useRef(layout);
  useEffect(() => {
    layoutRef.current = layout;
  }, [layout]);
  const { subscribeBoardEvents } = chat;
  useEffect(
    () => subscribeBoardEvents(() => dispatch({ type: 'board_changed', layout: layoutRef.current })),
    [subscribeBoardEvents],
  );

  // The coach is writing a reply. A transcript restored at launch is not new, so only a reply
  // that is still streaming counts.
  const items = chat.state.items;
  const last = items[items.length - 1];
  const written =
    last?.kind === 'assistant' && last.status === 'streaming'
      ? `${last.id}:${last.parts.reduce((sum, part) => sum + (part.kind === 'text' ? part.text.length : 0), 0)}`
      : null;
  const previous = useRef(written);
  useEffect(() => {
    const before = previous.current;
    previous.current = written;
    if (!written || written === before || written.endsWith(':0')) return;
    dispatch({ type: 'coach_wrote', layout: layoutRef.current });
  }, [written]);

  const select = useCallback((pane: Pane) => dispatch({ type: 'select', pane }), []);
  const setPracticeWidth = useCallback((next: number) => setPracticeWidthState(next), []);

  const value = useMemo<WorkspaceContextValue>(
    () => ({ layout, panes, select, practiceWidth, setPracticeWidth }),
    [layout, panes, select, practiceWidth, setPracticeWidth],
  );
  return <Context value={value}>{children}</Context>;
}

export function useWorkspace(): WorkspaceContextValue {
  const value = use(Context);
  if (!value) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return value;
}

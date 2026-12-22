// The timers that play moves out on the Practice board, and its arrow keys. Shared by the phone's
// Practice pane and the desktop screens; only the one on show passes `visible`.
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { LEAD_IN_DELAY_MS, REPLAY_STEP_MS, REPLY_DELAY_MS, REVEAL_STEP_MS } from '@/features/puzzle/PuzzleParts';

import { replayLine } from './practiceModel';
import type { usePractice } from './PracticeProvider';

const LINE_STEP_MS = 1000;

/** Plays a puzzle's lead-in, the opponent's replies, a shown solution and "Play out" on timers. */
export function usePuzzleClock(practice: ReturnType<typeof usePractice>, visible: boolean) {
  const { state, puzzle: run, dispatch } = practice;
  const session = state.activity.kind === 'puzzle' ? state.activity.session : null;
  const phase = session?.puzzle?.phase;
  const queue = session?.puzzle?.queue;
  useEffect(() => {
    if (!visible || !phase) return undefined;
    if (phase === 'intro') {
      const timer = setTimeout(() => run({ type: 'lead_in_played', now: Date.now() }), LEAD_IN_DELAY_MS);
      return () => clearTimeout(timer);
    }
    if (phase === 'replying' || phase === 'revealing') {
      const timer = setTimeout(() => run({ type: 'auto_move_played', now: Date.now() }), phase === 'replying' ? REPLY_DELAY_MS : REVEAL_STEP_MS);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [visible, phase, queue, run]);

  const replay = session?.replay ?? null;
  const replayTotal = session ? replayLine(session).length : 0;
  useEffect(() => {
    if (!visible || replay === null || replay >= replayTotal) return undefined;
    const timer = setTimeout(() => dispatch({ type: 'replay_step' }), replay === 0 ? 400 : REPLAY_STEP_MS);
    return () => clearTimeout(timer);
  }, [visible, replay, replayTotal, dispatch]);
}

/** Steps through a coach's line, one move a second, while the pane is on screen. */
export function useLineAutoplay(practice: ReturnType<typeof usePractice>, visible: boolean) {
  const { state, dispatch } = practice;
  const { autoplay, cursor } = state;
  useEffect(() => {
    if (!visible || !autoplay) return undefined;
    const timer = setTimeout(() => dispatch({ type: 'autoplay_step' }), cursor === 0 ? 700 : LINE_STEP_MS);
    return () => clearTimeout(timer);
  }, [visible, autoplay, cursor, dispatch]);
}

/** On a computer, the left and right arrow keys step through the moves, as on chess sites. */
export function useArrowKeys(practice: ReturnType<typeof usePractice>, visible: boolean) {
  const { dispatch } = practice;
  useEffect(() => {
    if (Platform.OS !== 'web' || !visible || typeof document === 'undefined') return undefined;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (event.key === 'ArrowLeft') dispatch({ type: 'step', delta: -1 });
      else if (event.key === 'ArrowRight') dispatch({ type: 'step', delta: 1 });
      else return;
      event.preventDefault();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [visible, dispatch]);
}

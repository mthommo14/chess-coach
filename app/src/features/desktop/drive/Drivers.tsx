// What happens on the board on show without a press: Stockfish looks at it, a demonstration plays on, a puzzle and a
// lesson answer, and the opponent moves. Each is one effect over the store, and only the active board has any.
import { useEffect, useRef } from 'react';

import { flushAttempts, submitAttempt } from '@/features/puzzle/attemptQueue';
import { loadProgress, saveProgress } from '@/features/puzzle/setProgress';

import { drillTurn } from '../drill';
import { engine, STEP_DEPTH, useEngine } from '../engine/engine';
import { levelOf } from '../engine/levels';
import { openingLine } from '../lessonModel';
import { invalidate } from '../resource';
import { holdFor, pauseShow, playNext, scoreStep } from '../store/layers';
import { isOver } from '../store/line';
import { engineMove, owesMove, playFen } from '../store/play';
import { actOnPuzzle, attemptSaved, drillAnswer, drillOf, gameLoaded, lessonLoaded, sessionOf, setLoaded } from '../store/subjects';
import { useTab, workspace } from '../store/workspace';
import { changeDrill } from './actions';
import { useLesson, useReview, useSet, useStrength } from './data';
import { looksFor } from './evaluation';

export function Drivers() {
  useLoading();
  useLooking();
  usePlayback();
  usePuzzle();
  useDrill();
  useOpponent();
  return null;
}

// ---------- what a board opens with ----------

function useLoading() {
  const tab = useTab();
  const { subject } = tab;
  const review = useReview(tab).data;
  const lesson = useLesson(tab).data;
  const set = useSet(tab).data;
  const gameWaits = subject.kind === 'game' && !subject.ready;
  const lessonWaits = subject.kind === 'lesson' && subject.branch === null;
  const setWaits = subject.kind === 'puzzles' && subject.session === null;

  useEffect(() => {
    if (gameWaits && review) workspace.change((now) => gameLoaded(now, review), tab.id);
  }, [gameWaits, review, tab.id]);
  useEffect(() => {
    if (lessonWaits && lesson?.lines.length) workspace.change((now) => lessonLoaded(now, lesson, openingLine(lesson)), tab.id);
  }, [lessonWaits, lesson, tab.id]);
  useEffect(() => {
    if (!setWaits || !set) return;
    void loadProgress(set.id).then((progress) => workspace.change((now) => setLoaded(now, set, progress, Date.now()), tab.id));
  }, [setWaits, set, tab.id]);
}

// ---------- Stockfish ----------

function useLooking() {
  const tab = useTab();
  const review = useReview(tab).data;
  const looks = looksFor(tab, review);
  const asked = JSON.stringify(looks);
  useEffect(() => engine.look(JSON.parse(asked)), [asked]);

  // Each move of a line that is being shown keeps the score it was given first.
  const { found } = useEngine();
  const { show } = tab;
  useEffect(() => {
    if (!show) return;
    for (const { fen } of looks) {
      const analysis = found.get(`1 ${fen}`);
      if (analysis && analysis.finished >= STEP_DEPTH && analysis.lines[0]) {
        const { cp } = analysis.lines[0];
        workspace.change((now) => scoreStep(now, fen, cp));
      }
    }
  });

  useEffect(() => {
    // Nothing plays or thinks while nobody is looking.
    const watch = () => {
      const hidden = document.visibilityState === 'hidden';
      engine.rest(hidden);
      if (hidden) workspace.change(pauseShow);
    };
    watch();
    document.addEventListener('visibilitychange', watch);
    return () => document.removeEventListener('visibilitychange', watch);
  }, []);
}

/** How long a step waits for its score, over the time it is shown anyway. */
const SCORE_WAIT_MS = 1500;

function usePlayback() {
  const { show } = useTab();
  const since = useRef({ step: '', at: 0 });
  const next = show?.steps[show.at];
  const unscored = next !== undefined && next.cp === null && show!.at < show!.until && !isOver(next.fen);
  const playing = show?.playing ?? false;
  const step = show && playing ? `${show.start} ${show.title} ${show.at}` : '';
  const hold = show ? holdFor(show) + (unscored ? SCORE_WAIT_MS : 0) : 0;
  useEffect(() => {
    if (since.current.step !== step) since.current = { step, at: performance.now() };
    if (!step) return undefined;
    const timer = setTimeout(() => workspace.change(playNext), Math.max(0, since.current.at + hold - performance.now()));
    return () => clearTimeout(timer);
  }, [step, hold]);
}

const REPLY_LEAST_MS = 450;

function useOpponent() {
  const tab = useTab();
  const strength = useStrength();
  const level = levelOf(tab.opponent, strength.data);
  // Near the player's level has to be known before the first move is made at it.
  const known = tab.opponent !== 'near' || !strength.loading || strength.data !== null;
  const { status } = useEngine();
  const fen = owesMove(tab) && known && status !== 'failed' ? playFen(tab) : null;
  useEffect(() => {
    if (fen === null) return undefined;
    const asked = performance.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    // An answer in the same instant reads as one move, not two.
    const cancel = engine.play(fen, level, (uci) => {
      timer = setTimeout(() => workspace.change((now) => engineMove(now, fen, uci), tab.id), Math.max(0, asked + REPLY_LEAST_MS - performance.now()));
    });
    return () => {
      cancel();
      clearTimeout(timer);
    };
  }, [fen, level, tab.id]);
}

// ---------- a puzzle ----------

const PUZZLE_MS = { intro: 500, replying: 400, revealing: 800 } as const;

function usePuzzle() {
  const tab = useTab();
  const session = sessionOf(tab);
  const puzzle = session?.puzzle;
  const busy = tab.show !== null || tab.trial !== null;
  const phase = puzzle?.phase;
  const wait = phase === 'intro' || phase === 'replying' || phase === 'revealing' ? PUZZLE_MS[phase] : null;
  const ply = puzzle?.played.length;
  useEffect(() => {
    if (wait === null || busy) return undefined;
    const type = phase === 'intro' ? 'lead_in_played' : 'auto_move_played';
    const timer = setTimeout(() => workspace.change((now) => actOnPuzzle(now, { type, now: Date.now() }), tab.id), wait);
    return () => clearTimeout(timer);
  }, [wait, phase, ply, busy, tab.id]);

  // Results are kept in this browser first and sent when the server can be reached.
  const progress = session?.progress;
  const setId = session?.set.id;
  useEffect(() => {
    if (setId && progress) void saveProgress(setId, progress);
  }, [setId, progress]);
  const attempt = session?.pendingAttempt ?? null;
  useEffect(() => {
    if (!attempt) return;
    void submitAttempt(attempt).then(() => invalidate('sets'));
    workspace.change(attemptSaved, tab.id);
  }, [attempt, tab.id]);
  useEffect(() => {
    const flush = () => void flushAttempts();
    flush();
    window.addEventListener('online', flush);
    return () => window.removeEventListener('online', flush);
  }, []);
}

// ---------- a lesson's drill ----------

const DRILL_MS = 450;

function useDrill() {
  const tab = useTab();
  const drill = drillOf(tab);
  const theirs = drill !== null && drillTurn(drill) === 'opponent' && !tab.show && !tab.trial;
  const at = drill?.at;
  useEffect(() => {
    if (!theirs) return undefined;
    const timer = setTimeout(() => changeDrill(drillAnswer, tab.id), DRILL_MS);
    return () => clearTimeout(timer);
  }, [theirs, at, tab.id]);
}

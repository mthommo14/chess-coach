// What happens without a press: Stockfish looks at the board on show, a demonstration and a lesson play on, a puzzle and
// a drill answer, the opponent moves, and what belongs to a board or a thread is read from the server. Each is one effect
// over the store. Only what lies on the table plays or thinks, and nothing does while the page is hidden.
import { useEffect, useRef, useState } from 'react';

import { onServerBack } from '@/api/server';
import type { Strength } from '@/api/types';
import { flushAttempts, onFull, onGone, submitAttempt } from '@/features/puzzle/attemptQueue';
import { isFinished } from '@/features/puzzle/puzzleMachine';
import { loadProgress, saveProgress } from '@/features/puzzle/setProgress';
import { formatDay } from '@/lib/time';

import { followAhead } from '../ahead';
import { useAppearance } from '../appearance';
import { firstWarn, useWarned, usePlaying } from '../board/play/playing';
import { readAll, readKnown, readWords, sendUnsent } from '../coach/turns';
import { useWatching } from '../coach/watching';
import { drillTurn } from '../drill';
import { engine, STEP_DEPTH, useEngine } from '../engine/engine';
import { stepOf } from '../engine/steps';
import { resumeJobs } from '../jobs';
import { openingLine } from '../lessonModel';
import { invalidate, readFailed, reload } from '../resource';
import { todayTried } from './today';
import { goingOf, goOnOne } from '../store/going';
import { pauseShow, scoreStep } from '../store/layers';
import { onReturn } from '../store/hands';
import { hold } from '../store/line';
import type { Board } from '../store/model';
import { usePick } from '../store/pick';
import { engineMove, owesMove, playFen } from '../store/play';
import { goneOn } from '../store/standing';
import { actOnPuzzle, attemptSaved, drillAnswer, drillOf, gameLoaded, lessonLoaded, morePuzzles, sessionOf, setLoaded, setOf, wantsMore } from '../store/subjects';
import { isLooking } from '../store/threads';
import { waitingOf } from '../store/waiting';
import { OnBoard, useBoard, useThread, useWorkspace, workspace } from '../store/workspace';
import { showToast } from '../toast';
import { changeDrill } from './actions';
import { useAiFollowing } from './aiGames';
import { carryOn, comeIn } from './carry';
import { moreKey, readAhead, useLesson, useMorePuzzles, useReview, useSet, useSteps, useStrength, useWalk } from './data';
import { looksFor } from './evaluation';
import { useServerWatch } from './serverWatch';
import { waitFor } from './results';
import { giveNumbers, isUnnumbered, isWeighing, weigh } from './weigh';
import { beginWaiting } from './waiting';
import { withoutWalk } from '../store/walk';
import { goWalk, showWalk } from './walks';

const { change } = workspace;

/** `beside` is the id of the board that lies beside the one on show. */
export function Drivers({ beside }: { readonly beside: string | null }) {
  const board = useBoard();
  useLooking(board, usePick(() => (beside === null ? null : workspace.board(beside))));
  // Near the player's level has to be known before the first move is made at it.
  const level = useLevel();
  useWatching();
  useAiFollowing();
  useServerWatch();
  useWords();
  useFull();
  useCounted();
  useComingBack();
  useEffect(() => carryOn(), []);
  useEffect(() => followAhead(readAhead), []);
  return [board.id, beside].map((id) => id && <OnBoard key={id} value={id}><OneBoard level={level} goes={id === board.id} /></OnBoard>);
}

/** What happens on one board of the table. What plays on by itself only `goes` on the board on show, but a move is answered on either. */
function OneBoard({ level, goes }: { readonly level: Level; readonly goes: boolean }) {
  const board = useBoard();
  useLoading(board);
  useGoing(board, goes);
  useBeginning(board);
  usePuzzle(board);
  useWeighing(board);
  useNextOne(board);
  useDrill(board);
  useOpponent(board, level);
  usePlaying(board);
  return null;
}

// ---------- what a board opens with ----------

function useLoading(board: Board) {
  const { id, subject } = board;
  const review = useReview(board).data;
  const lesson = useLesson(board).data;
  const set = useSet(board).data;
  const setWaits = setOf(board)?.session === null;
  const { data: walk, missing: walkGone } = useWalk(board);
  const walkWaits = subject.kind === 'walk' && subject.walk === null;
  // A page puts the moves of a game on its board itself, at the move that it speaks of.
  const looking = usePick(isLooking);

  useEffect(() => {
    if (review && !looking) change((now) => gameLoaded(now, review), id);
  }, [review, id, looking]);
  useEffect(() => {
    if (lesson?.lines.length) change((now) => lessonLoaded(now, lesson, openingLine(lesson)), id);
  }, [lesson, id]);
  useEffect(() => {
    if (setWaits && set) void loadProgress(set.id).then((progress) => change((now) => setLoaded(now, set, progress, Date.now()), id));
  }, [setWaits, set, id]);
  useEffect(() => {
    if (walkWaits && walk) showWalk(id, walk);
  }, [walkWaits, walk, id]);
  useEffect(() => {
    if (walkGone) change(withoutWalk, id);
  }, [walkGone, id]);
}

// ---------- Stockfish ----------

/** At the two positions on the table first, and then at what is around each. */
function useLooking(board: Board, beside: Board | null) {
  const look = useAppearance();
  const { data: review } = useReview(board);
  const { data: other } = useReview(beside ?? board);
  const looks = looksFor([{ board, review }, ...(beside ? [{ board: beside, review: other }] : [])], look);
  const asked = JSON.stringify(looks);
  useEffect(() => engine.look(JSON.parse(asked)), [asked]);

  // Each move of a line that is being shown keeps the score it was given first.
  const { found } = useEngine();
  const { show } = board;
  useEffect(() => {
    if (!show) return;
    for (const { fen } of looks) {
      const analysis = found.get(`1 ${fen}`);
      if (analysis && analysis.finished >= STEP_DEPTH && analysis.lines[0]) {
        const { cp } = analysis.lines[0];
        change((now) => scoreStep(now, fen, cp));
      }
    }
  });
}

const REPLY_LEAST_MS = 450;
/** So long the page waits to hear which step is nearest the player's own level. */
const LEVEL_WAIT_MS = 3000;

type Level = { readonly level: Strength['level'] | null } | null;

/** The player's level, or no level at all when it does not come in time. */
function useLevel(): Level {
  const { data, error } = useStrength();
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (data) return undefined;
    const timer = setTimeout(() => setLate(true), LEVEL_WAIT_MS);
    return () => clearTimeout(timer);
  }, [data]);
  return data ?? (late || error ? { level: null } : null);
}

function useOpponent(board: Board, level: Level) {
  // They are read before a game begins, so that one goes on when the server does not.
  const steps = useSteps().data;
  const step = board.opponent === null ? null : stepOf(board.opponent, steps, level);
  const { status } = useEngine();
  const fen = owesMove(board) && step && status !== 'failed' ? playFen(board) : null;
  const last = board.line.moves.at(-1)?.uci.slice(2, 4) ?? null;
  const warned = useWarned(board);
  const { id } = board;
  useEffect(() => {
    if (fen === null || !step) return undefined;
    const asked = performance.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const answer = () =>
      engine.play({ fen, last, step }, (uci) => {
        // An answer in the same instant reads as one move, not two.
        timer = setTimeout(() => change((now) => engineMove(now, fen, uci, step.step, Date.now()), id), Math.max(0, asked + REPLY_LEAST_MS - performance.now()));
      });
    const cancel = firstWarn(warned, fen, id, answer);
    return () => {
      cancel();
      clearTimeout(timer);
    };
  }, [fen, last, step, warned, id]);
}

// ---------- what goes on by itself ----------

function useGoing(board: Board, goes: boolean) {
  const { pace } = useAppearance();
  const going = goes ? goingOf(board, pace) : null;
  const { id } = board;
  const [at, ms, does] = going ? [`${id} ${going.at}`, going.ms, going.does] : ['', 0, null];
  const since = useRef({ step: '', at: 0 });
  useEffect(() => {
    if (since.current.step !== at) since.current = { step: at, at: performance.now() };
    if (does === null) return undefined;
    const next = () => (does === 'move' ? change(goOnOne, id) : void goWalk(id, { to: 'next' }, true));
    const timer = setTimeout(next, Math.max(0, since.current.at + ms - performance.now()));
    return () => clearTimeout(timer);
  }, [at, ms, does, id]);
}

/** A puzzle that stood on a page of the library is in a thread now, so the set that begins with it is made. */
function useBeginning(board: Board) {
  const looking = isLooking(useWorkspace());
  const waits = waitingOf(board);
  const due = waits !== null && !waits.failed && !looking;
  const { id } = board;
  useEffect(() => {
    if (due) void beginWaiting(id);
  }, [due, id]);
}

/** A bad move stands long enough for its mark and the answer to it to be seen. */
const PUZZLE_MS = { intro: 500, replying: 400, revealing: 800, refuted: 1100 } as const;
const PUZZLE_DOES = { intro: 'lead_in_played', replying: 'auto_move_played', revealing: 'auto_move_played', refuted: 'taken_back' } as const;

function usePuzzle(board: Board) {
  const { id } = board;
  const session = sessionOf(board);
  const puzzle = session?.puzzle;
  const busy = board.show !== null || board.trial !== null;
  const phase = puzzle?.phase;
  const goes = phase === 'intro' || phase === 'replying' || phase === 'revealing' || phase === 'refuted' ? phase : null;
  const ply = puzzle?.played.length;
  useEffect(() => {
    if (goes === null || busy) return undefined;
    const timer = setTimeout(() => change((now) => actOnPuzzle(now, { type: PUZZLE_DOES[goes], now: Date.now() }), id), PUZZLE_MS[goes]);
    return () => clearTimeout(timer);
  }, [goes, ply, busy, id]);

  // What the coach offered was about the puzzle as it stood. "Why does it work?" would give the next one away.
  const stands = puzzle ? `${puzzle.puzzle.id} ${isFinished(puzzle)}` : null;
  const stood = useRef({ id, stands });
  useEffect(() => {
    const before = stood.current;
    stood.current = { id, stands };
    if (before.id === id && before.stands !== null && before.stands !== stands) workspace.changeThread(goneOn);
  }, [id, stands]);

  // Results are kept in this browser first and sent when the server can be reached.
  const progress = session?.progress;
  const setId = session?.set.id;
  useEffect(() => {
    if (setId && progress) void saveProgress(setId, progress);
  }, [setId, progress]);
  const attempt = session?.pendingAttempt ?? null;
  useEffect(() => {
    if (!attempt) return;
    todayTried(attempt);
    waitFor(submitAttempt(attempt));
    change(attemptSaved, id);
  }, [attempt, id]);
}

/** The results of a player who keeps as much as they can are not kept, and they are told so. */
const useFull = () => useEffect(() => onFull((says) => showToast(says, { short: 'No room to keep this. Delete a chat.', tone: 'error' })), []);

/** What the results of puzzles and drills change is read again once they are with the server, whoever has sent them. */
const useCounted = () =>
  useEffect(
    () =>
      onGone(() => {
        for (const kind of ['sets', 'path', 'brilliant', 'starts', 'progress', 'lesson']) invalidate(kind);
      }),
    [],
  );

const WEIGH_TICK_MS = 100;

/** A move that is not the answer stands on the board until Stockfish has seen what it does. A good one may get its numbers after that. */
function useWeighing(board: Board) {
  const { id } = board;
  const { lines } = useAppearance();
  const weighs = isWeighing(board);
  const unnumbered = isUnnumbered(board);
  useEffect(() => {
    if (!weighs && !unnumbered) return undefined;
    let waited = 0;
    const timer = setInterval(() => {
      // Stockfish rests while nobody sees the page.
      if (document.visibilityState === 'hidden') return;
      waited += WEIGH_TICK_MS;
      change((now) => (weighs ? weigh(now, engine.get(), lines, waited, Date.now()) : giveNumbers(now, engine.get(), lines)), id);
    }, WEIGH_TICK_MS);
    return () => clearInterval(timer);
  }, [weighs, unnumbered, lines, id]);
}

/** A practice without an end gets its next puzzle while the last one is still looked at. */
function useNextOne(board: Board) {
  const { id } = board;
  const { data, error } = useMorePuzzles(board);
  const wants = wantsMore(board);
  const key = wants && moreKey(wants);
  const have = wants?.have ?? 0;
  const waits = key !== null && sessionOf(board)?.puzzle === null;
  useEffect(() => {
    if (key !== null && data) change((now) => morePuzzles(now, data, have, Date.now()), id);
  }, [key, data, have, id]);
  useEffect(() => {
    if (waits && error) showToast(error, { tone: 'error', action: { label: 'Try again', run: () => reload(key) } });
  }, [waits, error, key]);
}

const DRILL_MS = 450;

function useDrill(board: Board) {
  const { id } = board;
  const drill = drillOf(board);
  const theirs = drill !== null && drillTurn(drill) === 'opponent' && !board.show && !board.trial;
  const at = drill?.at;
  useEffect(() => {
    if (!theirs) return undefined;
    const timer = setTimeout(() => changeDrill(drillAnswer, id), DRILL_MS);
    return () => clearTimeout(timer);
  }, [theirs, at, id]);
}

// ---------- the talk ----------

/** The words of the thread on show are read when they are not here yet. */
function useWords() {
  const { id, words } = useThread();
  useEffect(() => {
    if (words === 'kept') void readWords(id);
  }, [id, words]);
}

/** What speaks of today or yesterday, and is another answer on another day. */
const OF_THE_DAY = ['brilliant', 'sets', 'path', 'progress', 'games'];

/** Whatever went on without this page is read when it is opened, looked at again or online again, and when the server is back. */
function useComingBack() {
  useEffect(() => {
    const today = () => formatDay(new Date().toISOString());
    let day = today();
    /** A page can stand open overnight. */
    const readNewDay = () => {
      if (day === today()) return;
      day = today();
      OF_THE_DAY.forEach(invalidate);
    };
    const read = () => {
      readNewDay();
      void flushAttempts();
      resumeJobs();
      readAll();
      // The threads of the other devices first: a conversation whose thread is here is no row of its own.
      void comeIn().then(() => readKnown().catch(() => undefined));
      engine.wake();
    };
    // What could not be read is asked for once more. When the server is back, `resource.ts` does that by itself.
    const again = () => {
      read();
      readFailed();
    };
    const watch = () => {
      const hidden = document.visibilityState === 'hidden';
      engine.rest(hidden);
      if (hidden) change((now) => hold(pauseShow(now)));
      else again();
    };
    // Results of the last visit can wait here, and what it knew is from before them.
    waitFor(flushAttempts());
    watch();
    document.addEventListener('visibilitychange', watch);
    window.addEventListener('online', again);
    const leave = onServerBack(() => {
      read();
      sendUnsent();
    });
    // Somebody who sits down at a page that was open all the while, perhaps with a game that went on on the phone.
    const rest = onReturn(() => {
      readNewDay();
      void comeIn();
    });
    return () => {
      leave();
      rest();
      document.removeEventListener('visibilitychange', watch);
      window.removeEventListener('online', again);
    };
  }, []);
}

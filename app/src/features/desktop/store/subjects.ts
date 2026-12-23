// Boards with something of the player's on them: a finished game, a puzzle set, an opening lesson. Pure.
import type { GameReview, GameSummary, Lesson, LessonLine, PuzzleSet } from '@/api/types';
import { isFinished, type PuzzleAction } from '@/features/puzzle/puzzleMachine';
import { actOnSession, sessionAt, type PuzzleSession } from '@/features/puzzle/session';
import { restartedProgress, resumeIndex, type SetProgress } from '@/features/puzzle/setProgress';

import { drillMove, drillReply, drillShow, startDrill, type Drill } from '../drill';
import { lineFrom } from './line';
import { newTab, START_FEN, type Subject, type Tab } from './model';

// ---------- a finished game ----------

export const gameTab = (id: string, game: Pick<GameSummary, 'id' | 'time_class' | 'outcome' | 'color'>): Tab =>
  newTab(id, { kind: 'game', id: game.id, speed: game.time_class, outcome: game.outcome, ready: false }, { side: game.color, orientation: game.color });

/** Puts the game's moves on its board, at the first move worth stopping at, or at `ply`. A board that has them keeps its place. */
export function gameLoaded(tab: Tab, review: GameReview, ply?: number): Tab {
  if (tab.subject.kind !== 'game' || tab.subject.id !== review.id) return tab;
  const { subject } = tab;
  const placed = subject.ready && tab.line.moves.length === review.moves.length;
  if (placed && ply === undefined) return tab;
  const line = lineFrom(review.moves[0]?.fen_before ?? START_FEN, review.moves, (index) => (review.moves[index]!.by === 'you' ? 'me' : 'engine'));
  const first = review.moves.find((move) => move.stop && move.by === 'you') ?? review.moves.find((move) => move.stop);
  const cursor = Math.min(line.moves.length, ply ?? first?.ply ?? 0);
  return { ...tab, subject: { ...subject, ready: true }, line: { ...line, cursor }, trial: null, show: null, retry: null };
}

// ---------- a puzzle set ----------

type PuzzleSubject = Extract<Subject, { kind: 'puzzles' }>;

export const sessionOf = (tab: Tab): PuzzleSession | null => (tab.subject.kind === 'puzzles' ? tab.subject.session : null);

export const setTab = (id: string, set: string): Tab => newTab(id, { kind: 'puzzles', id: set, session: null });

/** Shows a session's puzzle on its board. On the summary the board keeps the position it had. */
function withPuzzle(tab: Tab, session: PuzzleSession): Tab {
  const subject: PuzzleSubject = { kind: 'puzzles', id: session.set.id, session };
  const { puzzle } = session;
  const clean = { ...tab, subject, trial: null, show: null, last: null, note: null, revealed: false };
  if (!puzzle) return clean;
  const side = puzzle.puzzle.orientation;
  return { ...clean, side, orientation: side, line: { start: puzzle.startFen, moves: puzzle.played, cursor: puzzle.played.length } };
}

/** The set has loaded, with what this browser knows of it. */
export function setLoaded(tab: Tab, set: PuzzleSet, progress: SetProgress, now: number): Tab {
  if (tab.subject.kind !== 'puzzles' || tab.subject.id !== set.id || tab.subject.session) return tab;
  return withPuzzle(tab, sessionAt({ set, progress }, resumeIndex(set, progress), now));
}

/** Another puzzle of the set. The one being solved is the furthest that can be opened. */
export function openPuzzle(tab: Tab, index: number, now: number): Tab {
  const session = sessionOf(tab);
  if (!session) return tab;
  const next = Math.min(index, session.set.puzzles.length);
  const wanted = session.set.puzzles[next];
  const allowed = !wanted || session.progress.results[wanted.id] !== undefined || next === resumeIndex(session.set, session.progress);
  return allowed ? withPuzzle(tab, sessionAt(session, next, now)) : tab;
}

export function playSetAgain(tab: Tab, now: number): Tab {
  const session = sessionOf(tab);
  return session ? withPuzzle(tab, sessionAt({ ...session, progress: restartedProgress(now) }, 0, now)) : tab;
}

/** Runs an action of the puzzle and follows it on the board. A move arriving while an earlier one is on show leaves it there. */
export function actOnPuzzle(tab: Tab, action: PuzzleAction): Tab {
  const session = sessionOf(tab);
  if (!session) return tab;
  const next = actOnSession(session, action);
  if (next === session || !next.puzzle) return tab;
  const moves = next.puzzle.played;
  const atEnd = tab.line.cursor >= tab.line.moves.length;
  return {
    ...tab,
    subject: { ...(tab.subject as PuzzleSubject), session: next },
    line: { ...tab.line, moves, cursor: atEnd ? moves.length : Math.min(tab.line.cursor, moves.length) },
    note: null,
  };
}

export function attemptSaved(tab: Tab): Tab {
  const session = sessionOf(tab);
  if (!session?.pendingAttempt) return tab;
  return { ...tab, subject: { ...(tab.subject as PuzzleSubject), session: { ...session, pendingAttempt: null } } };
}

/** The puzzle on the board is still to be solved, so its best line stays hidden. */
export function isUnsolved(tab: Tab): boolean {
  const puzzle = sessionOf(tab)?.puzzle;
  return Boolean(puzzle) && !isFinished(puzzle!) && !puzzle!.revealed;
}

/** The last wrong try at the move being looked for, or null when there is none. */
export function missOf(tab: Tab) {
  const puzzle = sessionOf(tab)?.puzzle;
  if (!puzzle || puzzle.phase !== 'solving') return null;
  const last = puzzle.wrongMoves.at(-1);
  return last && last.fen === puzzle.fen ? last : null;
}

// ---------- an opening lesson ----------

type LessonSubject = Extract<Subject, { kind: 'lesson' }>;

export const lessonTab = (id: string, lesson: { readonly id: string; readonly side?: Tab['side']; readonly opening?: { readonly name: string } }): Tab =>
  newTab(id, { kind: 'lesson', id: lesson.id, name: lesson.opening?.name ?? null, branch: null, drill: null }, {
    side: lesson.side ?? 'white',
    orientation: lesson.side ?? 'white',
  });

/** How many moves every line of the lesson begins with: the opening itself. */
export function sharedMoves(lesson: Pick<Lesson, 'lines'>): number {
  const [first, ...others] = lesson.lines;
  if (!first) return 0;
  const differs = first.moves.findIndex((move, index) => others.some((line) => line.moves[index]?.uci !== move.uci));
  if (differs !== -1) return differs;
  // A lesson of one line opens on its first few moves, not at its end.
  return others.length > 0 ? first.moves.length : Math.min(6, first.moves.length);
}

const branchLine = (line: LessonLine, cursor: number) => ({ ...lineFrom(START_FEN, line.moves, 'lesson'), cursor: Math.min(cursor, line.moves.length) });

/** Shows the opening on the board, ready for the line to learn first. */
export function lessonLoaded(tab: Tab, lesson: Lesson, first: LessonLine): Tab {
  if (tab.subject.kind !== 'lesson' || tab.subject.id !== lesson.id || tab.subject.branch) return tab;
  const subject: LessonSubject = { ...tab.subject, name: lesson.opening.name, branch: first.id };
  return { ...tab, subject, side: lesson.side, orientation: lesson.side, line: branchLine(first, sharedMoves(lesson)) };
}

/** Another line of the lesson, from where it leaves the others. */
export function chooseBranch(tab: Tab, lesson: Lesson, line: LessonLine): Tab {
  if (tab.subject.kind !== 'lesson') return tab;
  return { ...tab, subject: { ...tab.subject, branch: line.id, drill: null }, trial: null, show: null, last: null, note: null, line: branchLine(line, sharedMoves(lesson)) };
}

function withDrill(tab: Tab, drill: Drill): Tab {
  return { ...tab, subject: { ...(tab.subject as LessonSubject), drill }, line: { ...branchLine(drill.line, drill.at), moves: branchLine(drill.line, 0).moves.slice(0, drill.at) }, note: null };
}

export const drillOf = (tab: Tab): Drill | null => (tab.subject.kind === 'lesson' ? tab.subject.drill : null);

export const beginDrill = (tab: Tab, line: LessonLine): Tab =>
  tab.subject.kind === 'lesson' ? withDrill({ ...tab, trial: null, show: null, last: null }, startDrill(line)) : tab;

function drill(tab: Tab, how: (drill: Drill) => Drill): Tab {
  const now = drillOf(tab);
  if (!now) return tab;
  const next = how(now);
  return next === now ? tab : withDrill(tab, next);
}

export const drillTry = (tab: Tab, uci: string): Tab => drill(tab, (now) => drillMove(now, uci));
export const drillAnswer = (tab: Tab): Tab => drill(tab, drillReply);
export const drillHelp = (tab: Tab): Tab => drill(tab, drillShow);

/** Back to reading the line, where the drill had got to. */
export function endDrill(tab: Tab, lesson: Lesson): Tab {
  const now = drillOf(tab);
  return now ? { ...chooseBranch(tab, lesson, now.line), line: branchLine(now.line, Math.max(now.at, sharedMoves(lesson))) } : tab;
}

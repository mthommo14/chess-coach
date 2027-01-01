// Boards with something on them: a finished game, a puzzle set, an opening lesson, a game between AIs, a note. Pure.
import type { AiGame, BoardEvent, Color, GameReview, GameSummary, Lesson, LessonLine, Move, Note, NoteBoard, Puzzle, PuzzleSet } from '@/api/types';
import { createPuzzleState, expectedMove, isFinished, isOnTrial, type PuzzleAction, type PuzzleState, type Tried } from '@/features/puzzle/puzzleMachine';
import { actOnSession, noteElsewhere, samePlace, sessionAt, type PuzzleSession } from '@/features/puzzle/session';
import { furthestIndex, mergeProgress, restartedProgress, resumeIndex, type SetProgress } from '@/features/puzzle/setProgress';

import { drillMove, drillReply, drillShow, startDrill, type Drill } from '../drill';
import { momentsOf } from '../reviewModel';
import { extend, fenAt, isOver, lineFrom } from './line';
import { newBoard, PLAY, START_FEN, turnOf, type AiSubject, type Board, type GameSubject, type LessonSubject, type Line, type NoteSubject, type PuzzlesSubject } from './model';
import { movesBefore, wholeLine } from './soFar';

// ---------- a finished game ----------

export const gameBoard = (id: string, game: Pick<GameSummary, 'id' | 'outcome' | 'color'> & Partial<Pick<GameSummary, 'opponent' | 'ended_at' | 'players'>>): Board =>
  newBoard(
    id,
    { kind: 'game', id: game.id, outcome: game.outcome, opponent: game.opponent ?? null, endedAt: game.ended_at ?? null, players: game.players ?? null, ready: false, moments: null, toSee: null },
    { side: game.color, orientation: game.color },
  );

/** To play a whole game through takes some milliseconds, and the page of games lays the same one each time it opens. Moves never change, so it is done once. */
const lines = new WeakMap<readonly Move[], { readonly color: Color; readonly line: Line }>();
function gameLine(start: string, moves: readonly Move[], color: Color): Line {
  const known = lines.get(moves);
  if (known?.color === color && known.line.start === start) return known.line;
  const line = lineFrom(start, moves, (index) => ((index % 2 === 0) === (color === turnOf(start)) ? 'me' : 'engine'));
  lines.set(moves, { color, line });
  return line;
}

/** A game whose moves are known before the server has it: one that was pasted. */
export const playedBoard = (id: string, game: Parameters<typeof gameBoard>[1], start: string, moves: readonly Move[]): Board => {
  const board = gameBoard(id, game);
  return board.subject.kind === 'game' ? { ...board, subject: { ...board.subject, ready: true }, line: gameLine(start, moves, game.color) } : board;
};

/**
 * What of the moments is still to be seen, on a board whose place in the game is `cursor`. One that was not known before
 * is, and one that was known only when it was still waiting.
 */
function toSeeOf({ moments: known, toSee }: Pick<GameSubject, 'moments' | 'toSee'>, moments: readonly number[], cursor: number): readonly number[] {
  // A board from before the moments were kept knows only what is left of them.
  if (known === null && toSee !== null) return toSee;
  return moments.filter((ply) => ply !== cursor && (!known?.includes(ply) || toSee?.includes(ply)));
}

const sameList = (a: readonly number[] | null, b: readonly number[] | null) => String(a) === String(b);

/**
 * Puts the game's moves on its board, at the first of its moments, or at `ply`. A board that has them keeps its place, and
 * learns what there is to see once the game is analysed.
 */
export function gameLoaded(board: Board, review: GameReview, ply?: number): Board {
  if (board.subject.kind !== 'game' || board.subject.id !== review.id) return board;
  const { subject } = board;
  const { outcome, opponent, ended_at: endedAt, players, moves, color } = review;
  // While Stockfish looks at it, there is something about its first moves only.
  const played = review.line.length > 0 ? review.line : moves;
  const moments = moves.length > 0 ? momentsOf(review) : subject.moments;
  const known = { ...subject, outcome, opponent, endedAt, players, ready: true };
  const placed = subject.ready && board.line.moves.length === played.length;
  if (placed && ply === undefined) {
    const toSee = moments && toSeeOf(subject, moments, board.line.cursor);
    const nothingNew = subject.opponent === opponent && sameList(moments, subject.moments) && sameList(toSee, subject.toSee);
    return nothingNew ? board : { ...board, subject: { ...known, moments, toSee } };
  }
  const line = gameLine(review.start_fen, played, color);
  const cursor = Math.min(line.moves.length, ply ?? moments?.[0] ?? 0);
  const toSee = moments && toSeeOf(placed ? subject : { moments: null, toSee: null }, moments, cursor).filter((at) => at !== cursor);
  return {
    ...board,
    subject: { ...known, moments, toSee },
    line: { ...line, cursor },
    // A game opened by its id alone is only now known to be the player's as one colour.
    ...(subject.opponent === null ? { side: color, orientation: color } : {}),
    trial: null,
    show: null,
    retry: null,
  };
}

// ---------- a puzzle set ----------

/** The set of puzzles on a board. While a game goes on from one of them, it is the one that waits under that game. */
export const setOf = ({ subject }: Pick<Board, 'subject'>): PuzzlesSubject | null => (subject.kind === 'puzzles' ? subject : subject.kind === 'play' ? subject.after : null);

export const sessionOf = (board: Pick<Board, 'subject'>): PuzzleSession | null => setOf(board)?.session ?? null;

const withSet = (board: Board, set: PuzzlesSubject): Board => ({ ...board, subject: board.subject.kind === 'play' ? { ...board.subject, after: set } : set });

export const setBoard = (id: string, set: string, title: string | null = null): Board =>
  newBoard(id, { kind: 'puzzles', id: set, title, count: 0, done: 0, session: null, resume: null, waits: null });

const withSession = (session: PuzzleSession): PuzzlesSubject => ({
  kind: 'puzzles',
  id: session.set.id,
  title: session.set.title,
  count: session.set.endless ? 0 : session.set.puzzles.length,
  // Played somewhere else, only the server's count is known.
  done: Math.max(Object.keys(session.progress.results).length, session.progress.restarted ? 0 : Math.min(session.set.attempted, session.set.puzzles.length)),
  session,
  resume: null,
  waits: null,
});

/** Shows a session's puzzle on its board, in place of a game that went on from one. On the summary the board keeps the position it had. */
export function withPuzzle(board: Board, session: PuzzleSession): Board {
  const { puzzle } = session;
  const clean = { ...board, subject: withSession(session), opponent: 'near' as const, trial: null, show: null, revealed: false };
  if (!puzzle) return clean;
  const side = puzzle.puzzle.orientation;
  const line = wholeLine(puzzle);
  return { ...clean, side, orientation: side, line: { ...line, cursor: line.moves.length } };
}

/** The set has loaded, with what this browser knows of it. One that was left goes on where it was. */
export function setLoaded(board: Board, set: PuzzleSet, progress: SetProgress, now: number): Board {
  const { subject } = board;
  if (subject.kind === 'play' && subject.after) return withSet(board, setOf(setLoaded({ ...board, subject: subject.after }, set, progress, now))!);
  if (subject.kind !== 'puzzles' || subject.id !== set.id || subject.session) return board;
  const { resume } = subject;
  if (!resume) {
    const begun = sessionAt({ set, progress }, resumeIndex(set, progress), now);
    // One that is over shows how its last puzzle ended.
    return withPuzzle(begun.puzzle ? board : withPuzzle(board, sessionAt(begun, set.puzzles.length - 1, now)), begun);
  }
  // A practice without an end can have gone on elsewhere to a puzzle that is not here yet, and waits for it as for any next one.
  if (set.endless && resume.puzzle && !set.puzzles[resume.index]) {
    const waits = { set, index: resume.index, progress, puzzle: null, replay: null, pendingAttempt: null };
    return { ...withPuzzle(board, waits), subject: { ...withSession(waits), resume } };
  }
  const at = (known: SetProgress) => sessionAt({ set, progress: known, pendingAttempt: resume.pending }, Math.min(resume.index, set.puzzles.length), now);
  const here = at(progress).puzzle;
  const kept = here && resume.puzzle?.startFen === here.startFen ? { ...resume.puzzle, puzzle: here.puzzle } : null;
  // What was played of it on another device is noted here only now.
  const session = at(kept ? noteElsewhere(progress, kept, set.id) : progress);
  const { puzzle } = session;
  // A finished one keeps the player's own moves and wrong tries, and a half-solved one stands where it stood. The time away
  // is not time spent on it.
  const ended = puzzle !== null && isFinished(puzzle);
  const half = kept && !ended && (isOnTrial(kept) || ((kept.phase === 'solving' || kept.phase === 'replying') && kept.ply > 0));
  const over = kept && isFinished(kept) && ended;
  const again = withPuzzle(board, over ? { ...session, puzzle: kept } : half ? { ...session, puzzle: { ...kept, openedAt: now, startedAt: now } } : session);
  // What lies over it, and the way the board is turned, stay too.
  return { ...again, orientation: board.orientation, trial: board.trial, show: board.show };
}

type Resume = NonNullable<PuzzlesSubject['resume']>;

/** Where the player is in a set, as it is written down: its puzzles are fetched again. */
export function resumeOf({ session, resume }: PuzzlesSubject): Resume | null {
  if (!session || resume) return resume;
  const { index, puzzle, pendingAttempt: pending } = session;
  if (!puzzle) return { index, puzzle, pending };
  const { puzzle: _, ...rest } = puzzle;
  return { index, puzzle: rest, pending };
}

/**
 * The same as one text, by what the player has done. What comes by itself is not in it: the times, what Stockfish makes of
 * a move, and the move that leads to a puzzle that nobody has begun.
 */
function placeOf({ index, puzzle }: Resume): string {
  if (!puzzle) return `${index}`;
  const { phase, ply, played, mistakes, hints, revealed, good } = puzzle;
  const begun = phase !== 'intro' && (phase !== 'solving' || ply > 0);
  return JSON.stringify([index, mistakes, hints, revealed, good, ...(begun ? [phase, played.map(({ uci }) => uci)] : [])]);
}

/**
 * `theirs` is a board as another window has written it down, and `mine` the same one here, with its set. The set is not
 * loaded again for it: that would begin the puzzle again, which the other window would take over in turn. `played` gives
 * the results of a set as this browser has them now, with those of the other window.
 */
export function elsewhere(theirs: Board, mine: Board | undefined, played: (set: string) => SetProgress): Board {
  const [here, there] = [mine ? setOf(mine) : null, setOf(theirs)];
  if (!mine || !here?.session || there?.id !== here.id) return theirs;
  const { resume, id } = there;
  const { set, progress } = here.session;
  let next = here;
  if (resume && placeOf(resume) !== placeOf(resumeOf(here)!)) {
    const [one, known] = [set.puzzles[resume.index], mergeProgress(progress, played(id))];
    // It is one that only the other window has, or has yet to get.
    if (Boolean(one) !== Boolean(resume.puzzle)) return theirs;
    const puzzle = one && resume.puzzle ? { ...resume.puzzle, puzzle: one } : null;
    next = withSession({ set, index: resume.index, progress: puzzle ? noteElsewhere(known, puzzle, id) : known, puzzle, replay: null, pendingAttempt: resume.pending });
  }
  if (theirs.subject.kind === 'play') return withSet(theirs, next);
  // Each window looks back through the moves by itself.
  if (next === mine.subject) return { ...theirs, subject: next, line: mine.line };
  const { orientation, trial, show } = theirs;
  return { ...withPuzzle(theirs, next.session!), orientation, trial, show };
}

/** Another puzzle of the set: any up to the one after the last that was finished, or any at all once one was picked. */
export function openPuzzle(board: Board, index: number, now: number): Board {
  const session = sessionOf(board);
  if (!session) return board;
  const { set, progress } = session;
  // After the last one come those that were passed over.
  const next = index < set.puzzles.length ? index : progress.picked ? resumeIndex(set, progress) : set.puzzles.length;
  if (next > furthestIndex(set, progress)) return board;
  // At the end of the set stands the last of its puzzles, and not the game that went on from it.
  return withPuzzle(board.subject.kind === 'play' ? withPuzzle(board, session) : board, sessionAt(session, next, now));
}

/** The one that was picked where all of the set are side by side. Those before it stay open. */
export function pickPuzzle(board: Board, index: number, now: number): Board {
  const session = sessionOf(board);
  if (!session || !session.set.puzzles[index]) return board;
  const { set, progress } = session;
  if (index === session.index) return board;
  return withPuzzle(board, sessionAt(index <= furthestIndex(set, progress) ? session : { ...session, progress: { ...progress, picked: true } }, index, now));
}

/** The last puzzle of a practice without an end is done, so there is to be another after the ones it has. */
export function wantsMore(board: Board): { readonly set: string; readonly have: number } | null {
  const session = sessionOf(board);
  if (!session?.set.endless || session.pendingAttempt) return null;
  const { id, puzzles } = session.set;
  const last = puzzles.at(-1);
  return session.index >= puzzles.length || (last && session.progress.results[last.id]) ? { set: id, have: puzzles.length } : null;
}

/** Puzzles the server had after the first `have`. Who was waiting for the next one gets it. */
export function morePuzzles(board: Board, more: readonly Puzzle[], have: number, now: number): Board {
  const session = sessionOf(board);
  if (!session || session.set.puzzles.length !== have || more.length === 0) return board;
  const grown = { ...session, set: { ...session.set, puzzles: [...session.set.puzzles, ...more], count: have + more.length } };
  const subject = setOf(board)!;
  if (subject.resume) return setLoaded(withSet(board, { ...subject, session: null }), grown.set, grown.progress, now);
  return session.puzzle ? withSet(board, withSession(grown)) : withPuzzle(board, sessionAt(grown, session.index, now));
}

/**
 * How many moves were on the board after the brilliant one, once the puzzle is over and it was played: before that, not
 * even that there is one is told.
 */
export function brilliantAt(board: Board): number | null {
  const state = board.subject.kind === 'puzzles' ? board.subject.session?.puzzle : null;
  if (!state?.puzzle.brilliant || !isFinished(state)) return null;
  const at = movesBefore(board) + (state.puzzle.lead_in ? 1 : 0);
  return board.line.moves[at]?.uci === state.puzzle.solution[0]?.uci ? at + 1 : null;
}

/** The same of a move that is good enough and not the answer, while the puzzle stands at it and once it has ended with it. */
export function goodMoveAt({ subject, line }: Board): number | null {
  const phase = subject.kind === 'puzzles' ? subject.session?.puzzle?.phase : undefined;
  return phase === 'choosing' || phase === 'good' ? line.moves.length : null;
}

/** The puzzle on the board from its beginning. The first result stays the one that counts. */
export function puzzleAgain(board: Board, now: number): Board {
  const session = sessionOf(board);
  return session?.puzzle && isFinished(session.puzzle) ? withPuzzle(board, { ...session, puzzle: createPuzzleState(session.puzzle.puzzle, now) }) : board;
}

export function playSetAgain(board: Board, now: number): Board {
  const session = sessionOf(board);
  return session ? withPuzzle(board, sessionAt({ ...session, progress: restartedProgress(now) }, 0, now)) : board;
}

/** Runs an action of the puzzle and follows it on the board. A move arriving while an earlier one is on show leaves it there. */
export function actOnPuzzle(board: Board, action: PuzzleAction): Board {
  const session = board.subject.kind === 'puzzles' ? board.subject.session : null;
  if (!session) return board;
  const next = actOnSession(session, action);
  if (next === session || !next.puzzle) return board;
  const { moves } = wholeLine(next.puzzle);
  const atEnd = board.line.cursor >= board.line.moves.length;
  return { ...board, subject: withSession(next), line: { ...board.line, moves, cursor: atEnd ? moves.length : Math.min(board.line.cursor, moves.length) } };
}

/**
 * An answer that plays by itself is there at once, for who goes on to the next puzzle or stops it. The board stays at the
 * move it had got to, with the rest to step through.
 */
export function answerWhole(board: Board, now: number): Board {
  let next = board;
  while (sessionOf(next)?.puzzle?.phase === 'revealing') {
    const played = actOnPuzzle(next, { type: 'auto_move_played', now });
    if (played === next) return board;
    next = played;
  }
  return next === board ? board : { ...next, line: { ...next.line, cursor: board.line.cursor } };
}

/**
 * The move that plays by itself before it is the player's turn is there at once: the one that leads to a puzzle, or the
 * other side's answer. For a press on help that does not wait for it, which would find nothing to help with.
 */
export function yourTurn(board: Board, now: number): Board {
  if (board.show || board.trial) return board;
  switch (sessionOf(board)?.puzzle?.phase) {
    case 'intro': return actOnPuzzle(board, { type: 'lead_in_played', now });
    case 'replying': return actOnPuzzle(board, { type: 'auto_move_played', now });
    default: return drillAnswer(board);
  }
}

export function attemptSaved(board: Board): Board {
  const session = sessionOf(board);
  return session?.pendingAttempt ? withSet(board, withSession({ ...session, pendingAttempt: null })) : board;
}

/**
 * From a puzzle that is over the player goes on against Stockfish, from the position it ended in and at the same side. The
 * good move that ended it is the first of the game (`leadOf` in play.ts), so that one can go back to it. `game` is what the
 * server will know the game as.
 */
export function playOn(board: Board, game: string): Board {
  const { subject } = board;
  const session = subject.kind === 'puzzles' ? subject.session : null;
  if (subject.kind !== 'puzzles' || !session?.puzzle || !canPlayOn(session.puzzle)) return board;
  const { fen, phase, other } = session.puzzle;
  const ended: Line = { start: fen, moves: [], cursor: 0 };
  return {
    ...board,
    subject: { ...PLAY, label: `Puzzle ${session.index + 1}`, game, after: subject },
    opponent: 'near',
    line: phase === 'good' && other ? (extend({ ...ended, start: other.fen }, other.uci, 'me') ?? ended) : ended,
    side: session.puzzle.puzzle.orientation,
    trial: null,
    show: null,
    clue: null,
    revealed: false,
  };
}

/** `game` went on from a puzzle and has given way to another one of the set. It is on its board again, and what was solved meanwhile stays solved. */
export function backToGame(board: Board, game: Board): Board {
  const [now, then] = [setOf(board)?.session, setOf(game)?.session];
  return now && then && now.set.id === then.set.id ? withSet(game, withSession({ ...then, set: now.set, progress: now.progress, pendingAttempt: now.pendingAttempt })) : game;
}

/** Whether there is a game to go on with where the puzzle ended. */
export const canPlayOn = (puzzle: PuzzleState): boolean => (puzzle.phase === 'solved' || puzzle.phase === 'good') && !isOver(puzzle.fen);

/** The puzzle on the board is still to be solved, so its best line stays hidden. One that is loading may well be. */
export function isUnsolved(board: Board): boolean {
  if (board.subject.kind !== 'puzzles') return false;
  const { session, resume } = board.subject;
  if (!session || resume) return true;
  return session.puzzle !== null && !isFinished(session.puzzle) && !session.puzzle.revealed;
}

/** Help of the coach counts as much as that of the buttons: `tool` is what the coach uses to give a clue or the answer. */
export function helpedWith(board: Board, tool: string): Board {
  if (tool === 'puzzle_clue') return actOnPuzzle(board, { type: 'clue' });
  return tool === 'puzzle_answer' ? actOnPuzzle(board, { type: 'told' }) : board;
}

/** And so does a line of the coach that begins with the move being looked for. */
export function givesAway(board: Board, { fen, moves }: Pick<BoardEvent, 'fen' | 'moves'>): Board {
  const puzzle = sessionOf(board)?.puzzle;
  const looked = puzzle && expectedMove(puzzle);
  return looked && moves[0]?.uci === looked.uci && samePlace(fen, puzzle.fen) ? actOnPuzzle(board, { type: 'told' }) : board;
}

/**
 * And so do words that name the move, unless the player asked about its square: then they had found it. A pawn's move reads
 * like a square, so it counts only with its number.
 */
export function tells(board: Board, says: string, asked: string): Board {
  const state = sessionOf(board)?.puzzle;
  const looked = state && expectedMove(state);
  if (!looked) return board;
  const told = (state.puzzle.kind === 'tactic' ? [looked] : state.puzzle.acceptable).some(({ uci, san }) => {
    const name = san.replace(/[+#]/g, '');
    return !asked.includes(uci.slice(2, 4)) && new RegExp(`(?<!\\w)${name.length === 2 ? '\\d+\\.+ ?' : ''}${name}(?![\\w=]|-O)`).test(says);
  });
  return told ? actOnPuzzle(board, { type: 'told' }) : board;
}

/** The last wrong try at the move being looked for, or null when there is none, or a good one came after it. */
export function missOf(board: Board): Tried | null {
  const puzzle = sessionOf(board)?.puzzle;
  const last = puzzle?.wrongMoves.at(-1);
  if (!last) return null;
  if (puzzle!.phase === 'refuted') return last;
  return puzzle!.phase === 'solving' && !puzzle!.other && last.fen === puzzle!.fen ? last : null;
}

// ---------- an opening lesson ----------

export const lessonBoard = (id: string, lesson: { readonly id: string; readonly side?: Board['side']; readonly opening?: { readonly name: string }; readonly line_count?: number; readonly drilled_lines?: number }): Board =>
  newBoard(
    id,
    { kind: 'lesson', id: lesson.id, name: lesson.opening?.name ?? null, count: lesson.line_count ?? 0, done: lesson.drilled_lines ?? 0, branch: null, drill: null },
    { side: lesson.side ?? 'white', orientation: lesson.side ?? 'white' },
  );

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

/** The lesson has loaded. The first time it shows the opening, ready for the line to learn first; after that only its counts change. */
export function lessonLoaded(board: Board, lesson: Lesson, first: LessonLine): Board {
  const { subject } = board;
  if (subject.kind !== 'lesson' || subject.id !== lesson.id) return board;
  const [count, done] = [lesson.lines.length, lesson.lines.filter((line) => line.drills > 0).length];
  if (subject.branch) return subject.count === count && subject.done === done ? board : { ...board, subject: { ...subject, count, done } };
  return {
    ...board,
    subject: { ...subject, name: lesson.opening.name, count, done, branch: first.id },
    side: lesson.side,
    orientation: lesson.side,
    line: branchLine(first, sharedMoves(lesson)),
  };
}

/** Another line of the lesson, from where it leaves the others. */
export function chooseBranch(board: Board, lesson: Lesson, line: LessonLine): Board {
  if (board.subject.kind !== 'lesson') return board;
  return { ...board, subject: { ...board.subject, branch: line.id, drill: null }, trial: null, show: null, line: branchLine(line, sharedMoves(lesson)) };
}

function withDrill(board: Board, drill: Drill): Board {
  return { ...board, subject: { ...(board.subject as LessonSubject), drill }, line: { ...branchLine(drill.line, drill.at), moves: branchLine(drill.line, 0).moves.slice(0, drill.at) } };
}

export const drillOf = (board: Board): Drill | null => (board.subject.kind === 'lesson' ? board.subject.drill : null);

export const beginDrill = (board: Board, line: LessonLine): Board =>
  board.subject.kind === 'lesson' ? withDrill({ ...board, trial: null, show: null }, startDrill(line)) : board;

function drill(board: Board, how: (drill: Drill) => Drill): Board {
  const now = drillOf(board);
  if (!now) return board;
  const next = how(now);
  return next === now ? board : withDrill(board, next);
}

export const drillTry = (board: Board, uci: string): Board => drill(board, (now) => drillMove(now, uci));
export const drillAnswer = (board: Board): Board => drill(board, drillReply);
export const drillHelp = (board: Board): Board => drill(board, drillShow);

// ---------- a game between AIs ----------

export const aiBoard = (id: string, game: { readonly id: string; readonly title: string }): Board =>
  newBoard(id, { kind: 'ai', id: game.id, title: game.title, status: null, mine: null });

/** Which side the player has in it, or null when they only watch. */
export const aiSide = (game: Pick<AiGame, 'white' | 'black'>): Board['side'] | null => (game.white.id === 'you' ? 'white' : game.black.id === 'you' ? 'black' : null);

/** "Opus 5.5 against Opus 5.6", and "Stockfish, step 3 against step 7". */
export const aiTitle = ({ white, black }: Pick<AiGame, 'white' | 'black'>): string => {
  const [step] = white.id.startsWith('stockfish-') ? (/step \d+$/.exec(black.name) ?? []) : [];
  return `${white.name} against ${black.id === 'you' ? 'you' : (step ?? black.name)}`;
};

/** The player has a side in it and it is not over, so nobody tells them how they stand. */
export const isMyAiGame = ({ subject }: Pick<Board, 'subject'>): boolean => subject.kind === 'ai' && subject.mine !== null && subject.status !== 'reviewing' && subject.status !== 'done';

/**
 * The game as the server has it now. Who is at the newest move goes on following it, and who looks back stays there. A
 * game never gets shorter, so a slow answer with fewer moves is an old one, unless `anyway`.
 */
export function aiLoaded(board: Board, game: AiGame, anyway = false): Board {
  const { subject, line } = board;
  if (subject.kind !== 'ai' || subject.id !== game.id || (game.moves.length < line.moves.length && !anyway)) return board;
  const mine = aiSide(game);
  const next: AiSubject = { kind: 'ai', id: game.id, title: aiTitle(game), status: game.status, mine };
  const same = subject.status === next.status && subject.title === next.title && subject.mine === mine && line.moves.length === game.moves.length;
  if (same && subject.status !== null) return board;
  const made = lineFrom(game.start_fen, game.moves, (index) => (mine !== null && (turnOf(game.start_fen) === mine) === (index % 2 === 0) ? 'me' : 'engine'));
  const last = made.moves.length;
  // The first look at a game that is over is at the move it turned on.
  const cursor = subject.status === null ? (game.status === 'done' ? (game.turning_ply ?? last) : last) : line.cursor === line.moves.length ? last : line.cursor;
  return {
    ...board,
    subject: next,
    line: { ...made, cursor: Math.min(last, cursor) },
    ...(subject.status === null && mine ? { side: mine, orientation: mine } : {}),
  };
}

/** The player's own move in such a game, on the board before the server has it. */
export function aiMove(board: Board, uci: string): Board {
  if (!isMyAiMove(board)) return board;
  const line = extend(board.line, uci, 'me');
  return line ? { ...board, subject: { ...(board.subject as AiSubject), status: 'playing' }, line } : board;
}

export const isMyAiMove = ({ subject, line, side }: Board): boolean =>
  subject.kind === 'ai' && subject.status === 'your_move' && line.cursor === line.moves.length && turnOf(fenAt(line)) === side;

// ---------- a note of the encyclopedia ----------

/** How much of a sentence there is room for on a tab. */
const TAB = 30;

/** What tells a board of a note from the others: its own name, its words when they are few, or what is said of the position. */
function noteBoardName({ name, answer, text, verdict }: NoteBoard, { id, title, boards: all }: Pick<Note, 'id' | 'title' | 'boards'>): string | null {
  if (name || all.length < 2) return name;
  if (answer) return 'A move to find';
  // The moves of an opening and those of a famous game are called like the note.
  if (text === title) return id.startsWith('games/') ? 'The whole game' : 'How it begins';
  const words = text.replace(/\.$/, '');
  if (words.length <= TAB) return words || null;
  // That a move is allowed is only what the note is checked by.
  if (verdict && !/ is allowed$/.test(verdict) && all.filter((one) => one.verdict === verdict).length === 1) return verdict;
  const start = /"(.+?)"/.exec(words)?.[1] ?? words.split(/[,:.] /)[0]!;
  return start.length <= TAB ? start : null;
}

/**
 * Every board of a note. A line starts before its first move, but an opening is what stands at its end. One with a
 * question waits for the answer.
 */
export const noteBoards = (newId: () => string, note: Pick<Note, 'id' | 'title' | 'boards'>): Board[] =>
  note.boards.map((one, at) => {
    const line = lineFrom(one.start_fen, one.answer ? [] : one.moves, 'lesson');
    return newBoard(
      newId(),
      { kind: 'note', id: note.id, title: note.title, at, answer: one.answer, question: one.question, tries: 0, verdict: one.verdict, text: one.text, after: one.answer && one.moves[0]?.uci === one.answer.uci ? one.moves.slice(1) : [] },
      { name: noteBoardName(one, note), line: note.id.startsWith('openings/') ? { ...line, cursor: line.moves.length } : line, side: one.orientation, orientation: one.orientation },
    );
  });

/** The answer to a note's question, and with it the moves that follow, to step through. Any other move goes back. */
export function noteTry(board: Board, uci: string): Board {
  const { subject } = board;
  if (subject.kind !== 'note' || !subject.answer) return board;
  const right = subject.answer.uci === uci;
  const found = right ? extend(board.line, uci, 'me') : null;
  const line = found && { ...found, moves: [...found.moves, ...lineFrom(found.moves.at(-1)!.fen, subject.after, 'lesson').moves] };
  const next: NoteSubject = line ? { ...subject, answer: null } : { ...subject, tries: subject.tries + 1 };
  return { ...board, subject: next, ...(line ? { line } : {}) };
}

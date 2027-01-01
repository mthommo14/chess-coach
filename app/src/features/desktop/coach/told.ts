// What the app itself says in the talk about the board on show, in the coach's voice: the first words of a thread, the
// verdict on a game and its moments, how a puzzle went, the moves of two AIs, where a lesson waits. It is worked out each
// time from what the server already said, without a model, and nothing of it is kept. Pure.
import type { AiGame, GameReview, Job, Lesson, LevelName, Move, Note, Path, Puzzle, ReviewMove, Strength, TrainingOptions, TrainingPattern, TriedMove, WrongMoveAnswer } from '@/api/types';
import type { TranscriptItem } from '@/features/chat/chatReducer';
import { formatLine } from '@/features/puzzle/moveText';
import { attemptResult, ownOf, type Ended } from '@/features/puzzle/puzzleMachine';
import type { PuzzleSession } from '@/features/puzzle/session';

import { lossWords, type Loss } from '../board/play/loss';
import { firstSentences, lowerFirst, plural } from '../format';
import { startHere } from '../lessonModel';
import { endedOf, jobWords } from '../library/games/words';
import { gradeOf, isBad, isBest, momentsOf, tellsBetter } from '../reviewModel';
import { fenAt, moveName } from '../store/line';
import { colorName, START_FEN, turnOf, type Board, type GameSubject, type LessonSubject, type Opponent, type PlaySubject, type PuzzlesSubject, type Thread, type WalkSubject } from '../store/model';
import { hasBegun, isAgainst, isAnyGame, isTwo, playFen } from '../store/play';
import { missOf, sessionOf, setOf } from '../store/subjects';
import { endOf, isSilent, moverOf, noteOn, SILENT } from './aiTalk';
import { badWords, goodWords, type Telling } from './chanceWords';
import { costWords, type Cost } from './cost';
import { endOfPlay } from './ended';
import { saysOfSet, type Told } from './messages';
import { scoreWords } from './setEnd';

/** What the server knows about the board, as far as it is here. */
export interface Known {
  readonly review: GameReview | null;
  readonly lesson: Lesson | null;
  readonly ai: AiGame | null;
  readonly note: Note | null;
  /** The server no longer has what the board is about. */
  readonly gone: boolean;
  /** What the last wrong try at the puzzle on the board runs into. */
  readonly miss: WrongMoveAnswer | null;
  /** Why the server cannot say that now, when it has said until when. */
  readonly noMiss: string | null;
  /** Which of Stockfish's steps is near the player's own level. */
  readonly strength: Strength | null;
  /** How well the player plays, which decides how much a mate has to be explained. */
  readonly level: LevelName | null;
  /** The analysis of the game on the board, while it goes on or when it failed. */
  readonly job: Job | null;
  /** Stockfish can be asked to analyse a game. */
  readonly analyses: boolean;
  /** The kinds of mistake there are puzzles for. */
  readonly ideas: readonly TrainingPattern[];
  /** The puzzles that went wrong and are due, and in how many days one comes back. */
  readonly again: TrainingOptions['again'] | null;
  /** What the player could learn next. */
  readonly path: Path | null;
  /** Those two are from before the last puzzle that was solved, and the server is still asked what comes after its set. */
  readonly coming: boolean;
  /** The piece that they lost a moment ago against Stockfish, where they want to hear of it. */
  readonly lost: Loss | null;
  /** Their moves that cost the most in a game against Stockfish that is over. Null until this browser has looked at all of it. */
  readonly costs: readonly Cost[] | null;
}

/** Names that keep their capital inside a sentence. */
const NAME = /^(?:Stockfish|White|Black|I)\b/;
const lower = (text: string) => (NAME.test(text) ? text : lowerFirst(text));
/** The server's sentences about a move begin with what it does ("Lets them win a knight"), with what it is, or with something else. */
const DOES = /^(?!This |Its |Always )[A-Z][a-z]*s\b/;
const IS = /^(?:An? |The (?:only|right|best) |Checkmate|Stalemate)/;
/** What was there instead of the move. */
const THERE = /^There was ([^.]+\.)(?: (.+))?$/;

/** A move and the server's sentence about it as one: "15...Qg5+ lets them win a knight." */
export function aboutMove(name: string, comment: string): string {
  const [, there, rest = ''] = THERE.exec(comment) ?? [];
  if (there) return DOES.test(rest) || IS.test(rest) ? `${aboutMove(name, rest)} There was ${there}` : `Instead of ${name} there was ${there} ${rest}`.trim();
  const joint = DOES.test(comment) ? ' ' : IS.test(comment) ? ' is ' : ': ';
  return `${name}${joint}${lower(comment)}`;
}

function aboutBest(move: ReviewMove): string {
  const said = move.best_comment;
  return `${moveName(move.fen_before, move.best!)} was better${!said ? '.' : DOES.test(said) ? `. It ${lower(said)}` : `: ${lower(said)}`}`;
}

const momentWords = (move: ReviewMove, told: readonly number[]): string =>
  [aboutMove(moveName(move.fen_before, move.san), move.comment), tellsBetter(move, told) ? aboutBest(move) : null].filter(Boolean).join('\n\n');

const NOT_YET = 'I have not looked at this game yet. Go through it on the board, and ask me about any move.';

function aboutGame(board: Board, subject: GameSubject, { review, job }: Known): readonly Told[] {
  if (!subject.ready) return [];
  const { moments: known, toSee, told = [] } = subject;
  // A review can be here a moment before the board knows of it, and what the board does not know of was not seen.
  const seen = (review && toSee ? momentsOf(review) : []).filter((ply) => !toSee!.includes(ply) && (known?.includes(ply) ?? true) && board.line.moves[ply - 1]);
  const moments = seen.map((ply): Told => ({
    id: `move ${ply}`,
    spot: { kind: 'ply', ply, fen: board.line.moves[ply - 1]!.fen, flip: board.side === 'black' },
    parts: [momentWords(review!.moves[ply - 1]!, told)],
  }));
  if (!review?.analysed) {
    const words = !job ? review && [endedOf(review, review.line.length), NOT_YET].filter(Boolean).join(' ') : job.status === 'failed' ? (job.error ?? 'Stockfish could not look at this game.') : `${jobWords(job)}. You can go through it already.`;
    return [...(words ? [{ id: 'verdict', spot: null, parts: [words] }] : []), ...moments];
  }
  const verdict = [review.verdict, endedOf(review, review.moves.length)].filter(Boolean).join(' ');
  return [...(verdict ? [{ id: 'verdict', spot: null, parts: [verdict] }] : []), ...moments];
}

/** The moves that solve it. Of several that keep the player safe it is the first. */
const answerOf = ({ kind, solution, acceptable }: Puzzle): readonly Move[] => (kind === 'tactic' ? solution : acceptable.slice(0, 1));

/** Whether the player is told numbers. The server has the same rule for what it says of a try (docs/api.md). */
const telling = ({ level }: Known): Telling => ({ numbers: level !== 'new' });

type Went = Pick<Ended, 'result' | 'own' | 'revealed'>;

/**
 * How a puzzle of the set went, or null while that is open. What is kept of it, and counted, is how it went the first time. The
 * one on the board may have been tried once more since, and then the words are about what stands there.
 */
function wentOf({ index, puzzle, progress, set }: PuzzleSession, at: number): Went | null {
  const kept = progress.results[set.puzzles[at]!.id] ?? null;
  const result = kept && index === at && puzzle && puzzle.phase !== 'skipped' ? attemptResult(puzzle) : null;
  return result ? { result, own: ownOf(puzzle!) ?? undefined, revealed: puzzle!.revealed } : kept;
}

/** How a puzzle ended. A better move than the player's own is not told: it can still be looked for. */
function endedWords(puzzle: Puzzle, { result, own, revealed }: Went, tells: Telling): string {
  const answer = formatLine(puzzle.fen, answerOf(puzzle));
  switch (result) {
    // Without a word for it, what was said of a skipped one seems to be about the next.
    case 'skipped': return 'Skipped.';
    case 'solved': return own ? `**Yes.** That is as good as the answer, ${answer}. ${puzzle.explanation}` : `**Yes.** ${puzzle.explanation}`;
    case 'failed': return `Here it is. ${answer}`;
    case 'good':
      if (own?.chances) return goodWords(own.chances, puzzle, { ...tells, over: true, later: own.ply > 0 });
      return revealed ? `You had found a good move. The better one is ${answer}` : 'You found a good move. There was a better one.';
  }
}

/**
 * Each puzzle that is over, at the position it began with. While one is being solved nothing is said that gives it away.
 * What the coach has said of the set in its own words is not said once more.
 */
function aboutPuzzles({ session }: PuzzlesSubject, known: Known, items: readonly TranscriptItem[]): readonly Told[] {
  if (!session) return [];
  const { set } = session;
  const over = set.puzzles.flatMap((puzzle, index): Told[] => {
    const went = wentOf(session, index);
    if (!went) return [];
    const { fen, lead_in: lead, fen_before_lead_in: before } = puzzle;
    const answer = answerOf(puzzle);
    const line = lead && before ? { start: before, moves: [lead, ...answer] } : { start: fen, moves: answer };
    return [{ id: `puzzle ${index}`, spot: { kind: 'ply', ply: index, fen, flip: puzzle.orientation === 'black' }, parts: [endedWords(puzzle, went, telling(known)).trim()], line }];
  });
  const why: readonly Told[] = set.rationale && !saysOfSet(items, set.id) ? [{ id: 'why', spot: null, parts: [set.rationale] }] : [];
  return [...why, ...over].map((row, index) => (index === 0 ? { ...row, begins: set.id } : row));
}

/** Where the player's own games leave the opening, when they do it more than once. */
function habitOf(lesson: Lesson): string | null {
  const start = startHere(lesson);
  if (!start) return null;
  const { leave, move } = start;
  const games = lesson.your_record?.games ?? 0;
  const count = games >= leave.games ? `${leave.games} of ${plural(games, 'game')}` : plural(leave.games, 'game');
  return `You played ${moveName(leave.fen, leave.move.san)} in ${count}. The lesson plays ${moveName(leave.fen, move.san)} there.`;
}

function aboutLesson(lesson: Lesson | null, { drill }: LessonSubject): readonly Told[] {
  if (!lesson) return [];
  const intro: Told = { id: 'intro', spot: null, parts: [[firstSentences(lesson.intro, 2), habitOf(lesson)].filter(Boolean).join('\n\n')] };
  if (!drill) return [intro];
  const { line, at, mistakes } = drill;
  const begin: Told = { id: `drill ${line.id}`, spot: null, parts: [`Now from memory: ${line.name.replace(/^Main (?=line)/, 'the main ').replace(/^If /, 'if ')}. You have ${colorName(lesson.side)}, and I answer.`] };
  if (at < line.moves.length) return [intro, begin];
  // The server asks again the day after a slip.
  const went = mistakes === 0 ? 'That was the whole line, without a slip. It comes back later, to see whether it stayed.' : `That was the whole line, with ${plural(mistakes, 'slip')}. It comes back tomorrow.`;
  return [intro, begin, { id: `drilled ${line.id}`, spot: null, parts: [went] }];
}

function aboutAiGame(board: Board, game: AiGame | null): readonly Told[] {
  if (!game) return [];
  const { start, moves } = board.line;
  const silent = isSilent(game);
  const rows = game.moves.flatMap((move, index): Told[] => {
    const after = moves[index];
    if (!after || (silent && !noteOn(move, start))) return [];
    const before = index === 0 ? start : moves[index - 1]!.fen;
    const color = turnOf(before);
    return [{
      id: `move ${index + 1}`,
      spot: { kind: 'ply', ply: index + 1, fen: after.fen, flip: board.subject.kind === 'ai' && board.subject.mine === 'black' },
      // Stockfish answers in no time.
      speaker: { color, name: moverOf(game, color, index + 1), seconds: move.seconds !== null && move.seconds >= 1 ? move.seconds : null },
      parts: [`${moveName(before, move.san)} ${move.said}`.trim()],
      note: noteOn(move, before),
    }];
  });
  return silent ? [{ id: 'first', spot: null, parts: [SILENT] }, ...rows] : rows;
}

const HELLO = 'Where shall we start? Ask me anything, or move a piece.';

/** The tools that put a game against Stockfish on the board. The coach has said then what it is. */
const SETS_UP: ReadonlySet<string> = new Set(['start_practice_game', 'whats_next']);
const wasSetUp = (items: readonly TranscriptItem[]) => items.some((item) => item.kind === 'assistant' && item.parts.some((part) => part.kind === 'tool' && SETS_UP.has(part.name)));

/** How strong Stockfish is, once that is known. */
function strengthWords(opponent: Opponent, strength: Strength | null): string | null {
  const step = opponent === 'near' ? (strength?.level ?? null) : opponent;
  if (step === null) return null;
  if (step === 1 && !strength?.confidence) return 'You play against Stockfish, a chess program, at the easiest of its 10 steps.';
  if (strength?.level !== step) return `Stockfish plays at step ${step} of 10.`;
  return strength.confidence ? `Stockfish plays at step ${step} of 10 and makes about as many mistakes as you did in your last ${plural(strength.games, 'game')}.` : `Stockfish plays at step ${step} of 10, which suits your level.`;
}

const GOALS = { win: 'You can win this.', draw: 'You can hold this.', queen: 'Bring a pawn to the last row and make a queen. Whoever does it first has won.' } as const;

function aboutPlay(board: Board, { goal, label }: PlaySubject, strength: Strength | null): string | null {
  if (isTwo(board)) return 'White and Black take turns on this board. I say nothing unless you ask me.';
  if (!hasBegun(board) && label === null) return HELLO;
  if (board.opponent !== null) return [goal && GOALS[goal], strengthWords(board.opponent, strength), 'Ask me whenever you like.'].filter(Boolean).join(' ');
  if (board.name !== null && board.line.moves.length > 0) return 'The moves are on the board. Go through them, and ask me about any of them.';
  // Moves from the start without a name are those of the player's own question, which stands there already.
  return board.line.start === START_FEN ? null : 'Here it is. Move the pieces as you like, and ask me anything about it.';
}

const playsOnWords = ({ opponent }: Board, strength: Strength | null): string =>
  ['You play on from here.', opponent && strengthWords(opponent, strength)].filter(Boolean).join(' ');

/** What is said about the board, in the order of the game or the set. `items` is what was said in its thread. */
export function toldOf(board: Board, known: Known, items: readonly TranscriptItem[] = []): readonly Told[] {
  const { lesson, ai, note, strength } = known;
  const { subject } = board;
  const row = (words: string | null): readonly Told[] => (words ? [{ id: 'first', spot: null, parts: [words] }] : []);
  switch (subject.kind) {
    case 'game': return aboutGame(board, subject, known);
    case 'puzzles': return aboutPuzzles(subject, known, items);
    case 'lesson': return aboutLesson(lesson, subject);
    case 'ai': return aboutAiGame(board, ai);
    case 'note': return row(note && note.about);
    // Nobody is asked where to start once something has been said.
    case 'play': {
      // It goes on from a puzzle, and what was said of the set stays over it.
      if (subject.after) return [...aboutPuzzles(subject.after, known, items), { id: 'plays on', spot: null, parts: [playsOnWords(board, strength)] }];
      if (wasSetUp(items) || (items.length > 0 && !hasBegun(board) && subject.label === null)) return [];
      const { start, moves } = board.line;
      // The moves of a game that was pasted came with it.
      const came = { start, first: board.opponent === null && board.name !== null ? (moves[0]?.uci ?? null) : null };
      return row(aboutPlay(board, subject, strength)).map((one) => ({ ...one, board: came }));
    }
    // A lesson on the board speaks in the conversation itself, step by step.
    case 'walk': return [];
  }
}

/**
 * The board of a thread that the talk is about: the one on show, or while that has nothing to say for itself, the first
 * that has. So the moments of a game stay where they are while a second board is looked at.
 */
export function toldBoard({ boards, active }: Pick<Thread, 'boards' | 'active'>): Board {
  const speaks = (board: Board) => setOf(board) !== null || board.subject.kind === 'game' || board.subject.kind === 'lesson' || board.subject.kind === 'ai' || isAnyGame(board);
  const shown = boards.find((board) => board.id === active) ?? boards[0]!;
  return speaks(shown) ? shown : (boards.find(speaks) ?? shown);
}

/** What a thread is, beside its name. Null for one that is only talk. */
export function kindOf(board: Board): string | null {
  switch (board.subject.kind) {
    case 'game': return 'Game';
    case 'puzzles': return 'Puzzles';
    case 'walk': case 'lesson': return 'Lesson';
    case 'ai': return 'AI game';
    case 'note': return 'Encyclopedia';
    case 'play': return board.subject.after ? 'Puzzles' : isAgainst(board) && (board.subject.label !== null || board.line.moves.length > 0) ? 'Game' : null;
  }
}

// ---------- the last words ----------

const waitsAt = (board: Board, { walk }: WalkSubject): string | null => {
  if (walk?.status !== 'paused') return null;
  const [, turn, , , , number] = fenAt(board.line).split(' ');
  // A position counts its next move, and the last one is the one they are at.
  return `We are at move ${Math.max(1, Number(number) - (turn === 'w' ? 1 : 0))}. Go on when you like.`;
};

function judgedWords(judged: TriedMove, from: string): string {
  const words = aboutMove(moveName(from, judged.san), judged.comment);
  if (judged.played) return `${words} That is what was played in the game.`;
  const grade = gradeOf(judged);
  return isBad(grade) ? words : `**${isBest(grade) ? 'Yes' : 'Good'}.** ${words}`;
}

/** There is nothing to put on the board any more, and more of the same is one press away. */
const GONE = {
  game: 'I no longer have this game. Choose another one, or paste this one again.',
  puzzles: 'I no longer have these puzzles. Choose others, or tell me what you want to practise.',
  lesson: 'I no longer have this lesson. Choose another one, or tell me what you want to learn.',
  walk: 'I no longer have this lesson. Choose another one, or tell me what you want to learn.',
  ai: 'I no longer have this game. Choose another one, or start a new one.',
  play: null,
  note: null,
} as const;

/** How it stands now, after everything else that was said. It goes when it is no longer so. */
export function standsOf(board: Board, known: Known): Told | null {
  const { subject, trial } = board;
  const row = (words: string | null): Told | null => (words ? { id: 'stands', spot: null, parts: [words] } : null);
  if (known.gone) return row(GONE[subject.kind]);
  switch (subject.kind) {
    case 'walk': return row(waitsAt(board, subject));
    case 'game': return row(trial?.judged && trial.retryOf !== null ? judgedWords(trial.judged, trial.line.start) : null);
    case 'puzzles': return aboutTry(board, known) ?? row(subject.session && scoreWords(subject.session, known.again?.after_days ?? null, Date.now()));
    case 'ai': return row(known.ai && endOf(known.ai, board.line));
    case 'play': {
      const end = row(endOfPlay(board, known.level));
      const parts = end && known.costs ? [...end.parts, costWords(known.costs, telling(known))] : end?.parts;
      return end ? { ...end, parts: parts!, ended: playFen(board) } : row(known.lost && lossWords(known.lost));
    }
    case 'lesson': case 'note': return null;
  }
}

/**
 * What the last try at the puzzle did: a good one for as long as the player is asked how to go on, and a bad one for as long
 * as the puzzle waits for another. What Stockfish in the browser says of it is there first, and why comes from the server.
 */
function aboutTry(board: Board, known: Known): Told | null {
  const { miss, noMiss } = known;
  const state = sessionOf(board)?.puzzle;
  if (!state) return null;
  const { puzzle, phase, other, ply, fen, wrongMoves } = state;
  const tried = { puzzle: puzzle.id, count: wrongMoves.length };
  const row = (parts: readonly (string | null | undefined)[]): Told => ({ id: 'stands', spot: null, parts: [parts.filter(Boolean).join(' ')], tried });
  if (phase === 'choosing' && other?.chances) return { ...row([goodWords(other.chances, puzzle, { ...telling(known), over: false, later: ply > 0 })]), ended: fen };
  const last = missOf(board);
  // Who has been told what it did to the chance hears the reason after it, and nothing more where there is none.
  const said = last && miss?.uci === last.uci ? (last.chances ? miss.why : miss.comment) : null;
  const why = last && said ? aboutMove(moveName(last.fen, last.san), said) : noMiss;
  return last && (last.chances || why) ? row([last.chances && badWords(last.chances, telling(known)), why]) : null;
}

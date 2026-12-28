// The answers the app offers by itself, where the coach has offered none: what can come after a moment of a game or a
// puzzle, what a wrong try runs into, and two or three questions that fit what is on the board. Each is there because of a
// fact, and not because it often fits. Pure.
import { Chess, type Color as ChessColor, type Square } from 'chess.js';

import type { GameReview, Lesson, LessonLine, Path, PathDo, TrainingOptions, WrongMoveAnswer } from '@/api/types';
import type { TranscriptItem } from '@/features/chat/chatReducer';
import { isFinished } from '@/features/puzzle/puzzleMachine';

import { countWord } from '../format';
import { inSentence, lineToDrill, nextOf, stepNow } from '../library/lessons/shelf';
import type { Resource } from '../resource';
import { gradeOf, hasBetter, isBad, isBest, momentsOf } from '../reviewModel';
import { fenAt, moveName } from '../store/line';
import type { Board, Choice, Choices, GameSubject, LessonSubject, PuzzlesSubject, Thread } from '../store/model';
import { isAgainst, isGame, owesMove, playEnding } from '../store/play';
import { canPlayOn, missOf } from '../store/subjects';
import { walkOf, walkQuestion } from '../store/walk';
import { aiOffers, type AiOffer } from './aiTalk';
import { withLesson } from './pieces';
import type { Known } from './told';
import { MOST_PUZZLES } from './ways';

/** A move, the position it was played in and the move that led there: what the server is asked about a sacrifice. */
export interface Sacrifice {
  readonly fen: string;
  readonly uci: string;
  readonly before: { readonly lead_in: string; readonly fen_before_lead_in: string } | null;
}

/** What pressing an answer does in the app. Without one its words go to the coach. */
export type Act =
  /** To this move of the game. */
  | { readonly kind: 'go'; readonly ply: number }
  /** Another go at this move of the game. */
  | { readonly kind: 'again'; readonly ply: number }
  /** What was better than this move of the game, on the board. */
  | { readonly kind: 'better'; readonly ply: number }
  /** The puzzles made from this game. */
  | { readonly kind: 'puzzles'; readonly game: string }
  /** Puzzles on the kind of mistake this move was. */
  | { readonly kind: 'idea'; readonly pattern: string; readonly game: string; readonly ply: number }
  /** Stockfish looks at this game. */
  | { readonly kind: 'look'; readonly game: string }
  /** The game that was pasted on this board is kept, and looked at. */
  | { readonly kind: 'keep' }
  /** A lesson on an opening of the book. */
  | { readonly kind: 'opening'; readonly name: string; readonly title: string }
  /** Against Stockfish, from the position on the board. */
  | { readonly kind: 'play' }
  | { readonly kind: 'games' }
  | { readonly kind: 'progress' }
  /** The page where a set is put together. */
  | { readonly kind: 'newSet' }
  /** A move that loses a piece: taken back, left as it is, or left and nothing said of the next one. */
  | { readonly kind: 'takeBack' | 'letStand' | 'noWarnings' }
  /** Stockfish, which did not start. */
  | { readonly kind: 'start' }
  /** What the last try runs into, on the board. */
  | { readonly kind: 'happens' }
  /** The answer to a puzzle that ended with another good move, on the board. */
  | { readonly kind: 'solution' }
  /** Against Stockfish from where the puzzle ended, on the same board. */
  | { readonly kind: 'playOn' }
  /** What happens when the piece is taken, and when it is not. */
  | { readonly kind: 'brilliant'; readonly move: Sacrifice }
  /** To another board of this thread. */
  | { readonly kind: 'board'; readonly id: string }
  /** The game between AIs on the board goes on, or ends. */
  | { readonly kind: 'tell'; readonly what: 'resume' | 'stop' }
  /** The note as a lesson on the board. */
  | { readonly kind: 'teach'; readonly note: string; readonly title: string }
  /** A line of the opening lesson: to be played from memory, or to look at. */
  | { readonly kind: 'drill'; readonly line: LessonLine }
  | { readonly kind: 'line'; readonly lesson: Lesson; readonly line: LessonLine }
  /** The page of an opening lesson, with all its lines. */
  | { readonly kind: 'lesson'; readonly id: string }
  /** A move that was drawn on the board, where it is the player's to find. */
  | { readonly kind: 'move'; readonly uci: string }
  /** Something that a step of the player's path opens. */
  | { readonly kind: 'path'; readonly what: PathDo };

export interface Offer extends Choice {
  readonly act?: Act;
}

export interface Offers extends Choices {
  readonly options: readonly Offer[];
}

const say = (label: string, message = label): Offer => ({ label, message, detail: null, start: null });
const does = (label: string, act: Act): Offer => ({ ...say(label), act });

/** Whether the player has asked this about this position already. */
const wasAsked = (items: readonly TranscriptItem[], fen: string, words: string) => items.some((item) => item.kind === 'user' && item.text === words && item.board?.fen === fen);

/** For the talk of a phone, which says at its head that Stockfish did not start. Elsewhere the button is on the scoresheet beside it. */
export const startOffers = (board: Board, down: boolean): Offers | null => (down && owesMove(board) ? { prompt: null, options: [does('Try again', { kind: 'start' })] } : null);

const HAPPENS = does('Show me what happens', { kind: 'happens' });
/** In a puzzle it is said that the move is bad, and what is missing is why. */
const WHY_BAD = does('Show me why', { kind: 'happens' });
const PLAY_ON = does('Play on from here', { kind: 'playOn' });
const WHY_BRILLIANT = 'Why is it brilliant?';

/** The move before it, which says whether taking is taking back. */
const before = (lead: string | null | undefined, fen: string | null | undefined): Sacrifice['before'] => (lead && fen ? { lead_in: lead, fen_before_lead_in: fen } : null);

/** A lesson on the opening that was played, by the name of the whole opening and not of the line in it. */
function openingOf(review: GameReview | null): readonly Offer[] {
  const name = review?.opening_played;
  if (!name) return [];
  const title = `The ${name.split(':')[0]}`;
  return [does(`Teach me the ${name.split(':')[0]}`, { kind: 'opening', name, title })];
}

/** A game that Stockfish has not looked at. */
function beforeAnalysis({ id }: GameSubject, { review, job, analyses }: Known, ply: number): Offers | null {
  const look = analyses && (!job || job.status === 'failed') ? [does(job ? 'Try it again' : 'Look at it now', { kind: 'look', game: id })] : [];
  const options = [...look, ...(ply === 0 ? openingOf(review) : [])];
  return options.length === 0 ? null : { prompt: null, options };
}

/** So many can be read at a glance. The coach can offer more, because it knows what it has asked. */
const MOST = 3;

/** On to the next moment, and after the last to the first that was not on the board yet. */
function onward(toSee: GameSubject['toSee'], moments: readonly number[], ply: number): readonly Offer[] {
  const next = moments.find((one) => one > ply);
  if (next !== undefined) return [does(ply < moments[0]! && toSee?.length === moments.length ? 'Show me the first moment' : 'Next moment', { kind: 'go', ply: next })];
  const missed = moments.findIndex((one) => one !== ply && toSee?.includes(one));
  return missed === -1 ? [] : [does(`Show me moment ${missed + 1}`, { kind: 'go', ply: moments[missed]! })];
}

const better = (ply: number): Offer => does('What was better?', { kind: 'better', ply });
const again = (label: string, ply: number): Offer => does(label, { kind: 'again', ply });

/** Where there is nothing left to look at in a game. */
const afterGame = ({ id }: GameSubject, review: GameReview): readonly Offer[] => [
  ...(review.moves.some(({ puzzles }) => puzzles.length > 0) ? [does('Puzzles from this game', { kind: 'puzzles', game: id })] : []),
  does('Play it on from here', { kind: 'play' }),
  does('Look at another game', { kind: 'games' }),
  ...openingOf(review),
];

function afterMoment(subject: GameSubject, review: GameReview, ideas: Known['ideas'], ply: number, fen: string, items: readonly TranscriptItem[]): Offers | null {
  const { id, toSee, told = [] } = subject;
  const moments = momentsOf(review);
  const on = onward(toSee, moments, ply);
  const at = moments.indexOf(ply);
  if (at === -1) {
    // While the moves are still those of the book, and before the first of them.
    const opening = ply === 0 || review.moves[ply - 1]?.mark === 'book' ? openingOf(review) : [];
    const options = [...on, ...opening];
    return options.length === 0 ? null : { prompt: null, options };
  }
  const move = review.moves[ply - 1]!;
  const bad = isBad(gradeOf(move));
  const lead = review.moves[ply - 2];
  const why =
    move.mark === 'brilliant'
      ? does(WHY_BRILLIANT, { kind: 'brilliant', move: { fen: move.fen_before, uci: move.uci, before: before(lead?.uci, lead?.fen_before) } })
      : // The coach is told the move by name: "it" was taken for what is best now, and the answer to a blunder was "It isn't bad".
        say(bad ? 'Why is it bad?' : 'Why is it good?', `Why is ${moveName(move.fen_before, move.san)} ${bad ? 'bad' : 'good'}?`);
  // More of them can come while Stockfish looks at the game, so none is the last yet.
  const last = on.length === 0 && review.analysed;
  const mistake = review.moments.find((one) => one.ply === ply)?.pattern;
  const mine = bad && move.by === 'you';
  const idea = mine ? ideas.find(({ title }) => title === mistake) : undefined;
  return {
    prompt: !review.analysed ? `Moment ${at + 1}` : moments.length === 1 ? null : `Moment ${at + 1} of ${moments.length}`,
    // Another go at one's own move is on the pill.
    options: [
      ...(mine && hasBetter(move) && !told.includes(ply) ? [better(ply)] : []),
      ...(wasAsked(items, fen, why.message) ? [] : [why]),
      ...on,
      ...(idea && !last ? [does('Puzzles on this idea', { kind: 'idea', pattern: idea.pattern, game: id, ply })] : []),
      ...(last ? afterGame(subject, review) : []),
    ],
  };
}

/** Whether this is what is over on the board: a game from the same position with the same name, or puzzles on the same idea. */
function isOf({ subject, line }: Board, what: PathDo): boolean {
  if (what.kind === 'play') return subject.kind === 'play' && subject.label === what.start.title && line.start === what.start.fen;
  if (what.kind !== 'puzzles' || subject.kind !== 'puzzles') return false;
  const { theme, title } = 'theme' in what.start ? what.start : {};
  const puzzles = subject.session?.set.puzzles ?? [];
  // A mixed set has the name of its step, with a number after it when there was one before.
  if (title) return subject.session?.set.title.replace(/ \(\d+\)$/, '') === title;
  return theme !== undefined && puzzles.length > 0 && puzzles.every(({ themes }) => themes.includes(theme));
}

/** What the player's path goes on with after what it began here: the next thing of the same step, or else the next step. Any set leads on to it. */
function alongPath(board: Board, path: Path | null): readonly Offer[] {
  const played = board.subject.kind === 'play';
  const step = path?.steps.find((one) => one.do.some((what) => isOf(board, what)));
  if (played && !step) return [];
  const own = step && nextOf(step);
  // A game that is not done with yet is offered once more anyway. Of the puzzles there are others.
  if (own) return played && isOf(board, own) ? [] : [does(`Next: ${own.label.replace(/^(?:The lesson|Play): /, '').replaceAll(': ', ', ')}`, { kind: 'path', what: own })];
  const after = stepNow(path);
  const what = after && after !== step ? nextOf(after) : null;
  return what ? [does(`Next step: ${after!.title.replace(/[.?]$/, '')}`, { kind: 'path', what })] : [];
}

/** Every puzzle of the set was on the board. */
const isDone = ({ subject }: Pick<Board, 'subject'>): boolean => subject.kind === 'puzzles' && subject.session !== null && !subject.session.puzzle && !subject.session.set.endless;

/** There is nothing left to solve: the set is over, or the one puzzle that it has. */
export function isThrough(board: Pick<Board, 'subject'>): boolean {
  const session = board.subject.kind === 'puzzles' ? board.subject.session : null;
  return isDone(board) || (session?.set.puzzles.length === 1 && !session.set.endless && session.puzzle !== null && isFinished(session.puzzle));
}

/** One sitting of the puzzles that are due. Those of this set were skipped a moment ago, and are not asked again at once. */
function comingBack({ session }: PuzzlesSubject, again: TrainingOptions['again'] | null): readonly Offer[] {
  if (!again?.first || session?.set.puzzles.some(({ id }) => id === again.first!.puzzle_id)) return [];
  const count = Math.min(again.due, MOST_PUZZLES);
  const label = `Next: ${countWord(count)} that ${count === 1 ? 'comes' : 'come'} back today`;
  return [does(label, { kind: 'path', what: { kind: 'puzzles', label, done: false, start: { count, again: true } } })];
}

/** What the server says of what comes after a set. Where it is only read again, or could not be read, what was known before stands. */
export const nextKnown = (training: Resource<TrainingOptions>, path: Resource<Path>): Pick<Known, 'again' | 'path' | 'coming'> => ({
  again: training.data?.again ?? null,
  path: path.data,
  coming: [training, path].some(({ data, error, loading, old }) => loading && (old || (data === null && error === null))),
});

/**
 * The one thing to do after a set: a set that was made for it, the puzzles that are due, because those get worse by waiting,
 * what was left in this thread for the set, and then what is next on the player's path. Undefined while the server has not
 * said what is due and what is next, now that the last puzzle counts.
 */
export function afterSet(board: Board, { again, path, coming }: Pick<Known, 'again' | 'path' | 'coming'>, thread: Pick<Thread, 'boards' | 'active'>): Offer | null | undefined {
  if (board.subject.kind !== 'puzzles') return null;
  const [made] = newSet(thread, board);
  if (made) return made;
  if (coming || board.subject.session?.pendingAttempt) return undefined;
  return [...comingBack(board.subject, again), ...waiting(thread, board), ...alongPath(board, path)][0] ?? null;
}

function afterPuzzle(board: Board, subject: PuzzlesSubject, fen: string, items: readonly TranscriptItem[]): Offers | null {
  const { session } = subject;
  if (isDone(board)) return { prompt: null, options: [say('Three more like these'), does('Put a set together', { kind: 'newSet' })] };
  const state = session?.puzzle;
  if (!state || !isFinished(state) || state.phase === 'skipped') return null;
  const { puzzle } = state;
  const on = canPlayOn(state) && board.line.cursor === board.line.moves.length ? [PLAY_ON] : [];
  if (state.phase === 'good') return { prompt: null, options: [does('Show me the better one', { kind: 'solution' }), ...on] };
  const uci = puzzle.solution[0]?.uci;
  const why =
    puzzle.brilliant && uci
      ? does(WHY_BRILLIANT, { kind: 'brilliant', move: { fen: puzzle.fen, uci, before: before(puzzle.lead_in?.uci, puzzle.fen_before_lead_in) } })
      : say('Why does it work?');
  return { prompt: null, options: [...(wasAsked(items, fen, why.message) ? [] : [why]), ...on, say('Three more like it')] };
}

/** Another try at a move of the game, once Stockfish has looked at it. */
function afterTry({ trial, subject, from }: Board, review: GameReview | null): Offers | null {
  if (!trial?.judged || trial.retryOf === null) return null;
  const { retryOf: ply, judged } = trial;
  const grade = gradeOf(judged);
  const game = subject.kind === 'game' ? subject : null;
  const on = game && review ? onward(game.toSee, momentsOf(review), ply) : [];
  const back = from === 'progress' ? [does('Back to Progress', { kind: 'progress' })] : [];
  if (isBest(grade) && !judged.played) {
    const next = on.length > 0 || !game || !review ? on : afterGame(game, review);
    const options = [...back, ...next];
    return options.length === 0 ? null : { prompt: null, options };
  }
  const move = review?.moves[ply - 1];
  return {
    prompt: null,
    options: [
      ...(judged.reply_line.length > 0 && !judged.played && isBad(grade) ? [HAPPENS] : []),
      again('Let me try another move', ply),
      ...(move && hasBetter(move) && !game?.told?.includes(ply) ? [better(ply)] : []),
      ...(isBad(grade) ? [] : on),
      ...back,
    ],
  };
}

/** A set that was made in this thread since the board that is on show, and that nobody has begun. */
function newSet({ boards }: Pick<Thread, 'boards'>, board: Board): readonly Offer[] {
  const since = boards.slice(boards.indexOf(board) + 1);
  const set = since.find(({ subject }) => subject.kind === 'puzzles' && subject.done === 0 && Object.keys(subject.session?.progress.results ?? {}).length === 0);
  return set ? [does('Start them', { kind: 'board', id: set.id })] : [];
}

/** What was left half way on another board of this thread: a lesson, and after the last puzzle of a set a game. */
function waiting(thread: Pick<Thread, 'boards' | 'active'>, board: Board): readonly Offer[] {
  const lesson = walkOf(thread);
  const game = isThrough(board) ? thread.boards.findLast((one) => isGame(one) && one.line.moves.length > 0) : undefined;
  return [
    ...(lesson && lesson.id !== board.id ? [does(backTo(lesson, board), { kind: 'board', id: lesson.id })] : []),
    ...(game ? [does('Back to your game', { kind: 'board', id: game.id })] : []),
  ];
}

const runsInto = (board: Board, miss: WrongMoveAnswer | null): boolean => {
  const last = missOf(board);
  return last !== null && miss?.uci === last.uci && miss.line.length > 1;
};

/**
 * What the coach has offered, beside a puzzle that waits for another try. What the last one runs into comes first there: a clue
 * is about the next try, and does not take the reason for this one away.
 */
export function withWhy(asked: Offers, board: Board, miss: WrongMoveAnswer | null): Offers {
  if (board.show || board.trial || !runsInto(board, miss)) return asked;
  return { ...asked, options: [WHY_BAD, ...asked.options].slice(0, MOST) };
}

const ofAiGame = (one: AiOffer): Offer => (one.kind === 'say' ? say(one.label) : does(one.label, one));

const only = (offer: Offer): Offers => ({ prompt: null, options: [offer] });

function onBoard(board: Board, known: Known, items: readonly TranscriptItem[]): Offers | null {
  const { review, miss, note, ai, ideas, analyses } = known;
  const { subject, line, side } = board;
  if (board.trial) return afterTry(board, review);
  if (board.retry !== null) return null;
  const fen = fenAt(line);
  switch (subject.kind) {
    case 'game':
      if (!subject.ready || known.gone) return null;
      return review && review.moves.length > 0 ? afterMoment(subject, review, ideas, line.cursor, fen, items) : beforeAnalysis(subject, known, line.cursor);
    case 'puzzles':
      return runsInto(board, miss) ? only(WHY_BAD) : afterPuzzle(board, subject, fen, items);
    case 'walk':
      return walkQuestion(board) !== null && subject.reply?.result === 'wrong' && subject.reply.line.length > 1 ? only(HAPPENS) : null;
    case 'note':
      return note && subject.answer === null ? only(does('Teach me this', { kind: 'teach', note: subject.id, title: note.title })) : null;
    case 'lesson':
      return known.lesson && aboutLesson(subject, known.lesson);
    case 'ai': {
      const offers = aiOffers(board, ai, (words) => wasSaid(items, words));
      return offers.length > 0 ? { prompt: null, options: offers.map(ofAiGame) } : null;
    }
    case 'play': {
      if (isAgainst(board) && playEnding(board) !== null) {
        const options = [...alongPath(board, known.path), ...(line.moves.length < WORTH_A_LOOK || wasSaid(items, COSTLY) ? [] : [say(COSTLY)])];
        return options.length === 0 ? null : { prompt: null, options };
      }
      if (subject.pasted !== null) return analyses ? only(does('Keep it and look at it', { kind: 'keep' })) : null;
      if (items.length > 0 || line.moves.length > 0 || subject.after) return null;
      const questions = questionsAbout(fen, side);
      return questions.length === 0 ? null : { prompt: null, options: questions.map((words) => say(words)) };
    }
  }
}

/** From one line of an opening lesson to the next: read it, play it from memory, and go on. */
function aboutLesson({ drill, branch }: LessonSubject, lesson: Lesson): Offers | null {
  const all = does('All its lines', { kind: 'lesson', id: lesson.id });
  if (drill) {
    if (drill.at < drill.line.moves.length) return null;
    const next = lineToDrill(lesson.lines.filter((line) => line.id !== drill.line.id), []);
    return { prompt: null, options: [...(next ? [does(`Play the next one: ${next.name}`, { kind: 'drill', line: next })] : []), all] };
  }
  const now = lesson.lines.find((line) => line.id === branch);
  const others = lesson.lines.filter((line) => line !== now);
  return { prompt: null, options: [...(now ? [does('Let me play this line from memory', { kind: 'drill', line: now })] : []), ...others.slice(0, now ? 1 : 2).map((line) => does(line.name, { kind: 'line', lesson, line })), all] };
}

const COSTLY = 'Which of my moves cost the most?';
/** Moves of both sides together. In a shorter game none cost the most, and the coach has no answer. */
const WORTH_A_LOOK = 10;
const wasSaid = (items: readonly TranscriptItem[], words: string) => items.some((item) => item.kind === 'user' && item.text === words);

/** In a lesson the way back under the board says "Back to the lesson" too, and leads to the one on show. */
const backTo = ({ subject }: Board, from: Board): string => (from.subject.kind === 'walk' && subject.kind === 'walk' ? `Back to ${inSentence(subject.title)}` : 'Back to the lesson');

/**
 * What the app offers on this board, until something is said. A lesson that waits on another board of the thread is
 * always one press away, and after the last puzzle of a set a game that was left for it. Null when there is nothing to add,
 * and three at most.
 */
export function offersOf(board: Board, known: Known, thread: Pick<Thread, 'boards' | 'active' | 'chat'>): Offers | null {
  if (board.show) return null;
  const offers = withLesson(onBoard(board, known, thread.chat.items), thread.chat.items);
  const set = newSet(thread, board);
  const next = isDone(board) ? afterSet(board, known, thread) : null;
  // The first of them would be another one a moment later.
  if (next === undefined) return null;
  const start = next ? [next] : set;
  const back = waiting(thread, board).filter(({ label }) => label !== next?.label);
  // Nobody is offered more of what waits already.
  const rest = (offers?.options ?? []).filter(({ label }) => set.length === 0 || !label.startsWith('Three more'));
  const options = [...start, ...rest.slice(0, Math.max(0, MOST - start.length - back.length)), ...back];
  return options.length === 0 ? null : { prompt: offers?.prompt ?? null, options };
}

// ---------- a position ----------

const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' } as const;
const WORTH = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 } as const;

/** Two or three questions that fit a position, seen from the player's side. None for the start of a game or its end. */
export function questionsAbout(fen: string, side: 'white' | 'black'): readonly string[] {
  const chess = new Chess(fen);
  if (chess.isGameOver() || chess.moves().length === 0) return [];
  const mine: ChessColor = side === 'white' ? 'w' : 'b';
  const theirs: ChessColor = mine === 'w' ? 'b' : 'w';
  const myMove = chess.turn() === mine;
  const pieces = chess.board().flat().flatMap((piece) => (piece ? [piece] : []));
  if (pieces.length === 32 && chess.moveNumber() === 1 && chess.turn() === 'w') return [];
  const hangs = (square: Square, by: ChessColor, owner: ChessColor) => chess.attackers(square, by).length > 0 && chess.attackers(square, owner).length === 0;
  const dearest = (owner: ChessColor, by: ChessColor) => pieces.filter(({ color, type, square }) => color === owner && type !== 'k' && hangs(square, by, owner)).sort((a, b) => WORTH[b.type] - WORTH[a.type])[0];
  const loose = dearest(mine, theirs);
  const free = dearest(theirs, mine);
  const others = theirs === 'w' ? 'White' : 'Black';
  const found = [
    chess.isCheck() && myMove ? 'What is the best way out of check?' : null,
    loose ? `Is my ${NAMES[loose.type]} on ${loose.square} in danger?` : null,
    free && myMove && !chess.isCheck() ? `Can I take the ${NAMES[free.type]} on ${free.square}?` : null,
    myMove && chess.moves().some((san) => san.startsWith('O-O')) ? 'Should I castle now?' : null,
    pieces.length <= 7 ? 'Is this ending won?' : 'Who is better, and why?',
    myMove ? 'What is my plan here?' : `What does ${others} want here?`,
  ];
  return found.filter((words) => words !== null).slice(0, 3);
}

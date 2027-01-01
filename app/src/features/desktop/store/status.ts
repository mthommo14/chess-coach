// What is said beside the board: who has the pieces, whose turn it is, and what the coach is asked about. Pure.
import type { AiGame, Color, GameReview } from '@/api/types';
import { checkSquare } from '@/features/board/pieces';
import { isFinished, type PuzzleState } from '@/features/puzzle/puzzleMachine';
import { goodName } from '@/features/puzzle/worth';

import { endingWords, pauseWords, wonBy } from '../aiModel';
import { riskTitle } from '../board/play/risk';
import { drillTurn } from '../drill';
import { isAsked, isLeading, pointOf } from './layers';
import { endingOf, fenAt, moveName, nameAt, showName, shownFen, shownLine } from './line';
import { colorName, other, START_FEN, turnOf, type AiSubject, type Board, type LibraryView, type Show } from './model';
import { AGAINST, isAgainst, isGame, isTwo, opponentStep, owesMove, playEnding, playFen, winnerOf } from './play';
import { drillOf, isMyAiGame, isMyAiMove, isUnsolved, missOf } from './subjects';
import { phaseOf, walkQuestion } from './walk';

/** Who can move the pieces: the player, the player because something asks them to, or the coach. */
type Controller = 'you' | 'both' | 'coach';

export function controllerOf(board: Board): Controller {
  const { trial } = board;
  if (board.show) return 'coach';
  if (trial) return trial.find && trial.line.moves.length === trial.lead ? (isAsked(trial) ? 'both' : 'coach') : 'you';
  const phase = phaseOf(board);
  if (phase === 'showing') return 'coach';
  return phase === 'asking' || phase === 'looking' ? 'both' : 'you';
}

/** A fact in the place of the engine. `since` when it is something that takes time. */
export interface Fact {
  readonly says: string;
  readonly since: string | null;
}

export interface Strip {
  readonly who: Controller;
  /** The colour of the square before the words, or none. */
  readonly side: Color | null;
  readonly left: string;
  /** `engine` is the evaluation with its best line. */
  readonly right: 'engine' | Fact | null;
}

const LOADING = { play: '', game: 'Getting the game', puzzles: 'Getting the puzzles', lesson: 'Getting the lesson', walk: 'Getting the lesson', ai: 'Getting the game', note: '' } as const;

/** Whether what the board is for has yet to arrive. */
export function isLoading({ subject }: Board): boolean {
  switch (subject.kind) {
    case 'game':
      return !subject.ready;
    case 'puzzles':
      return subject.session === null && subject.waits === null;
    case 'lesson':
      return subject.branch === null;
    case 'walk':
      return subject.walk === null;
    case 'ai':
      return subject.status === null;
    case 'play':
    case 'note':
      return false;
  }
}

const GONE = { game: 'This game is no longer here', puzzles: 'These puzzles are no longer here', lesson: 'This lesson is no longer here', walk: 'This lesson is no longer here', ai: 'This game is no longer here' } as const;

/**
 * What the board is for cannot come any more: the server does not have it. A game with its moves on the board can still be
 * too new for the server, unless it was looked at before. A board of its own or of a note needs nothing from it.
 */
export const isGone = (board: Board, missing: boolean): boolean =>
  missing && board.subject.kind in GONE && (board.subject.kind !== 'game' || board.subject.moments !== null || isLoading(board));

/** What the board is for could not be read and nothing of it is here: the words for it. Null when there is nothing to say. */
export const failedOf = (board: Board, error: string | null): string | null => (isLoading(board) ? error : null);

const ENDINGS = { checkmate: 'Checkmate', stalemate: 'Stalemate', draw: 'Draw', time: 'Time is up', resigned: 'You gave up', queen: 'The first queen' } as const;
/** The themes that say that the answer wins. */
const WINS = /^(crushing|advantage|mate)/;

const fact = (says: string, since: string | null = null): Fact => ({ says, since });
const toMove = (fen: string) => `${colorName(turnOf(fen))} to move`;

const NO_ENGINE = fact('Best move hidden until you solve it');

/** A set that says in its title what there is to find. */
const MATE_IN_ONE = /\b(?:check)?mate in (?:one|1)\b/i;

const MISSED = 'Not that one. Your move';
/** One move of the answer was found, and there are more. */
const FOUND = 'Right. Your move';
const LOOKING = 'Looking at your move';
/** The good move was taken back to look for it. */
const BETTER = 'Find the better one';

/** What there is to find in a puzzle, in words that fit at the head of the sheet of a phone 360 wide. */
function asksFor({ kind, acceptable, themes, orientation }: PuzzleState['puzzle'], set: string): string {
  const side = colorName(orientation);
  if (kind === 'safe_move' && acceptable.length > 1) return `${side} has ${acceptable.length} right moves`;
  if (MATE_IN_ONE.test(set) && themes.includes('mateIn1')) return `${side} mates in one move`;
  return themes.some((theme) => WINS.test(theme)) ? `${side} to play and win` : `${side} to play`;
}

/** What is said beside the board from try to try, until the puzzle is over or a good move asks how to go on. */
export function saidInPuzzle({ subject }: Board): readonly string[] {
  const { puzzle = null, set } = (subject.kind === 'puzzles' && subject.session) || {};
  return puzzle && set && puzzle.phase !== 'choosing' && !isFinished(puzzle) ? [asksFor(puzzle.puzzle, set.title), MISSED, FOUND, LOOKING, BETTER] : [];
}

function aboutPuzzle(state: PuzzleState, missed: boolean, set: string): Pick<Strip, 'left' | 'right'> {
  const { puzzle, phase, ply, revealed, other, good, fen } = state;
  if (isFinished(state)) {
    const { game, rating } = puzzle;
    const from = game ? fact(`Your game against ${game.opponent}, move ${game.move_no}`) : rating ? fact(`Puzzle rating ${rating}, from a real game`) : null;
    // Also where it was given up after a good move.
    const over = phase === 'failed' ? 'The answer' : good && phase !== 'solved' ? goodName(other?.chances) : phase === 'skipped' ? 'Skipped' : isMated(fen) ? 'Checkmate' : 'Solved';
    return { left: over, right: from };
  }
  const right = revealed ? 'engine' : NO_ENGINE;
  switch (phase) {
    case 'revealing': return { left: 'The answer', right };
    case 'weighing': return { left: LOOKING, right };
    case 'choosing': return { left: goodName(other?.chances), right };
    default: return { left: missed ? MISSED : other ? BETTER : ply > 0 ? FOUND : asksFor(puzzle, set), right };
  }
}

/** A puzzle about a mate can be solved by another way to win, and then nobody is mated yet. */
const isMated = (fen: string): boolean => endingOf({ start: fen, moves: [], cursor: 0 }) === 'checkmate';

const HIDDEN = fact('Best move hidden while you play');
/** Whether it says that something of Stockfish's is kept back, which is no news to who has turned it off. */
export const isKeptBack = (right: Fact): boolean => right === NO_ENGINE || right === HIDDEN;
/** The browser's Stockfish is not there, so neither its move nor a hint can come until it is started again. */
export const NO_STOCKFISH = fact('Stockfish did not start');

/** A game between AIs: whose move it is on the board, and at its newest move what goes on there. */
function aboutAiGame(board: Board, subject: AiSubject, ai: AiGame | null): Pick<Strip, 'side' | 'left' | 'right'> {
  const { line } = board;
  const side = turnOf(fenAt(line));
  const right = isMyAiGame(board) ? HIDDEN : 'engine';
  const says = (left: string) => ({ side: null, left, right }) as const;
  if (isMyAiMove(board)) return { side, left: 'Your move', right };
  if (line.cursor === line.moves.length) {
    switch (subject.status) {
      case 'playing':
        return { side, left: ai?.[side].name ?? `${colorName(side)} to move`, right: fact('thinking', ai?.thinking?.since ?? null) };
      case 'paused':
        return says(pauseWords(ai?.pause ?? null));
      case 'reviewing':
        return says(ai ? `Stockfish is looking at the moves, ${ai.reviewed} of ${ai.moves.length}` : 'Stockfish is looking at the moves');
      case 'done': {
        const winner = ai && wonBy(ai);
        return says([ai && endingWords(ai), winner && `${ai[winner].name} won`].filter(Boolean).join('. ') || subject.title);
      }
    }
  }
  return { side, left: ai?.[side].name ?? `${colorName(side)} to move`, right };
}

const opponentName = (board: Board): string => `Stockfish${opponentStep(board)}`;

/** "Checkmate. You won", or null while the board can be played on. */
export function howItEnded(board: Board): string | null {
  const ending = playEnding(board);
  if (ending === null) return null;
  const winner = winnerOf(board);
  if (winner === null || winner === 'nobody') return ENDINGS[ending];
  if (!isAgainst(board)) return `${ending === 'resigned' ? `${colorName(other(winner))} gave up` : ENDINGS[ending]}. ${colorName(winner)} won`;
  if (ending === 'resigned') return ENDINGS.resigned;
  return `${ENDINGS[ending]}. ${winner === board.side ? 'You' : 'Stockfish'} won`;
}

function aboutPlay(board: Board, down: boolean): Pick<Strip, 'side' | 'left' | 'right'> {
  const { subject, line } = board;
  // On a board of one's own the end is a position like any other. A game that was played stays over while it is looked back at.
  const ended = isAgainst(board) || isTwo(board) || line.cursor === line.moves.length ? howItEnded(board) : null;
  if (ended) return { side: null, left: ended, right: 'engine' };
  if (subject.kind === 'play' && subject.warning) return { side: null, left: riskTitle(subject.warning), right: null };
  const now = line.cursor === line.moves.length;
  const checked = now && checkSquare(playFen(board)) !== null;
  if (isTwo(board)) return { side: turnOf(shownFen(board)), left: `${toMove(shownFen(board))}${checked ? ', and in check' : ''}`, right: null };
  if (isGame(board) && checked && !owesMove(board)) return { side: null, left: 'You are in check. Your move', right: down ? NO_STOCKFISH : HIDDEN };
  const theirs = other(board.side);
  // The bar says who thinks. Here it would come and go with every move.
  if (isGame(board)) return { side: theirs, left: opponentName(board), right: down ? NO_STOCKFISH : HIDDEN };
  return { side: turnOf(shownFen(board)), left: toMove(shownFen(board)), right: 'engine' };
}

export const SHOWING = 'The coach is showing you';

/** A line of the coach. It says that it stands still, or somebody waits for the next move of it. */
function showing(show: Show): string {
  const { at, steps, playing } = show;
  if (playing || steps.length === 0) return SHOWING;
  if (at === steps.length) return 'That is the whole line';
  return at === pointOf(show) ? 'Here is the point. Play on?' : 'Go on when you like.';
}

/** What is going on on the board: `left` for the words of the pill, and `right`, the engine or a fact, for Stockfish's place on the scoresheet. */
export function stripOf(board: Board, { review = null, ai = null, gone = false, failed = null, down = false, left = false }: { readonly review?: GameReview | null; readonly ai?: AiGame | null; readonly gone?: boolean; /** Why what it is for is not here (`failedOf`). */ readonly failed?: string | null; /** The browser's Stockfish did not start. */ readonly down?: boolean; /** Seen from a page, and not in its thread. */ readonly left?: boolean } = {}): Strip {
  const who = controllerOf(board);
  const { subject, trial, line } = board;
  const fen = shownFen(board);
  const strip = (left: string, right: Strip['right'] = isUnsolved(board) ? NO_ENGINE : 'engine', side: Color | null = null): Strip => ({ who, side, left, right });

  if (board.show) return strip(showing(board.show));
  if (trial) {
    if (isLeading(trial)) return strip(SHOWING, null);
    return trial.find && isAsked(trial) ? strip(`Your move. ${trial.find.prompt ?? ''}`.trim(), null) : strip('Just trying. Nothing here counts.');
  }
  if (gone) return { who: 'you', side: null, left: GONE[subject.kind as keyof typeof GONE], right: null };
  if (failed !== null) return { who: 'you', side: null, left: failed, right: null };
  if (isLoading(board)) return strip(LOADING[subject.kind], null);
  if (board.caption) return strip(board.caption.left, board.caption.right === null ? 'engine' : fact(board.caption.right));
  switch (subject.kind) {
    case 'play':
      return { who, ...aboutPlay(board, down) };
    case 'game':
      if (board.retry !== null) return strip(`Your move again. The game went ${nameAt(line, board.retry)}`, null);
      return strip(subject.players ?? review?.opponent ?? subject.opponent ?? 'Your game');
    case 'puzzles': {
      const { session, waits } = subject;
      if (waits) return strip(`${colorName(board.side)} to play`, waits.tried ? fact(LOOKING) : null);
      if (session?.set.endless && !session.puzzle) return strip('The next one is on its way', null);
      if (!session?.puzzle) return strip(session ? `${subject.done} of ${subject.count} done` : LOADING.puzzles, null);
      return { who, side: null, ...aboutPuzzle(session.puzzle, missOf(board) !== null, session.set.title) };
    }
    case 'lesson': {
      const drill = drillOf(board);
      const turn = drill ? drillTurn(drill) : null;
      if (turn === 'done') return strip('That is the whole line');
      // The move can be a good one. It is only not the one of this line.
      if (turn === 'you') return strip(drill!.tries > 0 ? 'The line goes another way. Your move' : 'Your move', null, turnOf(fen));
      return strip(toMove(fen), 'engine', turnOf(fen));
    }
    case 'walk':
      if (left && ['paused', 'waiting', 'answered'].includes(phaseOf(board)!)) return strip('Where you stopped');
      switch (phaseOf(board)) {
        case 'showing':
          return strip(SHOWING);
        case 'asking':
          return strip(`Your move. ${walkQuestion(board)}`.trim(), null);
        case 'looking':
          return strip(LOOKING, null);
        case 'paused':
          return strip(line.cursor === 0 ? 'Go on when you like.' : `We are at move ${Number(fenAt(line).split(' ')[5]) - (turnOf(fenAt(line)) === 'white' ? 1 : 0)}. Go on when you like.`);
        case 'done':
          return strip(/^The /.test(subject.title) ? `That is the ${subject.title.slice(4)}.` : 'That is the whole lesson.');
        default:
          return strip('Go on when you like.');
      }
    case 'ai':
      return { who, ...aboutAiGame(board, subject, ai?.id === subject.id ? ai : null) };
    case 'note': {
      if (subject.answer) return strip(subject.tries > 0 ? MISSED : 'Your move', null, turnOf(fen));
      const ending = endingOf(line);
      const right = subject.verdict ? fact(subject.verdict) : 'engine';
      if (ending) return strip(ENDINGS[ending], subject.verdict === ENDINGS[ending] ? null : right);
      return line.moves[line.cursor - 1]?.by === 'me' ? strip('That is the move', right) : strip(toMove(fen), right, turnOf(fen));
    }
  }
}

const WAY_BACK = { play: 'Back to the game', game: 'Back to the game', puzzles: 'Back to the puzzle', lesson: 'Back to the lesson', walk: 'Back to the lesson', ai: 'Back to the game', note: 'Back to the note' } as const;

/** Out of what lies over the board, in words. Null when nothing does. */
export function wayBack(board: Board): string | null {
  if (!board.show && !board.trial && board.retry === null) return null;
  // On a page of the library it stands where it is meant to stand.
  if (board.caption && !board.show && !board.trial) return null;
  const { subject } = board;
  return subject.kind === 'play' && !isGame(board) && subject.pasted === null ? 'Back to the position' : WAY_BACK[subject.kind];
}

/** The position a message is about, in a few words. */
export function contextOf(board: Board): string {
  if (board.show) return showName(board.show) ?? (board.show.steps.length > 0 ? `Before ${showName(board.show, 1)}` : 'Shown by the coach');
  const line = shownLine(board);
  const last = nameAt(line, line.cursor);
  if (board.trial) return last ? `Trying ${last}` : 'Trying moves';
  const { subject } = board;
  const about = (name: string) => [name, last].filter(Boolean).join(', ');
  switch (subject.kind) {
    case 'game':
      if (board.retry !== null) return `Before ${nameAt(board.line, board.retry)}`;
      return last ?? 'Starting position';
    case 'puzzles': {
      const { session } = subject;
      return session?.puzzle ? `Puzzle ${session.index + 1}, ${toMove(shownFen(board))}` : (subject.waits ? toMove(shownFen(board)) : (subject.title ?? 'Puzzles'));
    }
    case 'lesson':
      return about(subject.name ?? 'Lesson');
    case 'walk':
    case 'ai':
    case 'note':
      return about(subject.title);
    case 'play': {
      const place = last ?? (board.line.start === START_FEN ? 'Starting position' : toMove(board.line.start));
      return subject.label && subject.label !== AGAINST ? `${subject.label}, ${place}` : place;
    }
  }
}

/** What the coach does with a question before it looks anything up: it reads the question and what that was asked about (`contextOf`). */
export function lookingAt(about: string | null): string {
  if (!about || about === 'Starting position') return 'Reading your question';
  if (about.startsWith('Trying ')) return 'Looking at what you tried';
  if (about.startsWith('Before ')) return `Looking at the position before ${about.slice(7)}`;
  const [puzzle] = /^Puzzle \d+/.exec(about) ?? [];
  if (puzzle) return `Looking at ${puzzle.toLowerCase()}`;
  return about === 'Shown by the coach' || /^(?:White|Black) to move$/.test(about) ? 'Looking at the position' : `Looking at ${about.replace(/^The /, 'the ')}`;
}

/** Whether there is a move for the player to find, outside a puzzle: in place of a mistake, or one the coach asked for. */
export function isFinding(board: Board): boolean {
  if (isUnsolved(board)) return true;
  if (board.trial) return isAsked(board.trial);
  const phase = phaseOf(board);
  if (phase === 'asking' || phase === 'looking') return true;
  const { subject } = board;
  if (subject.kind === 'note' && subject.answer) return true;
  const drill = drillOf(board);
  return board.retry !== null || (drill !== null && drillTurn(drill) !== 'done');
}

/** Whether the best line and the engine's arrows are kept from the player here. The chance of each side never is. */
export const conceals = (board: Board): boolean =>
  // What the coach shows of a wrong try begins with the puzzle itself, whose best line is the answer.
  !board.revealed && (isUnsolved(board) || (!board.show && (isFinding(board) || (!board.trial && (isMyAiGame(board) || isGame(board))))));

/**
 * A position beside the page of lessons, or that of a mistake beside any page, with nothing played on it yet. It can be one
 * to find something in, so the best move is told as little as in the lesson or the game itself.
 */
export const isPicture = (board: Board, library: LibraryView | null): boolean =>
  (library === 'lessons' || (library !== null && board.from === 'progress')) && board.subject.kind === 'play' && !board.trial && !board.show && board.line.moves.length === 0;

/** "Why is 19.Qxd4 bad?" */
export const whyAsked = (fen: string, san: string): string => `Why is ${moveName(fen, san)} bad?`;

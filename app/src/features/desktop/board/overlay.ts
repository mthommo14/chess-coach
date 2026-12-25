// What is drawn over the pieces: a badge for the last move, the squares it is about, and arrows. Pure.
import type { BoardArrow, GameReview, MoveLabel, ReviewMove, WrongMoveAnswer } from '@/api/types';

import { drillHint } from '../drill';
import { gradeOf, isBad, isMarked, tellsBetter, worthMarking, type Grade } from '../reviewModel';
import { isAsked } from '../store/layers';
import { moveName } from '../store/line';
import type { Board } from '../store/model';
import { brilliantAt, goodMoveAt, missOf, sessionOf } from '../store/subjects';
import type { Marked } from './GradeMark';
import { solvedOf } from './onShow';

/** An arrow over the board. Green is a better move, red a threat, and blue says look here. */
export interface Pointed extends BoardArrow {
  /** One of Stockfish's, which change while it looks: it is there or gone, and does not grow. */
  readonly quiet?: true;
}

export interface Overlay {
  readonly grade: Marked | null;
  readonly arrows: readonly Pointed[];
  readonly squares: readonly string[];
}

export interface Known {
  /** The position on the board. */
  readonly fen: string;
  readonly review: GameReview | null;
  /** What Stockfish called the last move of a game between AIs, once that game is over. */
  readonly label: MoveLabel | null;
  /** What the server says the last wrong try at the puzzle runs into. Where it says nothing, the browser's Stockfish has an answer to it. */
  readonly miss?: WrongMoveAnswer | null;
  /** That is on its way. The words will speak of its answer, so no arrow of another one goes before it. */
  readonly missComes?: boolean;
  /** The first moves of Stockfish's lines, when the player wants them as arrows and may see them here. */
  readonly engine: readonly string[];
}

const NOTHING: Overlay = { grade: null, arrows: [], squares: [] };

const arrow = (uci: string): Pointed => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), tone: 'neutral' });
/** A move of a review that gave something away, and `fen` after it: the answer the words speak of, and the better move once it was told. */
function aboutSlip(move: ReviewMove, fen: string, told: readonly number[]): readonly BoardArrow[] {
  if (!isBad(gradeOf(move))) return [];
  const reply = move.reply_line[0];
  // They name it, or the piece that plays it: "the queen on d7 guarded d5".
  const answers = reply && [moveName(fen, reply.san), `on ${reply.uci.slice(0, 2)}`].some((name) => move.comment.includes(name));
  const best = tellsBetter(move, told) ? move.best_line[0] : undefined;
  return [...(answers ? [{ ...arrow(reply.uci), tone: 'bad' as const }] : []), ...(best ? [{ ...arrow(best.uci), tone: 'good' as const }] : [])];
}
/** Points of the player's chances that a move of a puzzle gives away to be called a blunder, like in the review of a game. */
const BLUNDER = 20;
/**
 * A try at a puzzle that was not good enough, and the answer that punishes it: over the move for as long as it stands there,
 * and after that both on the question. Null when there is none, or a hint has been asked for since.
 */
function aboutMiss(board: Board, { miss, missComes }: Known): Overlay | null {
  const last = missOf(board);
  const puzzle = sessionOf(board)?.puzzle;
  if (!last || !puzzle || puzzle.hintSquare !== null) return null;
  const { chances } = last;
  const answer = (miss?.uci === last.uci ? miss.line[1]?.uci : null) ?? (missComes ? null : last.reply);
  const punishes: readonly Pointed[] = answer ? [{ ...arrow(answer), tone: 'bad' }] : [];
  if (puzzle.phase === 'refuted') return { ...NOTHING, grade: !chances ? 'not-it' : chances.best - chances.after >= BLUNDER ? 'blunder' : 'mistake', arrows: punishes };
  return { ...NOTHING, arrows: answer ? [arrow(last.uci), ...punishes] : [] };
}
const badge = (grade: Grade | null): Grade | null => (grade && worthMarking(grade) ? grade : null);
const same = (a: BoardArrow) => (b: BoardArrow) => a.from === b.from && a.to === b.to;

/** What the board says by itself, before a hint and Stockfish's arrows. */
function own(board: Board, known: Known): Overlay {
  const { fen, review, label } = known;
  const { show, trial, subject, line, retry } = board;
  if (show) {
    const step = show.steps[show.at - 1];
    if (!step) return { ...NOTHING, arrows: show.arrows, squares: show.highlights };
    const from = step.uci.slice(2, 4);
    return { ...NOTHING, arrows: step.attacks.map((to) => ({ from, to, tone: 'neutral' })) };
  }
  if (trial) {
    const asked = isAsked(trial) ? trial.find : null;
    const grade = trial.judged && trial.line.cursor === trial.lead + 1 ? gradeOf(trial.judged) : null;
    // Who tries a move of the game again waits for a mark, also when it was right.
    return { grade: trial.retryOf === null ? badge(grade) : grade, arrows: asked?.arrows ?? [], squares: asked?.highlights ?? [] };
  }
  switch (subject.kind) {
    case 'game': {
      const move = retry === null && review?.id === subject.id ? review.moves[line.cursor - 1] : undefined;
      return move && isMarked(move) ? { ...NOTHING, grade: badge(gradeOf(move)), arrows: aboutSlip(move, fen, subject.told ?? []) } : NOTHING;
    }
    case 'ai':
      return { ...NOTHING, grade: badge(label && gradeOf({ label, mark: null })) };
    case 'puzzles': {
      const now = line.cursor === line.moves.length;
      const missed = now && aboutMiss(board, known);
      if (missed) return missed;
      // The square is one of the question, and says nothing of a position before it.
      const square = now && subject.session?.puzzle?.hintSquare;
      // The move that solved it. One that was shown or skipped has nothing to be proud of.
      const solved = now && solvedOf(board) ? 'best' : null;
      return { ...NOTHING, grade: line.cursor === brilliantAt(board) ? 'brilliant' : line.cursor === goodMoveAt(board) ? 'good-move' : solved, squares: square ? [square] : [] };
    }
    case 'lesson': {
      const hint = subject.drill && drillHint(subject.drill);
      return hint ? { ...NOTHING, arrows: [{ ...hint, tone: 'neutral' }] } : NOTHING;
    }
    case 'walk': {
      const step = subject.walk?.board;
      // The arrows of a step are about the position its moves lead to.
      if (!step || subject.trying || line.cursor < line.moves.length) return NOTHING;
      return { ...NOTHING, arrows: step.arrows, squares: step.highlights };
    }
    case 'play':
    case 'note':
      return NOTHING;
  }
}

export function overlayOf(board: Board, known: Known): Overlay {
  const said = own(board, known);
  const clue = board.clue?.fen === known.fen ? board.clue : null;
  const arrows: Pointed[] = [...said.arrows];
  // Two that lie on one another are one, and the coach's goes before Stockfish's.
  for (const one of [...(clue?.arrows ?? []), ...known.engine.map((uci) => ({ ...arrow(uci), tone: 'good' as const, quiet: true as const }))]) if (!arrows.some(same(one))) arrows.push(one);
  return { grade: said.grade, arrows, squares: [...new Set([...said.squares, ...(clue?.squares ?? [])])] };
}

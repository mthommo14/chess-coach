// What is drawn over the pieces: a badge for the last move, the squares it is about, and arrows. Pure.
import type { BoardArrow, GameReview, MoveLabel, ReviewMove } from '@/api/types';

import { drillHint } from '../drill';
import { gradeOf, isBad, isMarked, tellsBetter, worthMarking, type Grade } from '../reviewModel';
import { isAsked } from '../store/layers';
import { moveName } from '../store/line';
import type { Board } from '../store/model';
import { brilliantAt } from '../store/subjects';

export interface Overlay {
  readonly grade: Grade | null;
  readonly arrows: readonly BoardArrow[];
  readonly squares: readonly string[];
}

export interface Known {
  /** The position on the board. */
  readonly fen: string;
  readonly review: GameReview | null;
  /** What Stockfish called the last move of a game between AIs, once that game is over. */
  readonly label: MoveLabel | null;
  /** The first moves of Stockfish's lines, when the player wants them as arrows and may see them here. */
  readonly engine: readonly string[];
}

const NOTHING: Overlay = { grade: null, arrows: [], squares: [] };

const arrow = (uci: string): BoardArrow => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), tone: 'neutral' });
/** A move of a review that gave something away, and `fen` after it: the answer the words speak of, and the better move once it was told. */
function aboutSlip(move: ReviewMove, fen: string, told: readonly number[]): readonly BoardArrow[] {
  if (!isBad(gradeOf(move))) return [];
  const reply = move.reply_line[0];
  // They name it, or the piece that plays it: "the queen on d7 guarded d5".
  const answers = reply && [moveName(fen, reply.san), `on ${reply.uci.slice(0, 2)}`].some((name) => move.comment.includes(name));
  const best = tellsBetter(move, told) ? move.best_line[0] : undefined;
  return [...(answers ? [{ ...arrow(reply.uci), tone: 'bad' as const }] : []), ...(best ? [{ ...arrow(best.uci), tone: 'good' as const }] : [])];
}
const badge = (grade: Grade | null): Grade | null => (grade && worthMarking(grade) ? grade : null);
const same = (a: BoardArrow) => (b: BoardArrow) => a.from === b.from && a.to === b.to;

/** What the board says by itself, before a hint and Stockfish's arrows. */
function own(board: Board, { fen, review, label }: Known): Overlay {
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
      const square = subject.session?.puzzle?.hintSquare;
      return { ...NOTHING, grade: line.cursor === brilliantAt(board) ? 'brilliant' : null, squares: square ? [square] : [] };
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
  const arrows = [...said.arrows];
  // Two that lie on one another are one, and the coach's goes before Stockfish's.
  for (const one of [...(clue?.arrows ?? []), ...known.engine.map(arrow)]) if (!arrows.some(same(one))) arrows.push(one);
  return { grade: said.grade, arrows, squares: [...new Set([...said.squares, ...(clue?.squares ?? [])])] };
}

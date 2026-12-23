// What is drawn over the board: the mark of a move, the squares it is about, and arrows. Pure.
import type { BoardArrow, GameReview, Lesson } from '@/api/types';

import { drillHint } from '../drill';
import type { Evaluation } from '../drive/evaluation';
import { gradeOf, isMarked, worthMarking, type Grade } from '../reviewModel';
import { showStep } from '../store/line';
import type { Tab } from '../store/model';
import { conceals } from '../store/status';
import { drillOf, sessionOf } from '../store/subjects';

export interface Marks {
  /** How good the last move was, when it is worth saying on the board. */
  readonly grade: Grade | null;
  readonly arrows: readonly BoardArrow[];
  readonly highlights: readonly string[];
  readonly hintSquare: string | null;
}

const NONE: Marks = { grade: null, arrows: [], highlights: [], hintSquare: null };

const arrow = (uci: string): BoardArrow => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), tone: 'neutral' });

function own(tab: Tab, review: GameReview | null, lesson: Lesson | null): Marks {
  const { show, trial, subject, line } = tab;
  if (show) {
    const step = showStep(show);
    if (!step) return { ...NONE, arrows: show.arrows, highlights: show.highlights };
    const from = step.uci.slice(2, 4);
    return { ...NONE, arrows: step.attacks.map((to) => ({ from, to, tone: 'neutral' })) };
  }
  if (trial) {
    const grade = trial.judged && trial.line.cursor === 1 ? gradeOf(trial.judged) : null;
    const asked = trial.find && trial.line.cursor === 0 ? { arrows: trial.find.arrows, highlights: trial.find.highlights } : {};
    return { ...NONE, ...asked, grade: grade && worthMarking(grade) ? grade : null };
  }
  if (subject.kind === 'game') {
    const move = tab.retry === null && review?.id === subject.id ? review.moves[line.cursor - 1] : undefined;
    return { ...NONE, grade: move && isMarked(move) && worthMarking(gradeOf(move)) ? gradeOf(move) : null };
  }
  if (subject.kind === 'puzzles') return { ...NONE, hintSquare: sessionOf(tab)?.puzzle?.hintSquare ?? null };
  if (subject.kind === 'lesson') {
    const drill = drillOf(tab);
    const hint = drill && drillHint(drill);
    if (drill) return hint ? { ...NONE, arrows: [{ ...hint, tone: 'neutral' }] } : NONE;
    // The lesson's next move is marked, so that the board says what comes next.
    const next = lesson?.id === subject.id ? line.moves[line.cursor] : undefined;
    return next ? { ...NONE, arrows: [arrow(next.uci)] } : NONE;
  }
  return NONE;
}

export function marksOf(tab: Tab, evaluation: Evaluation, review: GameReview | null, lesson: Lesson | null): Marks {
  const marks = own(tab, review, lesson);
  if (!tab.arrows || tab.show || conceals(tab)) return marks;
  const engine = evaluation.lines.flatMap((line) => (line.moves[0] ? [arrow(line.moves[0].uci)] : []));
  const drawn = (one: BoardArrow) => marks.arrows.some((other) => other.from === one.from && other.to === one.to);
  return { ...marks, arrows: [...marks.arrows, ...engine.filter((one, index) => !drawn(one) && engine.findIndex((other) => other.from === one.from && other.to === one.to) === index)] };
}

// Where to begin in an opening lesson, and what to stop at. Pure.
import type { Lesson, LessonLeave, LessonLine, LessonMove } from '@/api/types';
import { playUci } from '@/features/puzzle/puzzleMachine';

import { START } from './reviewModel';

export interface LessonStart {
  readonly line: LessonLine;
  readonly leave: LessonLeave;
  /** The lesson's move where the player went another way. */
  readonly move: LessonMove;
  readonly ply: number;
}

const place = (fen: string) => fen.split(' ').slice(0, 2).join(' ');

/** The line with the move the player most often left out, when it happened more than once; null when nothing says so. */
export function startHere(lesson: Lesson): LessonStart | null {
  const leaves = (lesson.your_record?.leaves ?? []).filter((leave) => leave.by === 'you' && leave.games > 1);
  const leave = leaves.reduce<LessonLeave | null>((best, one) => (best === null || one.games > best.games ? one : best), null);
  if (!leave) return null;
  for (const line of lesson.lines) {
    let fen = START;
    for (const [index, move] of line.moves.entries()) {
      if (place(fen) === place(leave.fen) && leave.lesson_moves.some((one) => one.uci === move.uci)) {
        return { line, leave, move, ply: index + 1 };
      }
      const after = playUci(fen, move.uci);
      if (!after) break;
      fen = after.fen;
    }
  }
  return null;
}

/** The line to open on: the one to learn first, then the first not drilled yet, then the first. */
export function openingLine(lesson: Lesson): LessonLine {
  const start = startHere(lesson)?.line;
  if (start && start.drills === 0) return start;
  return lesson.lines.find((line) => line.drills === 0) ?? lesson.lines[0]!;
}

/** The position every line of the lesson goes through, which is what the opening looks like, and the move that reached it. */
export function openingPosition(lesson: Lesson): { readonly fen: string; readonly lastMove: { readonly from: string; readonly to: string } | null } {
  const [first, ...others] = lesson.lines;
  let fen = START;
  let lastMove = null;
  for (const [index, move] of (first?.moves ?? []).entries()) {
    const after = others.every((line) => line.moves[index]?.uci === move.uci) ? playUci(fen, move.uci) : null;
    if (!after) break;
    fen = after.fen;
    lastMove = { from: move.uci.slice(0, 2), to: move.uci.slice(2, 4) };
  }
  return { fen, lastMove };
}

/** The next move after `ply` that has something written about it, or null when there is none. */
export function firstNote(line: LessonLine, ply: number): number | null {
  const index = line.moves.findIndex((move, at) => at >= ply && move.note !== null);
  return index === -1 ? null : index + 1;
}

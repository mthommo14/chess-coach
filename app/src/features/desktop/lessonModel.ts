// Where to begin in an opening lesson, and what its lines are called. Pure.
import type { Lesson, LessonLeave, LessonLine, LessonMove } from '@/api/types';
import { formatLine } from '@/features/puzzle/moveText';
import { playUci } from '@/features/puzzle/puzzleMachine';

import { START_FEN } from './store/model';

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
    let fen = START_FEN;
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

function agreement(a: LessonLine, b: LessonLine): number {
  const differs = a.moves.findIndex((move, index) => b.moves[index]?.uci !== move.uci);
  return differs === -1 ? a.moves.length : differs;
}

/** A line by the two moves that tell it from the others: "4.d4 exd4". */
export function branchName(lesson: Pick<Lesson, 'lines'>, line: LessonLine): string {
  const from = Math.max(0, ...lesson.lines.filter((one) => one !== line).map((one) => agreement(line, one)));
  // A line that is the start of another has nothing of its own, so its last two moves name it.
  const at = from < line.moves.length ? from : Math.max(0, line.moves.length - 2);
  const fen = line.moves.slice(0, at).reduce((before, move) => playUci(before, move.uci)?.fen ?? before, START_FEN);
  return formatLine(fen, line.moves.slice(at, at + 2)) || line.name;
}

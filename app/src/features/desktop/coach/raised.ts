// A phone's sheet that was pulled up over the board: how far a finger has to go, and when it comes down by itself. Pure.
import { shownFen } from '../store/line';
import type { Workspace } from '../store/model';
import { boardOnShow } from '../store/threads';

/** What was on show when the sheet was pulled up. */
export interface Sight {
  /** The thread, or the page of the library. */
  readonly place: string;
  readonly board: string;
  readonly fen: string;
  /** What the coach, or a press in the words, laid over the board. */
  readonly show: string | null;
}

export function sightOf(space: Workspace): Sight {
  const board = boardOnShow(space);
  return { place: space.library ?? space.active, board: board.id, fen: shownFen(board), show: board.show && (board.show.event ?? board.show.start) };
}

/** Moves come onto this board without anybody asking for each of them, and whoever reads meanwhile is left alone. */
function goesByItself(space: Workspace): boolean {
  const { subject, runs, show } = boardOnShow(space);
  return runs || show?.playing === true || (subject.kind === 'walk' && subject.going) || (subject.kind === 'ai' && subject.status === 'playing');
}

/**
 * Whether the sheet stays over the board now that something else is on it. What was put there is there to be seen. A page
 * of the library changes its board with what is read on it, so there only a move on that board counts.
 */
export function staysUp(before: Sight, space: Workspace): boolean {
  const now = sightOf(space);
  if (now.place !== before.place) return false;
  if (now.board !== before.board) return space.library !== null;
  if (now.show !== null && now.show !== before.show) return false;
  return now.fen === before.fen || goesByItself(space);
}

/** So far a finger has to pull, in pixels, and so fast is enough as well, in pixels a millisecond. */
const FAR = 40;
const FAST = 0.4;

/** Whether the sheet goes where it is pulled. Both numbers are positive in that direction. */
export const goesAlong = (far: number, speed: number): boolean => speed > -FAST && (far > FAR || (far > 0 && speed > FAST));

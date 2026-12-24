// Writes down what lies on the table as the page goes, so that the next one begins with it before the app is there.
import type { PieceCode } from '@/features/board/pieceSvgs';
import { checkSquare } from '@/features/board/pieces';

import { appearance, DEFAULT_APPEARANCE, wornColor } from '../appearance';
import { CLASSIC } from '../board/pieceArt';
import { pieceUrl } from '../board/pieces';
import type { Hold, Lying } from '../geometry';
import { table } from '../shell/table/things';
import { shownFen, shownMove } from '../store/line';
import type { Board, Workspace } from '../store/model';
import { isLoading } from '../store/status';
import { activeThread, boardOnShow, pairOf, tintOf } from '../store/threads';
import { workspace } from '../store/workspace';
import { noteKey, sumOf, threadKey, type BoardNote, type Note } from './note';

function boardNote(board: Board, weighed: boolean): BoardNote {
  const fen = isLoading(board) ? null : shownFen(board);
  const last = fen && shownMove(board);
  return { fen, turned: board.orientation === 'black', last: last ? [last.from, last.to] : null, check: fen && checkSquare(fen), weighed };
}

function artOf(): Note['art'] {
  const { pieces } = appearance();
  if (pieces === DEFAULT_APPEARANCE.pieces) return null;
  return Object.fromEntries((Object.keys(CLASSIC) as PieceCode[]).map((code) => [code, pieceUrl(pieces, code)]));
}

/** `weighed` is whether the front edge of each board says how the two sides stand. */
export function noteOf(space: Workspace, hold: Hold, lying: Lying, weighed: readonly boolean[], at: Pick<Note, 'path' | 'sum'>): Note {
  const thread = activeThread(space);
  const { page = null, two = null, names = false } = lying;
  const pair = two === null ? null : pairOf(thread);
  const on = (id: string | undefined, index: number) => {
    const board = thread.boards.find((one) => one.id === id);
    return board ? boardNote(board, weighed[index] ?? false) : null;
  };
  return {
    ...at,
    thread: thread.id,
    color: wornColor(appearance(), tintOf(space)),
    table: hold === 'table',
    view: page === null ? null : space.library,
    lying: { page, names, two: pair && two },
    board: on(pair?.[0], 0) ?? boardNote(boardOnShow(space), weighed[0] ?? false),
    beside: on(pair?.[1], 1),
    art: artOf(),
  };
}

/** Somebody who has signed out, or who begins afresh, leaves nothing behind. */
const isLeft = () => !workspace.isKept();

function write() {
  const plan = table.plan();
  const lying = table.lying();
  if (!plan || !lying || isLeft()) return;
  const space = workspace.get();
  const weighed = [...document.querySelectorAll('.app > .stage')].map((stage) => stage.querySelector('.edge.weighed') !== null);
  try {
    const sum = sumOf(window.localStorage.getItem(threadKey(activeThread(space).id)) ?? '');
    window.localStorage.setItem(noteKey(), JSON.stringify(noteOf(space, plan.hold, lying, weighed, { path: window.location.pathname, sum })));
  } catch {
    // The room is full or closed. The next page begins with the plain table.
  }
}

/** For as long as the app is on show. The store writes the threads down first, as it was there first. */
export function keepFirstScreen(): () => void {
  const onHidden = () => {
    if (document.visibilityState === 'hidden') write();
  };
  window.addEventListener('pagehide', write);
  document.addEventListener('visibilitychange', onHidden);
  return () => {
    window.removeEventListener('pagehide', write);
    document.removeEventListener('visibilitychange', onHidden);
  };
}

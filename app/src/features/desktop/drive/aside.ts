// A game gives way on its board: to another one, to a puzzle or to what the coach sets up. It goes on hanging in its thread,
// and under Games.
import { setApart } from '../board/play/kept';
import type { Board } from '../store/model';
import { clockOff } from '../store/play';
import { hangApart } from '../store/threads';
import { workspace } from '../store/workspace';

/** Hangs the game on `board` beside it, with all its moves, and gives the id it has there. Null when it was no game yet. */
export function setAside(board: Board): string | null {
  const game = setApart(clockOff(board, Date.now()));
  if (game) workspace.update((space) => hangApart(space, board.id, game));
  return game && game.id;
}

// What the board has besides itself: the window of a new game, the one a position is set up in, and the words that say a
// game has begun. They are said here because this stays where it is while one board gives way to another.
import { useBoard } from '../../store/workspace';
import { NewGame } from './NewGame';
import { closeWindow, useOpen } from './open';
import { beginningOf } from './said';
import { SetUpWindow } from './SetUpWindow';

import '../../styles/play.css';

export function Table() {
  const open = useOpen();
  const board = useBoard();
  return (
    <>
      <span className="sr-only" role="status">{beginningOf(board)}</span>
      {open?.what === 'game' ? <NewGame fen={open.fen} onClose={closeWindow} /> : null}
      {open?.what === 'setup' ? <SetUpWindow onClose={closeWindow} /> : null}
    </>
  );
}

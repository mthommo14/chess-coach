// What the board has besides itself: the window of a new game, the one a position is set up in, the one that asks about a
// pasted game, and the words that say a game has begun. They are said here because this stays where it is while one board gives way to another.
import { useEffect, useState } from 'react';

import { AddGame } from '../../library/games/AddGame';
import { useBoard } from '../../store/workspace';
import { NewGame } from './NewGame';
import { closeWindow, focusBoard, useOpen } from './open';
import { beginningOf } from './said';
import { SetUpWindow } from './SetUpWindow';

import '../../styles/play.css';

/** What opened it can be gone by now, such as the button of a message. */
function close() {
  closeWindow();
  focusBoard();
}

export function Table() {
  const open = useOpen();
  const board = useBoard();
  // Words that are there from the start are not read out, so the ones after a first visit come a moment later.
  const [said, setSaid] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSaid(true), 300);
    return () => clearTimeout(timer);
  }, []);
  return (
    <>
      <span className="sr-only" role="status">{said ? beginningOf(board) : ''}</span>
      {open?.what === 'game' ? <NewGame fen={open.fen} two={open.two} onClose={close} /> : null}
      {open?.what === 'setup' ? <SetUpWindow onClose={close} /> : null}
      {open?.what === 'keep' ? <AddGame known={open} onClose={close} /> : null}
    </>
  );
}

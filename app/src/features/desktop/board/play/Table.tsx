// What the board has besides itself: the window that asks about a pasted game, and the words that say a game has begun.
// They are said here because this stays where it is while one board gives way to another.
import { useEffect, useState } from 'react';

import { AddGame } from '../../library/games/AddGame';
import { usePick } from '../../store/pick';
import { useBoard } from '../../store/workspace';
import { closeWindow, focusBoard, useOpen } from './open';
import { beginningOf } from './said';

/** What opened it can be gone by now, such as the button of a message. */
function close() {
  closeWindow();
  focusBoard();
}

export function Table() {
  const asked = useOpen();
  const board = useBoard();
  // The page of Play shows a game that has not begun.
  const onPage = usePick((space) => space.library !== null);
  // Words that are there from the start are not read out, so the ones after a first visit come a moment later.
  const [said, setSaid] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSaid(true), 300);
    return () => clearTimeout(timer);
  }, []);
  return (
    <>
      <span className="sr-only" role="status">{said && !onPage ? beginningOf(board) : ''}</span>
      {asked ? <AddGame known={asked} onClose={close} /> : null}
    </>
  );
}

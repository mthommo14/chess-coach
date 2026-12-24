// For who does not see it: which side is at the bottom now that the board was turned. Another board, or another position
// that is looked at from the other side, says for itself whose move it is.
import { useState } from 'react';

import { shownFen } from '../store/line';
import { useBoard } from '../store/workspace';

export function Turned() {
  const board = useBoard();
  const { id, orientation } = board;
  const fen = shownFen(board);
  const [last, setLast] = useState({ id, fen, orientation, says: '' });
  if (last.id !== id || last.fen !== fen || last.orientation !== orientation) {
    const turned = last.id === id && last.fen === fen;
    setLast({ id, fen, orientation, says: turned ? `${orientation === 'white' ? 'White' : 'Black'} at the bottom` : '' });
  }
  return <span className="sr-only" aria-live="polite">{last.says}</span>;
}

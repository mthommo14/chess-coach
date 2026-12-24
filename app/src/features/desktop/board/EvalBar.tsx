import { useState } from 'react';

import type { Color } from '@/api/types';

import { barPercent, evaluationWords } from '../format';

/**
 * White's share of the position beside the board, from White's side; on a phone along its top. Hidden it keeps its
 * place, so the board stays where it is. While Stockfish looks at a new position the bar stays where it was.
 */
export function EvalBar({ cp, orientation, hidden }: { /** White's evaluation; null until there is one. */ readonly cp: number | null; readonly orientation: Color; readonly hidden: boolean }) {
  const [last, setLast] = useState(cp);
  if (cp !== null && cp !== last) setLast(cp);
  const known = cp ?? last;
  return (
    <div
      className={`eval${orientation === 'black' ? ' flip' : ''}${hidden ? ' none' : ''}`}
      role="img"
      aria-label={cp === null ? 'Stockfish is looking' : `Stockfish: ${evaluationWords(cp)}`}
      aria-hidden={hidden || undefined}
      style={{ ['--black' as string]: 1 - (known === null ? 50 : barPercent(known)) / 100 }}
    >
      <i />
    </div>
  );
}

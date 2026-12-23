// Somebody who moves a piece before saying a word gets an answer: Stockfish plays the other side, at its gentlest.
import { useEffect } from 'react';

import { useSteps } from '../../drive/data';
import { engine } from '../../engine/engine';
import type { Board } from '../../store/model';
import { engineMove, owesMove, playFen } from '../../store/play';
import { workspace } from '../../store/workspace';

const GENTLEST = 1;
/** An answer in the same instant reads as one move, not two. */
const LEAST_MS = 450;

export function useAnswer(board: Board) {
  const step = useSteps().data?.find((one) => one.step === GENTLEST) ?? null;
  const fen = owesMove(board) ? playFen(board) : null;
  const last = board.line.moves.at(-1)?.uci.slice(2, 4) ?? null;
  const { id } = board;
  useEffect(() => {
    if (fen === null || !step) return undefined;
    const asked = performance.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cancel = engine.play({ fen, last, step }, (uci) => {
      timer = setTimeout(() => workspace.change((now) => engineMove(now, fen, uci, GENTLEST), id), Math.max(0, asked + LEAST_MS - performance.now()));
    });
    return () => {
      cancel();
      clearTimeout(timer);
    };
  }, [fen, last, step, id]);
}

import { useSyncExternalStore } from 'react';

import { useAppearance } from '../appearance';
import { engine } from '../engine/engine';
import { useBoard } from '../store/workspace';
import { useReview } from './data';
import { evaluationOf, type Evaluation } from './evaluation';

type Asked = Parameters<typeof evaluationOf>;
let last: { readonly asked: Asked; readonly says: Evaluation } | null = null;

/** Worked out once for all who ask about the board on show, because to name the moves of its lines takes a while. */
function evaluation(...asked: Asked): Evaluation {
  if (!last?.asked.every((one, at) => one === asked[at])) last = { asked, says: evaluationOf(...asked) };
  return last.says;
}

const all = (evaluation: Evaluation): unknown => evaluation;

/**
 * What Stockfish says about the board on show, or one thing out of it. It says something many times a second, and the part
 * that picks is only drawn again when what it picked has changed.
 */
export function useEvaluation(): Evaluation;
export function useEvaluation<T>(pick: (evaluation: Evaluation) => T): T;
export function useEvaluation(pick = all) {
  const board = useBoard();
  const { lines } = useAppearance();
  const { data } = useReview(board);
  const read = () => pick(evaluation(board, engine.get(), data, lines));
  return useSyncExternalStore(engine.subscribe, read, read);
}

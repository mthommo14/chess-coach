import { useSyncExternalStore } from 'react';

import { useAppearance } from '../appearance';
import { engine } from '../engine/engine';
import { useBoard } from '../store/workspace';
import { useReview } from './data';
import { evaluationOf, type Evaluation } from './evaluation';

type Asked = Parameters<typeof evaluationOf>;
/** What was said last, of each of the two boards that can lie on the table and of the two that these take the place of. */
let last: readonly { readonly asked: Asked; readonly says: Evaluation }[] = [];
const KEPT = 4;

/** Worked out once for all who ask about a board on the table, because to name the moves of its lines takes a while. */
function evaluation(...asked: Asked): Evaluation {
  const [{ id }] = asked;
  const known = last.find((one) => one.asked[0].id === id);
  if (known?.asked.every((one, at) => one === asked[at])) return known.says;
  const says = evaluationOf(...asked);
  last = [{ asked, says }, ...last.filter((one) => one !== known)].slice(0, KEPT);
  return says;
}

const all = (evaluation: Evaluation): unknown => evaluation;

/**
 * What Stockfish says about the board this part of the page is about, or one thing out of it. It says something many times
 * a second, and the part that picks is only drawn again when what it picked has changed.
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

import { useEngine } from '../engine/engine';
import { useTab } from '../store/workspace';
import { useReview } from './data';
import { evaluationOf, type Evaluation } from './evaluation';

/** What Stockfish says about the board on show. */
export function useEvaluation(): Evaluation {
  const tab = useTab();
  const { data } = useReview(tab);
  return evaluationOf(tab, useEngine(), data);
}

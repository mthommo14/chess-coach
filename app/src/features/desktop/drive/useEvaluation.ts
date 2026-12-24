import { useAppearance } from '../appearance';
import { useEngine } from '../engine/engine';
import { useBoard } from '../store/workspace';
import { useReview } from './data';
import { evaluationOf, type Evaluation } from './evaluation';

/** What Stockfish says about the board on show. */
export function useEvaluation(): Evaluation {
  const board = useBoard();
  const { lines } = useAppearance();
  const { data } = useReview(board);
  return evaluationOf(board, useEngine(), data, lines);
}

// The lines the workspace can play out by itself, from what the engine already said about a move. Pure: no model call,
// and no words that were not written by fixed rules.
import type { GameReview, ToldMove, TriedMove, WalkReply, WrongMoveAnswer } from '@/api/types';
import type { PuzzleState } from '@/features/puzzle/puzzleMachine';

import { firstSentences } from '../format';
import { makeShow } from '../store/layers';
import { moveName } from '../store/line';
import type { Board, Show } from '../store/model';
import { whyAsked } from '../store/status';

const told = (line: readonly ToldMove[]) => line.map(({ uci, san, says, attacks }) => ({ uci, san, says, attacks, cp: null }));

/** White's score before a move of the game, where the move before it has one. */
const cpBefore = (review: GameReview, ply: number) => review.moves[ply - 2]?.eval_cp ?? null;

/** What Stockfish would have played instead. */
export function bestShow(review: GameReview, ply: number, playing: boolean): Show | null {
  const move = review.moves[ply - 1];
  if (!move || move.best_line.length === 0) return null;
  const cp = cpBefore(review, ply);
  const steps = told(move.best_line);
  return makeShow(
    {
      kind: 'best',
      title: moveName(move.fen_before, move.best_line[0]!.san),
      ask: 'What was the best move?',
      start: move.fen_before,
      startCp: cp,
      // The position is worth what its best move makes of it.
      steps: steps.map((step, index) => (index === 0 ? { ...step, says: move.best_comment ?? step.says, cp } : step)),
    },
    playing,
  );
}

/** What a move tried in place of the game's runs into. */
export function triedShow(board: Board, judged: TriedMove, playing: boolean): Show | null {
  const start = board.trial?.line.start;
  if (!start) return null;
  return makeShow(
    {
      kind: 'why',
      title: moveName(start, judged.san),
      ask: whyAsked(start, judged.san),
      start,
      steps: [{ uci: judged.uci, san: judged.san, says: firstSentences(judged.comment, 1), attacks: [], cp: judged.eval_cp }, ...told(judged.reply_line)],
    },
    playing,
  );
}

/** What a wrong answer to a puzzle runs into. It stops before the right answer could be read from it. */
export function missShow(fen: string, answer: WrongMoveAnswer, playing: boolean): Show {
  const [first, ...rest] = told(answer.line);
  return makeShow(
    {
      kind: 'why',
      title: moveName(fen, answer.san),
      ask: whyAsked(fen, answer.san),
      start: fen,
      steps: first ? [{ ...first, says: firstSentences(answer.comment, 1) }, ...rest] : [],
    },
    playing,
  );
}

/** The answer that was better than the good move a puzzle ended with, from the position that was played in. */
export function solutionShow({ puzzle, other, ply }: PuzzleState, playing: boolean): Show | null {
  const steps = puzzle.kind === 'tactic' ? puzzle.solution.slice(ply) : puzzle.acceptable.slice(0, 1);
  if (!other || !steps[0]) return null;
  return makeShow({ kind: 'best', title: moveName(other.fen, steps[0].san), ask: 'What was the best move?', start: other.fen, steps: steps.map(({ uci, san }) => ({ uci, san, says: null, attacks: [], cp: null })) }, playing);
}

/** What a move tried in a lesson runs into, from the position it was tried in. */
export function replyShow(start: string, reply: WalkReply, playing: boolean): Show | null {
  const [first] = reply.line;
  if (!first) return null;
  return makeShow({ kind: 'why', title: moveName(start, first.san), ask: whyAsked(start, first.san), start, steps: told(reply.line) }, playing);
}


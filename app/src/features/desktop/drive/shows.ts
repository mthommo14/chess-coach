// The lines the workspace can play out by itself, from what the engine already said about a move. Pure: no model call,
// and no words that were not written by fixed rules.
import type { GameReview, LessonLine, ToldMove, TriedMove, WalkReply, WrongMoveAnswer } from '@/api/types';

import { firstSentences } from '../format';
import { makeShow } from '../store/layers';
import { moveName } from '../store/line';
import { START_FEN, type Board, type Show } from '../store/model';
import { whyAsked } from '../store/status';

const told = (line: readonly ToldMove[]) => line.map(({ uci, san, says, attacks }) => ({ uci, san, says, attacks, cp: null }));

/** White's score before a move of the game, where the move before it has one. */
const cpBefore = (review: GameReview, ply: number) => review.moves[ply - 2]?.eval_cp ?? null;

/** The move played and what it runs into. */
export function whyShow(review: GameReview, ply: number, playing: boolean): Show | null {
  const move = review.moves[ply - 1];
  if (!move) return null;
  return makeShow(
    {
      kind: 'why',
      title: moveName(move.fen_before, move.san),
      ask: whyAsked(move.fen_before, move.san),
      start: move.fen_before,
      startCp: cpBefore(review, ply),
      steps: [{ uci: move.uci, san: move.san, says: firstSentences(move.comment, 1), attacks: [], cp: move.eval_cp }, ...told(move.reply_line)],
    },
    playing,
  );
}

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

/** The rest of a lesson's line, with what the lesson says of each move. */
export function lessonShow(board: Board, line: LessonLine, playing: boolean): Show {
  const { cursor, moves } = board.line;
  const from = cursor >= line.moves.length ? 0 : cursor;
  const start = from === 0 ? START_FEN : moves[from - 1]!.fen;
  const steps = line.moves.slice(from).map(({ uci, san, note }) => ({ uci, san, says: note, attacks: [], cp: null }));
  return makeShow({ kind: 'lesson', title: line.name, start, steps, until: steps.length }, playing);
}

/** What a move tried in a lesson runs into, from the position it was tried in. */
export function replyShow(start: string, reply: WalkReply, playing: boolean): Show | null {
  const [first] = reply.line;
  if (!first) return null;
  return makeShow({ kind: 'why', title: moveName(start, first.san), ask: whyAsked(start, first.san), start, steps: told(reply.line) }, playing);
}


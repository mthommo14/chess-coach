// What the app itself says about the board, in the coach's place: the review of a game, what a puzzle was about, where to
// begin in an opening, and what two AIs say about their moves. No model is asked for any of it. Pure.
import type { AiGame, GameReview, Lesson, WrongMoveAnswer } from '@/api/types';

import { firstSentences, plural, plyName } from '../format';
import { startHere } from '../lessonModel';
import { moveName } from '../store/line';
import { START_FEN, type Board, type Thread } from '../store/model';
import { sessionOf } from '../store/subjects';
import { isUntouched } from '../store/threads';
import type { Told } from './messages';

/** What the server has said about what is on the board. Null while it is not here. */
export interface Facts {
  readonly review: GameReview | null;
  readonly lesson: Lesson | null;
  readonly ai: AiGame | null;
  /** What the last wrong try at a puzzle runs into. */
  readonly miss: WrongMoveAnswer | null;
}

const HELLO = 'Where shall we start? Ask me anything, or move a piece.';

const says = (id: string, ...parts: readonly (string | null)[]): Told => ({ id, spot: null, parts: parts.filter((part) => part !== null) });

/** The verdict first, and then each moment once the player has come to it. */
function aboutGame(board: Board, review: GameReview, toSee: readonly number[]): readonly Told[] {
  const flip = board.orientation === 'black';
  const verdict: Told[] = review.verdict ? [{ id: `verdict:${review.id}`, spot: { kind: 'ply', ply: 0, fen: board.line.start, flip }, parts: [review.verdict] }] : [];
  const seen = review.moves.filter(({ ply, stop }) => stop && !toSee.includes(ply) && board.line.moves[ply - 1]);
  return [
    ...verdict,
    ...seen.map(({ ply, san, comment, best, best_comment }): Told => ({
      id: `moment:${review.id}:${ply}`,
      spot: { kind: 'ply', ply, fen: board.line.moves[ply - 1]!.fen, flip },
      parts: [`**${plyName(ply, san)}.** ${comment}`, ...(best && best_comment ? [`**${plyName(ply, best)}.** ${best_comment}`] : [])],
    })),
  ];
}

function aboutPuzzle(board: Board, miss: WrongMoveAnswer | null): readonly Told[] {
  const puzzle = sessionOf(board)?.puzzle;
  if (!puzzle) return [];
  const { id, explanation } = puzzle.puzzle;
  if (puzzle.phase === 'solved') return [says(`puzzle:${id}`, `**Yes.** ${explanation}`)];
  if (puzzle.phase === 'failed' || puzzle.phase === 'skipped') return [says(`puzzle:${id}`, `Here it is. ${explanation}`)];
  return miss ? [says(`miss:${id}:${puzzle.wrongCount}`, miss.comment)] : [];
}

function aboutLesson(lesson: Lesson): string {
  const start = startHere(lesson);
  if (!start) return firstSentences(lesson.intro, 1);
  const { leave, move } = start;
  const games = lesson.your_record?.games ?? 0;
  const count = games >= leave.games ? `${leave.games} of ${plural(games, 'game')}` : plural(leave.games, 'game');
  return `You played **${moveName(leave.fen, leave.move.san)}** in ${count}. Try **${moveName(leave.fen, move.san)}** instead.`;
}

const aboutAiGame = (board: Board, ai: AiGame): readonly Told[] =>
  ai.moves.flatMap(({ ply, said, seconds, comment }): Told[] => {
    const fen = board.line.moves[ply - 1]?.fen;
    if (!fen || !said) return [];
    const color = ((ai.start_fen || START_FEN).split(' ')[1] === 'b') === (ply % 2 === 1) ? 'black' : 'white';
    return [{ id: `ai:${ai.id}:${ply}`, spot: { kind: 'ply', ply, fen, flip: board.orientation === 'black' }, parts: [said], speaker: { color, name: ai[color].name, seconds }, note: comment ?? null }];
  });

export function toldOf(thread: Thread, board: Board, { review, lesson, ai, miss }: Facts): readonly Told[] {
  const { subject } = board;
  switch (subject.kind) {
    case 'game':
      return review?.id === subject.id ? aboutGame(board, review, subject.toSee) : [];
    case 'puzzles':
      return aboutPuzzle(board, miss);
    case 'lesson':
      return lesson?.id === subject.id ? [says(`lesson:${lesson.id}`, aboutLesson(lesson))] : [];
    case 'ai':
      return ai?.id === subject.id ? aboutAiGame(board, ai) : [];
    case 'play':
      return isUntouched(thread) ? [says('hello', HELLO)] : [];
    case 'walk':
    case 'note':
      return [];
  }
}

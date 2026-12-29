// What the line of moves under the board says, and the numbers in it. Pure.
import type { GameReview } from '@/api/types';

import { gradeOf, worthMarking, type Grade } from '../reviewModel';
import { START_FEN, type Board, type Line } from '../store/model';
import { isGame, owesMove, playEnding } from '../store/play';
import { brilliantAt, goodMoveAt } from '../store/subjects';
import { chaptersOf } from './slots';

interface Ply {
  /** How many moves are on the board after it. */
  readonly at: number;
  readonly san: string;
  /** "7." or "7...", before White's moves and before the first of a line. */
  readonly number: string | null;
  readonly grade: Grade | null;
}

/** Numbers the moves of a line from the position it starts at. */
export function pliesOf(line: Pick<Line, 'start' | 'moves'>, gradeAt: (index: number) => Grade | null = () => null): readonly Ply[] {
  const fields = line.start.split(' ');
  const first = (Number(fields[5]) || 1) * 2 + (fields[1] === 'b' ? 1 : 0);
  return line.moves.map(({ san }, index) => {
    const half = first + index;
    const white = half % 2 === 0;
    const grade = gradeAt(index);
    return { at: index + 1, san, number: white ? `${half / 2}.` : index === 0 ? `${(half - 1) / 2}...` : null, grade: grade && worthMarking(grade) ? grade : null };
  });
}

/** What is known about how good each move of the line on show was. A good move of a puzzle that is not its answer has no grade. */
export function gradesFor(board: Board, review: GameReview | null, labels: readonly (Grade | null)[] = []): (index: number) => Grade | 'good-move' | null {
  const { subject, trial, show } = board;
  if (show) return () => null;
  if (trial) return (index) => (index === trial.lead && trial.judged ? gradeOf(trial.judged) : null);
  if (subject.kind === 'game' && review?.id === subject.id) {
    return (index) => {
      const move = review.moves[index];
      return move ? gradeOf(move) : null;
    };
  }
  const brilliant = brilliantAt(board);
  const good = goodMoveAt(board);
  return (index) => (index + 1 === brilliant ? 'brilliant' : index + 1 === good ? 'good-move' : (labels[index] ?? null));
}

const ON_ITS_WAY = 'The first move is on its way.';

/** Before anything has happened the line can be a sentence. It never says what is not so, and nothing while the moves are on their way. */
export function sentenceFor(board: Board): string | null {
  const { subject, trial, show } = board;
  if (show) return null;
  if (trial) return 'Try whatever you like. It counts for nothing.';
  if (board.caption) return board.caption.under;
  switch (subject.kind) {
    case 'play':
      if (playEnding(board) !== null) return 'The game is over.';
      return isGame(board) && owesMove(board) ? ON_ITS_WAY : 'Go on, move something. The board is always yours.';
    case 'ai':
      return subject.status === 'playing' ? ON_ITS_WAY : null;
    case 'game':
      // From another position than the first it is a picture of the game, and its moves are on their way.
      return subject.ready && board.line.start === START_FEN ? 'This game has no moves.' : null;
    case 'lesson':
      return subject.drill ? 'Play the first move of the line.' : null;
    case 'note':
      return subject.answer ? subject.question || 'Find the best move.' : subject.text || null;
    case 'puzzles':
      return subject.waits ? 'This is live. Make your move, or pick another one.' : null;
    case 'walk': {
      // Where there is room the parts stand over the line and say it themselves.
      const parts = subject.walk ? chaptersOf(subject.walk) : [];
      const now = parts.findIndex((part) => part.current);
      return now < 0 ? null : `Part ${now + 1} of ${parts.length}: ${parts[now]!.name}`;
    }
  }
}

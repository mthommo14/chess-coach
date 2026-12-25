// What stands in the empty text box: what somebody could say here. Pure.
import { isFinished } from '@/features/puzzle/puzzleMachine';

import type { Board, Choices, LibraryView } from '../store/model';
import { isGame, playEnding } from '../store/play';
import { isBeforeQuestion } from '../store/soFar';

const LIBRARY: Record<LibraryView, string> = {
  play: 'Or tell me what you want to play',
  games: 'Which game, or what about them?',
  puzzles: 'What do you want to practise?',
  lessons: 'What do you want to learn?',
  ai: 'Who should play whom?',
  encyclopedia: 'Look something up, or ask',
  progress: 'Ask how you are doing',
  you: 'Or tell me what to change',
};

/** `choices` are the answers that can be pressed at the moment. */
export function placeholderOf(library: LibraryView | null, board: Board, choices: Choices | null): string {
  if (library) return LIBRARY[library];
  // "How would you like it?" is about somebody the coach may not know yet.
  if (choices?.options.some(({ start }) => start)) return 'Or tell me what you know already';
  const { subject, trial, show } = board;
  if (trial?.find || (subject.kind === 'walk' && choices)) return 'Ask, or type a move';
  if (trial || show) return 'Ask about this position';
  switch (subject.kind) {
    case 'game': return 'Ask about this position';
    case 'ai': return 'Ask about the game';
    case 'puzzles': {
      const puzzle = subject.session?.puzzle;
      if (!puzzle) return 'Ask anything';
      if (isFinished(puzzle)) return 'Ask why it works';
      // On an earlier position no move can be made, and neither while the player is asked how to go on.
      return isBeforeQuestion(board) || puzzle.phase === 'choosing' ? 'Ask about this position' : 'Ask, or type a move';
    }
    case 'walk': return subject.walk?.board.kind === 'find_move' ? 'Ask, or type a move' : 'Ask anything';
    case 'play': return isGame(board) && playEnding(board) === null ? 'Ask, or type a move' : 'Ask anything';
    case 'lesson': case 'note': return 'Ask anything';
  }
}

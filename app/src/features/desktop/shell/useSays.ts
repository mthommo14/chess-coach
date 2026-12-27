// What the board on show has to say right now, for the pill and for the head of a phone's sheet.
import type { ControlRow } from '../board/controlTable';
import { controlsOf, onlyLooks } from '../board/controlTable';
import { useRefused } from '../board/refusal';
import { useAfterSet } from '../coach/known';
import { factsOf } from '../drive/acts';
import { useAiGame, useFailed, useGone, useReview } from '../drive/data';
import { useIsDown } from '../engine/engine';
import { shownFen } from '../store/line';
import { usePick } from '../store/pick';
import { stripOf } from '../store/status';
import { activeThread } from '../store/threads';
import { choicesNow, followsOf } from '../store/walk';
import { useBoard } from '../store/workspace';
import { pillWords, type PillWords } from './pillWords';

export interface Says {
  readonly words: PillWords;
  /** Why the last piece did not go where it was put. For a moment it stands in place of everything else. */
  readonly refused: string | null;
  /** The buttons that belong to it. Null for a board that only shows what a page says, and has nothing to go through. */
  readonly row: ControlRow | null;
}

/** `asked` is whether what is asked over the text box is in sight. */
export function useSays(asked: boolean): Says {
  const board = useBoard();
  const left = usePick((space) => space.library === 'lessons');
  const review = useReview(board).data;
  const ai = useAiGame(board).data;
  const gone = useGone(board);
  const failed = useFailed(board);
  const refused = useRefused(shownFen(board));
  const down = useIsDown();
  const follows = usePick((space) => followsOf(choicesNow(activeThread(space))));
  const next = useAfterSet(board);
  const all = controlsOf(board, factsOf(board, review, gone, failed !== null, down, board.subject.kind === 'puzzles' ? next : follows));
  const still = board.caption && board.retry === null && !board.trial && !board.show && failed === null;
  // On a page it can always be turned, so that the bar is the same on all of them.
  const besides = still ? { left: [], right: [] } : onlyLooks(board, all);
  const row = usePick((space) => space.library !== null) ? besides : all;
  const strip = stripOf(board, { review, ai, gone, failed, down, left });
  return { words: pillWords(board, strip, [...row.left, ...row.right], { review, ai, asked }), refused, row: still && row === all ? null : row };
}

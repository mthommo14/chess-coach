// The coach that watches while somebody solves. The server decides whether there is anything to say, without the model; what
// it says goes into the talk, and neither the board nor the focus moves for it.
import { useEffect } from 'react';

import { api } from '@/api/client';
import type { WatchAnswer } from '@/api/types';
import { settleAttempts } from '@/features/puzzle/attemptQueue';
import { isFinished } from '@/features/puzzle/puzzleMachine';

import { useAppearance } from '../appearance';
import { tellWords } from '../drive/walks';
import { boardForCoach } from '../store/forCoach';
import type { Board, Thread } from '../store/model';
import { sessionOf } from '../store/subjects';
import { asChoices } from '../store/words';
import { useBoard, useThread, workspace } from '../store/workspace';

/**
 * Where the player is in the set, as a name that changes with every move, try and end: each is something the coach can
 * have a word about. Null where it has none: no puzzles, one that was passed over, or one whose moves are being played.
 */
export function watchedAt(board: Board): string | null {
  const session = sessionOf(board);
  if (!session) return null;
  const { set, puzzle } = session;
  if (!puzzle) return `${set.id} over`;
  const at = `${set.id} ${puzzle.puzzle.id}`;
  if (isFinished(puzzle)) return puzzle.phase === 'skipped' ? null : `${at} ${puzzle.phase}`;
  return puzzle.phase === 'solving' ? `${at} ${puzzle.played.length} ${puzzle.wrongMoves.length}` : null;
}

/** Puts a remark into the talk, and notes that it was made: nothing is said twice. */
function remark(thread: string, board: Board, { reason, text, choices }: NonNullable<WatchAnswer['say']>) {
  const session = sessionOf(board)!;
  const said = { set: session.set.id, puzzle: session.puzzle?.puzzle.id ?? null, reason, text };
  const watch = workspace.thread(thread)?.watch;
  if (watch) tellWords(thread, text, { choices: choices && asChoices(choices), watch: { ...watch, said: [...watch.said, said] } });
}

/** What the coach has said in this set so far. */
const saidIn = ({ watch }: Thread, set: string) => watch.said.filter((one) => one.set === set).map(({ puzzle, reason }) => ({ puzzle_id: puzzle, reason }));

export function useWatching() {
  const { speaksUp } = useAppearance();
  const board = useBoard();
  const thread = useThread();
  // It never speaks into an answer of its own.
  const watches = speaksUp && thread.active === board.id && thread.chat.turn.status === 'idle';
  const at = watches ? watchedAt(board) : null;
  const { id } = thread;
  const { id: boardId } = board;
  useEffect(() => {
    if (at === null) return undefined;
    const since = Date.now();
    let over = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const again = (seconds: number) => {
      timer = setTimeout(() => {
        // Somebody who is somewhere else is not stuck.
        if (document.visibilityState === 'hidden') again(seconds);
        else void ask();
      }, seconds * 1000);
    };
    const ask = async () => {
      // The word at the end of a set counts what has arrived.
      await settleAttempts();
      const [now, home] = [workspace.board(boardId), workspace.thread(id)];
      const session = now && sessionOf(now);
      if (over || !now || !home || !session) return;
      const answer = await api.watch({ board: boardForCoach(now, home), seconds: Math.round((Date.now() - since) / 1000), said: saidIn(home, session.set.id) }).catch(() => null);
      if (over || !answer) return;
      if (answer.say) remark(id, now, answer.say);
      else if (answer.again_s !== null) again(answer.again_s);
    };
    void ask();
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [at, id, boardId]);
}

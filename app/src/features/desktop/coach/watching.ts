// The coach that watches while somebody solves. The server decides whether there is anything to say, without the model; what
// it says goes into the talk, and neither the board nor the focus moves for it.
import { useEffect, useRef } from 'react';

import { api } from '@/api/client';
import type { BoardState, WatchAnswer } from '@/api/types';
import { settleAttempts } from '@/features/puzzle/attemptQueue';
import { isFinished, type PuzzleState } from '@/features/puzzle/puzzleMachine';

import { useAppearance } from '../appearance';
import { tellWords } from '../drive/walks';
import { boardForCoach } from '../store/forCoach';
import type { Board, Choices, Thread } from '../store/model';
import { besideStanding, goneOn, standing } from '../store/standing';
import { sessionOf } from '../store/subjects';
import { asChoices } from '../store/words';
import { useBoard, useThread, workspace } from '../store/workspace';

/**
 * Where the player is in the set, as a name that changes with every move, try and end: each is something the coach can
 * have a word about. Null where it has none: no puzzles, one that was passed over, or one whose moves are being played.
 */
export function watchedAt(board: Board): string | null {
  // In a game that goes on from a puzzle the set waits.
  const session = board.subject.kind === 'puzzles' ? board.subject.session : null;
  if (!session) return null;
  const { set, puzzle } = session;
  // Practice without an end is never over: its next puzzle is on its way.
  if (!puzzle) return set.endless ? null : `${set.id} over`;
  const at = `${set.id} ${puzzle.puzzle.id}`;
  if (isFinished(puzzle)) return puzzle.phase === 'skipped' ? null : `${at} ${puzzle.phase}`;
  return puzzle.phase === 'solving' ? `${at} ${puzzle.played.length} ${puzzle.wrongMoves.length}` : null;
}

/** From one such place to another somebody found a move, and not only missed one: help that was offered before it is late. */
export const foundSince = (before: string, now: string): boolean => before.slice(0, before.lastIndexOf(' ')) !== now.slice(0, now.lastIndexOf(' '));

/** Whether the coach can ask if a clue is wanted: only while a move is looked for, and not after one was given or the answer shown. */
const wantsClue = ({ phase, hints, revealed }: PuzzleState): boolean => phase === 'solving' && hints === 0 && !revealed;

/**
 * What there is to say now, or null. The server does not know which question comes too late here, nor that another one of the
 * app's is open: two at once are one too many, and the clue is on the pill.
 */
export const sayable = (say: WatchAnswer['say'], puzzle: PuzzleState | null, open: Choices | null = null): WatchAnswer['say'] =>
  say?.reason === 'stuck' && (standing(open) !== null || !(puzzle && wantsClue(puzzle))) ? null : say;

/**
 * A thread without what the coach said by itself that the player has since done: the question whether a clue is wanted, once a
 * move has answered it or a clue came by another way, and "Look at it once more", once the puzzle was tried again and solved.
 * Only while nothing was said after it: from then on it is part of the talk. What the coach said before it stays. The question
 * goes with its buttons. Those under the other ask about a puzzle that is still there, and stay.
 */
export function withoutAnswered(thread: Thread): Thread {
  const { boards, chat, choices, watch } = thread;
  const asked = watch.said.at(-1);
  const last = chat.items.at(-1);
  if ((asked?.reason !== 'stuck' && asked?.reason !== 'missed') || last?.kind !== 'assistant' || last.local === undefined || last.board?.puzzle?.puzzle_id !== asked.puzzle) return thread;
  if (!last.parts.some((part) => part.kind === 'text' && part.text === asked.text)) return thread;
  const board = boards.find((one) => sessionOf(one)?.set.id === asked.set);
  if (!board) return thread;
  const { puzzle } = sessionOf(board)!;
  const without = { ...thread, chat: { ...chat, items: chat.items.slice(0, -1) } };
  if (asked.reason === 'missed') return puzzle?.puzzle.id === asked.puzzle && puzzle.phase === 'solved' ? without : thread;
  if (puzzle?.puzzle.id === asked.puzzle && wantsClue(puzzle) && puzzle.wrongMoves.length === last.board.puzzle.wrong_moves.length) return thread;
  return { ...without, choices: choices?.at === board.id ? standing(choices) : choices };
}

/** Puts a remark into the talk, and notes that it was made: nothing is said twice. */
function remark(thread: string, board: string, set: string, about: BoardState, { reason, text, choices }: NonNullable<WatchAnswer['say']>) {
  const said = { set, puzzle: about.puzzle?.puzzle_id ?? null, reason, text };
  const home = workspace.thread(thread);
  if (!home) return;
  tellWords(thread, text, { choices: besideStanding(home.choices, choices && asChoices(choices, board)), watch: { ...home.watch, said: [...home.watch.said, said] } }, about);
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
  const last = useRef<{ readonly thread: string; readonly at: string } | null>(null);
  useEffect(() => {
    if (withoutAnswered(thread) !== thread) workspace.changeThread(withoutAnswered, id);
  }, [thread, id]);
  useEffect(() => {
    if (at === null) return undefined;
    if (last.current?.thread === id && foundSince(last.current.at, at)) workspace.changeThread(goneOn, id);
    last.current = { thread: id, at };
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
      const about = boardForCoach(now, home);
      const answer = await api.watch({ board: about, seconds: Math.round((Date.now() - since) / 1000), said: saidIn(home, session.set.id) }).catch(() => null);
      if (over || !answer) return;
      const say = sayable(answer.say, sessionOf(workspace.board(boardId) ?? now)?.puzzle ?? null, workspace.thread(id)?.choices);
      if (say) remark(id, boardId, session.set.id, about, say);
      else if (answer.again_s !== null) again(answer.again_s);
    };
    void ask();
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [at, id, boardId]);
}
